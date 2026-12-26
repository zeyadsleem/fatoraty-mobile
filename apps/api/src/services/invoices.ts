import { derivedStatus, invoiceTotalsCents, normalizeClientKey, toCents, toEgp } from '../../../../packages/domain/src/index';
import type { InvoiceInput, PaymentInput } from '../../../../packages/contracts/src/index';
import type { Actor } from '../auth';

// Concurrency rules (AGENTS.md 2026-12-24): no read-then-write guards.
// Every invariant lives inside one SQL statement, a unique constraint, or a
// D1 batch (atomic). Owner isolation is in every query and constraint.

export class DomainError extends Error {
	constructor(
		public code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'LIMIT',
		message: string
	) {
		super(message);
	}
}

// An idempotency key is bound to the exact payload it first created
// (2026-12-25 extended audit): replaying the key with an edited payload is a
// 409, never a silent success returning the original. The fingerprint is a
// SHA-256 of a canonical form (money already in piasters, phone digits only,
// client name trimmed as stored), persisted on the created row.
export const IDEMPOTENCY_CONFLICT_MESSAGE =
	'نفس مفتاح العملية اتستخدم قبل كده ببيانات مختلفة؛ العملية الأصلية محفوظة والتعديل ما اتنفذش';

async function fingerprint(canonical: unknown): Promise<string> {
	const bytes = new TextEncoder().encode(JSON.stringify(canonical));
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function invoiceFingerprint(input: InvoiceInput) {
	return fingerprint({
		kind: 'invoice',
		clientName: input.clientName.trim(),
		clientPhone: (input.clientPhone ?? '').replace(/\D/g, ''),
		lines: input.lines.map((l) => ({
			description: l.description,
			qty: l.qty,
			unitPriceCents: toCents(l.unitPrice)
		})),
		discountPct: input.discountPct,
		taxPct: input.taxPct,
		dueDate: input.dueDate
	});
}

function paymentFingerprint(input: PaymentInput) {
	return fingerprint({
		kind: 'payment',
		invoiceId: input.invoiceId,
		amountCents: toCents(input.amount),
		method: input.method
	});
}

const now = () => Date.now();
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => {
	const d = new Date();
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
export const FREE_MONTHLY_LIMIT = 10;

interface InvoiceRow {
	id: string;
	number: number;
	client: string;
	phone: string;
	total_cents: number;
	paid_cents: number;
	status: string;
	due_date: string;
	issued_at: number;
	// Fingerprint binding + legacy (pre-fingerprint) comparison fields.
	payload_fingerprint: string | null;
	normalized_key: string;
	subtotal_cents: number;
	discount_cents: number;
	tax_cents: number;
}

function present(r: InvoiceRow, created?: boolean) {
	return {
		id: r.id,
		number: r.number,
		code: 'INV-' + r.number,
		client: r.client,
		phone: r.phone,
		total: toEgp(r.total_cents),
		paid: toEgp(r.paid_cents),
		remaining: toEgp(r.total_cents - r.paid_cents),
		status: derivedStatus(r.status, r.due_date, today()),
		due: r.due_date,
		issued: new Date(r.issued_at).toISOString().slice(0, 10),
		...(created !== undefined ? { created } : {})
	};
}

const INVOICE_SELECT = `SELECT i.id, i.number, c.name AS client, c.phone, i.total_cents, i.paid_cents,
  i.status, i.due_date, i.issued_at, i.payload_fingerprint, c.normalized_key,
  i.subtotal_cents, i.discount_cents, i.tax_cents
  FROM invoices i JOIN clients c ON c.id = i.client_id`;

// Rows created before payload fingerprints existed have NULL fingerprint.
// For those, compare everything still derivable from storage (totals, due
// date, client identity key, exact lines). A name-spelling-only edit against
// a legacy row cannot be detected — the original spelling was never stored.
async function assertInvoicePayloadMatches(
	db: D1Database,
	row: InvoiceRow,
	input: InvoiceInput,
	fp: string,
	clientKey: string
) {
	if (row.payload_fingerprint) {
		if (row.payload_fingerprint !== fp) throw new DomainError('CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE);
		return;
	}
	const totals = invoiceTotalsCents(input.lines, input.discountPct, input.taxPct);
	const { results: lines } = await db
		.prepare(
			'SELECT description, qty, unit_price_cents FROM invoice_lines WHERE invoice_id = ? ORDER BY rowid'
		)
		.bind(row.id)
		.all<{ description: string; qty: number; unit_price_cents: number }>();
	const sameLines =
		lines.length === input.lines.length &&
		lines.every(
			(l, i) =>
				l.description === input.lines[i].description &&
				l.qty === input.lines[i].qty &&
				l.unit_price_cents === toCents(input.lines[i].unitPrice)
		);
	if (
		!sameLines ||
		row.normalized_key !== clientKey ||
		row.due_date !== input.dueDate ||
		row.subtotal_cents !== totals.subtotal ||
		row.discount_cents !== totals.discount ||
		row.tax_cents !== totals.tax ||
		row.total_cents !== totals.total
	) {
		throw new DomainError('CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE);
	}
}

async function invoiceByIdem(db: D1Database, ownerId: string, key: string) {
	return db
		.prepare(`${INVOICE_SELECT} WHERE i.owner_id = ? AND i.idempotency_key = ?`)
		.bind(ownerId, key)
		.first<InvoiceRow>();
}
async function invoiceById(db: D1Database, ownerId: string, id: string) {
	return db.prepare(`${INVOICE_SELECT} WHERE i.owner_id = ? AND i.id = ?`).bind(ownerId, id).first<InvoiceRow>();
}

function assertWritable(actor: Actor) {
	if (actor.role === 'viewer') throw new DomainError('FORBIDDEN', 'الدور ده للعرض بس');
}

export async function createInvoice(db: D1Database, actor: Actor, input: InvoiceInput) {
	assertWritable(actor);
	const totals = invoiceTotalsCents(input.lines, input.discountPct, input.taxPct);
	const invoiceId = crypto.randomUUID();
	const clientId = crypto.randomUUID();
	const key = normalizeClientKey(input.clientName, input.clientPhone);
	const phone = (input.clientPhone ?? '').replace(/\D/g, '');
	const ts = now();
	const fp = await invoiceFingerprint(input);
	// One atomic batch. The client upsert carries the SAME guards as the
	// invoice insert, inside its own statement: it fires only when this
	// request will actually create the invoice — no existing row for the
	// idempotency key (a replay must never rewrite client name/phone
	// historically) and the free-plan quota still allows it (a plan-limit
	// rejection must not create or mutate a client either). Parallel batches
	// serialize in D1, so the guards see each other's committed rows.
	// 1) guarded client upsert on UNIQUE(owner_id, normalized_key)
	// 2) invoice number allocated inside the INSERT (owner-scoped max+1) with
	//    UNIQUE(owner_id, number) as arbiter + bounded retry (gapless)
	// 3) invoice INSERT ... SELECT guarded by free-plan quota in-statement,
	//    ON CONFLICT(owner_id, idempotency_key) DO NOTHING for safe replay,
	//    payload fingerprint persisted with the row it binds
	// 4) lines only if this request's invoice row actually exists
	const stmts = [
		db
			.prepare(
				`INSERT INTO clients (id, owner_id, name, phone, normalized_key, created_at)
				 SELECT ?, ?, ?, ?, ?, ?
				 WHERE NOT EXISTS (SELECT 1 FROM invoices WHERE owner_id = ? AND idempotency_key = ?)
				   AND (? = 'pro' OR (SELECT COUNT(*) FROM invoices WHERE owner_id = ? AND issued_at >= ?) < ?)
				 ON CONFLICT(owner_id, normalized_key) DO UPDATE SET name = excluded.name,
				   phone = CASE WHEN excluded.phone <> '' THEN excluded.phone ELSE clients.phone END`
			)
			.bind(
				clientId, actor.id, input.clientName.trim(), phone, key, ts,
				actor.id, input.idempotencyKey, actor.plan, actor.id, monthStart(), FREE_MONTHLY_LIMIT
			),
		db
			.prepare(
				`INSERT INTO invoices (id, owner_id, client_id, number, idempotency_key, payload_fingerprint, status,
				   subtotal_cents, discount_cents, tax_cents, total_cents, paid_cents, due_date,
				   issued_at, version, created_at, updated_at)
				 SELECT ?, ?, (SELECT id FROM clients WHERE owner_id = ? AND normalized_key = ?),
				   (SELECT COALESCE(MAX(number), 1000) + 1 FROM invoices WHERE owner_id = ?),
				   ?, ?, 'sent', ?, ?, ?, ?, 0, ?, ?, 1, ?, ?
				 WHERE NOT EXISTS (SELECT 1 FROM invoices WHERE owner_id = ? AND idempotency_key = ?)
				   AND (? = 'pro' OR (SELECT COUNT(*) FROM invoices WHERE owner_id = ? AND issued_at >= ?) < ?)
				 ON CONFLICT(owner_id, idempotency_key) DO NOTHING`
			)
			.bind(
				invoiceId, actor.id, actor.id, key, actor.id, input.idempotencyKey, fp,
				totals.subtotal, totals.discount, totals.tax, totals.total,
				input.dueDate, ts, ts, ts, actor.id, input.idempotencyKey, actor.plan, actor.id, monthStart(), FREE_MONTHLY_LIMIT
			),
		...input.lines.map((l: InvoiceInput['lines'][number]) =>
			db
				.prepare(
					`INSERT INTO invoice_lines (id, invoice_id, description, qty, unit_price_cents, line_total_cents)
					 SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM invoices WHERE id = ?)`
				)
				.bind(
					crypto.randomUUID(), invoiceId, l.description, l.qty,
					toCents(l.unitPrice), Math.round(l.qty * toCents(l.unitPrice)), invoiceId
				)
		)
	];
	// Number is allocated inside the INSERT statement itself (max+1 scoped to
	// owner) and UNIQUE(owner_id, number) arbitrates true parallels: the loser
	// retries and either lands the next number or replays the idempotent row.
	for (let attempt = 0; ; attempt++) {
		try {
			await db.batch(stmts);
			break;
		} catch (e) {
			if (attempt >= 15 || !/unique constraint/i.test(String(e))) throw e;
			// Bounded retry with exponential backoff + jitter (no retry-storm).
			const backoff = Math.min(250, 10 * 2 ** attempt);
			await new Promise((r) => setTimeout(r, backoff + Math.random() * backoff));
		}
	}
	const row = await invoiceByIdem(db, actor.id, input.idempotencyKey);
	if (!row) throw new DomainError('LIMIT', 'وصلت لحد الخطة المجانية 10 فواتير الشهر ده');
	// Replay of an existing key: identical payload returns the original,
	// an edited payload is a 409 — checked even when the plan limit is now
	// full, so a modified replay never masquerades as a limit rejection.
	if (row.id !== invoiceId) await assertInvoicePayloadMatches(db, row, input, fp, key);
	return { invoice: present(row, row.id === invoiceId) };
}

export async function recordPayment(db: D1Database, actor: Actor, input: PaymentInput) {
	assertWritable(actor);
	const amountCents = toCents(input.amount);
	if (amountCents <= 0) throw new DomainError('CONFLICT', 'المبلغ لازم يكون أكبر من صفر');
	const paymentId = crypto.randomUUID();
	const ts = now();
	const fp = await paymentFingerprint(input);
	// One atomic batch. The payment row is inserted only if, inside the same
	// statement, the invoice is payable and paid+amount does not exceed total.
	// The invoice update fires only if THIS request's payment row exists, so a
	// replayed idempotency key can never double-apply. Status flips to paid in
	// the same update that adds the money (no paid/cancelled split-brain).
	// The payload fingerprint is persisted with the payment: replaying the
	// key with a different amount/method/invoice is a 409, not silent success.
	// A rejected payment (overpay/stale snapshot) creates no row, so its key
	// is not burned and a corrected retry may reuse it.
	await db.batch([
		db
			.prepare(
				`INSERT INTO payments (id, owner_id, invoice_id, amount_cents, method, idempotency_key, payload_fingerprint, created_at)
				 SELECT ?, ?, ?, ?, ?, ?, ?, ?
				 WHERE EXISTS (SELECT 1 FROM invoices WHERE id = ? AND owner_id = ?
				   AND status IN ('draft','sent') AND paid_cents + ? <= total_cents)
				 ON CONFLICT(owner_id, idempotency_key) DO NOTHING`
			)
			.bind(paymentId, actor.id, input.invoiceId, amountCents, input.method, input.idempotencyKey, fp, ts,
				input.invoiceId, actor.id, amountCents),
		db
			.prepare(
				`UPDATE invoices SET paid_cents = paid_cents + ?,
				   status = CASE WHEN paid_cents + ? >= total_cents THEN 'paid' ELSE status END,
				   version = version + 1, updated_at = ?
				 WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ?)`
			)
			.bind(amountCents, amountCents, ts, input.invoiceId, actor.id, paymentId)
	]);
	const payment = await db
		.prepare(
			'SELECT id, invoice_id, amount_cents, method, payload_fingerprint FROM payments WHERE owner_id = ? AND idempotency_key = ?'
		)
		.bind(actor.id, input.idempotencyKey)
		.first<{
			id: string;
			invoice_id: string;
			amount_cents: number;
			method: string;
			payload_fingerprint: string | null;
		}>();
	if (payment && payment.id !== paymentId) {
		// Replay: identical payload returns the original payment; any edit is
		// a 409. Legacy rows (NULL fingerprint) compare the stored fields,
		// which fully determine a payment payload.
		const matches = payment.payload_fingerprint
			? payment.payload_fingerprint === fp
			: payment.invoice_id === input.invoiceId &&
				payment.amount_cents === amountCents &&
				payment.method === input.method;
		if (!matches) throw new DomainError('CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE);
	}
	if (!payment) {
		const inv = await invoiceById(db, actor.id, input.invoiceId);
		if (!inv) throw new DomainError('NOT_FOUND', 'الفاتورة مش موجودة');
		throw new DomainError('CONFLICT', 'الدفعة أكبر من المتبقي أو الفاتورة مدفوعة/ملغية');
	}
	const invoice = await invoiceById(db, actor.id, payment.invoice_id);
	if (!invoice) throw new DomainError('NOT_FOUND', 'الفاتورة مش موجودة');
	return {
		payment: {
			id: payment.id,
			invoiceId: payment.invoice_id,
			amount: toEgp(payment.amount_cents),
			method: payment.method,
			created: payment.id === paymentId
		},
		invoice: present(invoice)
	};
}

export async function claimReminder(db: D1Database, actor: Actor, invoiceId: string, channel: string) {
	assertWritable(actor);
	const reminderId = crypto.randomUUID();
	const ts = now();
	const windowKey = today(); // one reminder per invoice/channel/day, claimed atomically
	await db.batch([
		db
			.prepare(
				`INSERT INTO reminders (id, owner_id, invoice_id, channel, window_key, created_at)
				 SELECT ?, ?, ?, ?, ?, ?
				 WHERE EXISTS (SELECT 1 FROM invoices WHERE id = ? AND owner_id = ?
				   AND status IN ('draft','sent') AND paid_cents < total_cents)
				 ON CONFLICT(invoice_id, channel, window_key) DO NOTHING`
			)
			.bind(reminderId, actor.id, invoiceId, channel, windowKey, ts, invoiceId, actor.id),
		db
			.prepare(
				`UPDATE invoices SET last_reminded_at = ?, version = version + 1, updated_at = ?
				 WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM reminders WHERE id = ?)`
			)
			.bind(ts, ts, invoiceId, actor.id, reminderId)
	]);
	const claimed = await db.prepare('SELECT id FROM reminders WHERE id = ?').bind(reminderId).first();
	const inv = await invoiceById(db, actor.id, invoiceId);
	if (!inv) return { claimed: false, reason: 'not_found' as const, phone: '', message: '' };
	const message = `تذكير ودي بفاتورة INV-${inv.number} بمبلغ ${toEgp(inv.total_cents - inv.paid_cents)} جنيه، الاستحقاق ${inv.due_date}. شكرًا لحضرتك.`;
	if (claimed) return { claimed: true, reason: 'claimed' as const, phone: inv.phone, message };
	const paid = inv.status === 'paid' || inv.paid_cents >= inv.total_cents || inv.status === 'cancelled';
	return {
		claimed: false,
		reason: paid ? ('already_paid' as const) : ('already_reminded_today' as const),
		phone: inv.phone,
		message
	};
}

export async function listInvoices(db: D1Database, actor: Actor) {
	const { results } = await db
		.prepare(`${INVOICE_SELECT} WHERE i.owner_id = ? ORDER BY i.issued_at DESC LIMIT 200`)
		.bind(actor.id)
		.all<InvoiceRow>();
	return { invoices: results.map((r) => present(r)) };
}

export async function dashboard(db: D1Database, actor: Actor) {
	const t = today();
	const [income, sums, inv, clients] = await Promise.all([
		db
			.prepare('SELECT COALESCE(SUM(amount_cents),0) AS s FROM payments WHERE owner_id = ? AND created_at >= ?')
			.bind(actor.id, monthStart())
			.first<{ s: number }>(),
		db
			.prepare(
				`SELECT
				   COALESCE(SUM(CASE WHEN status IN ('draft','sent') AND due_date >= ? THEN total_cents - paid_cents ELSE 0 END),0) AS due,
				   COALESCE(SUM(CASE WHEN status IN ('draft','sent') AND due_date < ? THEN total_cents - paid_cents ELSE 0 END),0) AS overdue
				 FROM invoices WHERE owner_id = ?`
			)
			.bind(t, t, actor.id)
			.first<{ due: number; overdue: number }>(),
		listInvoices(db, actor),
		db
			.prepare(
				`SELECT c.id, c.name, c.phone,
				   COALESCE(SUM(i.total_cents),0) AS total,
				   COALESCE(SUM(CASE WHEN i.status IN ('draft','sent') THEN i.total_cents - i.paid_cents ELSE 0 END),0) AS outstanding
				 FROM clients c LEFT JOIN invoices i ON i.client_id = c.id AND i.owner_id = c.owner_id
				 WHERE c.owner_id = ? GROUP BY c.id ORDER BY total DESC LIMIT 200`
			)
			.bind(actor.id)
			.all<{ id: string; name: string; phone: string; total: number; outstanding: number }>()
	]);
	return {
		monthIncome: toEgp(income?.s ?? 0),
		due: toEgp(sums?.due ?? 0),
		overdue: toEgp(sums?.overdue ?? 0),
		invoices: inv.invoices,
		clients: clients.results.map((c) => ({
			id: c.id, name: c.name, phone: c.phone, total: toEgp(c.total), outstanding: toEgp(c.outstanding)
		}))
	};
}
