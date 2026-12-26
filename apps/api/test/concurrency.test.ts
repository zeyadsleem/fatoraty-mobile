import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { DDL } from '../src/db/ddl';
import { claimReminder, createInvoice, dashboard, recordPayment } from '../src/services/invoices';
import type { Actor } from '../src/auth';

// Minimal D1 shim over node:sqlite. batch() runs in one transaction, matching
// D1 semantics; statements are the exact production SQL, so unique/guards are
// exercised for real. Live parallel-request proof runs against the deployed API.
function makeDb() {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec('PRAGMA foreign_keys = ON');
	for (const s of DDL) sqlite.exec(s);
	const stmt = (sql: string, params: unknown[] = []) => ({
		bind: (...p: unknown[]) => stmt(sql, p),
		async first<T>() {
			return (sqlite.prepare(sql).get(...(params as never[])) as T) ?? null;
		},
		async all<T>() {
			return { results: sqlite.prepare(sql).all(...(params as never[])) as T[] };
		},
		async run() {
			return sqlite.prepare(sql).run(...(params as never[]));
		},
		_sql: sql,
		_params: params
	});
	const db = {
		prepare: (sql: string) => stmt(sql),
		async batch(stmts: ReturnType<typeof stmt>[]) {
			sqlite.exec('BEGIN');
			try {
				const out = stmts.map((s) => sqlite.prepare(s._sql).run(...(s._params as never[])));
				sqlite.exec('COMMIT');
				return out;
			} catch (e) {
				sqlite.exec('ROLLBACK');
				throw e;
			}
		}
	};
	for (const id of ['owner-a', 'owner-b']) {
		sqlite
			.prepare('INSERT INTO "user" (id,name,email,role,plan,created_at,updated_at) VALUES (?,?,?,?,?,0,0)')
			.run(id, id, id + '@x.test', 'owner', 'free');
	}
	return { db: db as unknown as D1Database, sqlite };
}

const A: Actor = { id: 'owner-a', role: 'owner', plan: 'free' };
const B: Actor = { id: 'owner-b', role: 'owner', plan: 'free' };
const inv = (key: string, amount = 1000) => ({
	clientName: 'عميل',
	clientPhone: '01000000001',
	lines: [{ description: 'خدمة', qty: 1, unitPrice: amount }],
	discountPct: 0,
	taxPct: 0,
	dueDate: '2027-01-01',
	idempotencyKey: key
});

test('same idempotency key twice => one invoice, same number', async () => {
	const { db, sqlite } = makeDb();
	const [r1, r2] = await Promise.all([createInvoice(db, A, inv('key-1')), createInvoice(db, A, inv('key-1'))]);
	assert.equal(r1.invoice.id, r2.invoice.id);
	assert.equal(r1.invoice.number, 1001);
	assert.equal((sqlite.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c, 1);
	assert.equal((sqlite.prepare('SELECT COUNT(*) c FROM invoice_lines').get() as { c: number }).c, 1);
});

test('parallel creates get unique sequential numbers', async () => {
	const { db } = makeDb();
	await Promise.all([createInvoice(db, A, inv('key-dup')), createInvoice(db, A, inv('key-dup'))]);
	const rs = await Promise.all([1, 2, 3, 4].map((i) => createInvoice(db, A, inv('key-n' + i))));
	// No numbering gap from the replayed duplicate.
	assert.deepEqual(rs.map((r) => r.invoice.number).sort((x, y) => x - y), [1002, 1003, 1004, 1005]);
});

test('owner isolation: B cannot pay or remind A invoice, dashboards separate', async () => {
	const { db } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-iso'));
	await assert.rejects(recordPayment(db, B, { invoiceId: invoice.id, amount: 10, method: 'cash', idempotencyKey: 'pay-b' }));
	const rem = await claimReminder(db, B, invoice.id, 'whatsapp');
	assert.equal(rem.reason, 'not_found');
	assert.equal((await dashboard(db, B)).invoices.length, 0);
	assert.equal((await dashboard(db, A)).invoices.length, 1);
});

test('double payment same key applies once; overpayment rejected in SQL', async () => {
	const { db, sqlite } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-pay', 1000));
	const pay = { invoiceId: invoice.id, amount: 600, method: 'cash' as const, idempotencyKey: 'pay-1' };
	const [p1, p2] = await Promise.all([recordPayment(db, A, pay), recordPayment(db, A, pay)]);
	assert.equal(p1.payment.id, p2.payment.id);
	assert.equal(p2.invoice.paid, 600);
	// Two competing 600 payments against 400 remaining: both must fail.
	await assert.rejects(recordPayment(db, A, { ...pay, idempotencyKey: 'pay-2' }));
	await assert.rejects(recordPayment(db, A, { ...pay, idempotencyKey: 'pay-3' }));
	const done = await recordPayment(db, A, { ...pay, amount: 400, idempotencyKey: 'pay-4' });
	assert.equal(done.invoice.status, 'paid');
	assert.equal(done.invoice.remaining, 0);
	assert.equal((sqlite.prepare('SELECT COUNT(*) c FROM payments').get() as { c: number }).c, 2);
});

test('reminder claimed once per day and never after payment', async () => {
	const { db } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-rem', 500));
	const [r1, r2] = await Promise.all([
		claimReminder(db, A, invoice.id, 'whatsapp'),
		claimReminder(db, A, invoice.id, 'whatsapp')
	]);
	assert.equal([r1, r2].filter((r) => r.claimed).length, 1);
	await recordPayment(db, A, { invoiceId: invoice.id, amount: 500, method: 'cash', idempotencyKey: 'pay-rem' });
	const r3 = await claimReminder(db, A, invoice.id, 'whatsapp');
	assert.equal(r3.claimed, false);
});

test('free plan limit 10 enforced, replay still returns original', async () => {
	const { db } = makeDb();
	for (let i = 0; i < 10; i++) await createInvoice(db, A, inv('key-l' + i));
	await assert.rejects(createInvoice(db, A, inv('key-l10')), /الخطة المجانية/);
	const replay = await createInvoice(db, A, inv('key-l0'));
	assert.equal(replay.invoice.created, false);
});

test('viewer role cannot write', async () => {
	const { db } = makeDb();
	await assert.rejects(createInvoice(db, { id: 'owner-a', role: 'viewer', plan: 'free' }, inv('key-v')));
});

// --- 2026-12-25 extended audit: fingerprint-bound keys, replay side effects,
// retry-storm, stale snapshots ---

const clientRow = (sqlite: ReturnType<typeof makeDb>['sqlite'], phoneKey: string) =>
	sqlite
		.prepare('SELECT name, phone FROM clients WHERE owner_id = ? AND normalized_key = ?')
		.get('owner-a', phoneKey) as { name: string; phone: string } | undefined;
const count = (sqlite: ReturnType<typeof makeDb>['sqlite'], table: string) =>
	(sqlite.prepare(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number }).c;

test('retry-storm: 20 parallel same-key creates => one invoice, one line, one client', async () => {
	const { db, sqlite } = makeDb();
	const rs = await Promise.all(Array.from({ length: 20 }, () => createInvoice(db, A, inv('key-storm'))));
	assert.equal(new Set(rs.map((r) => r.invoice.id)).size, 1);
	assert.equal(rs.filter((r) => r.invoice.created).length, 1);
	assert.equal(count(sqlite, 'invoices'), 1);
	assert.equal(count(sqlite, 'invoice_lines'), 1);
	assert.equal(count(sqlite, 'clients'), 1);
	// Sequential replay storm after lost responses: still the original.
	for (let i = 0; i < 20; i++) {
		const r = await createInvoice(db, A, inv('key-storm'));
		assert.equal(r.invoice.created, false);
		assert.equal(r.invoice.number, 1001);
	}
	assert.equal(count(sqlite, 'invoices'), 1);
});

test('modified replay is 409 and never rewrites client history', async () => {
	const { db, sqlite } = makeDb();
	await createInvoice(db, A, inv('key-mod', 1000));
	// Same phone (same client), renamed + different amount, same key.
	await assert.rejects(
		createInvoice(db, A, { ...inv('key-mod', 2000), clientName: 'اسم متغير' }),
		/مفتاح العملية/
	);
	assert.deepEqual({ ...clientRow(sqlite, 'phone:01000000001') }, { name: 'عميل', phone: '01000000001' });
	// Different phone entirely, same key: no new client, still 409.
	await assert.rejects(
		createInvoice(db, A, { ...inv('key-mod', 1000), clientName: 'عميل تاني', clientPhone: '01099999999' }),
		/مفتاح العملية/
	);
	assert.equal(count(sqlite, 'clients'), 1);
	assert.equal(count(sqlite, 'invoices'), 1);
	// Description-only edit (same totals) is still a different payload.
	await assert.rejects(
		createInvoice(db, A, {
			...inv('key-mod', 1000),
			lines: [{ description: 'خدمة تانية', qty: 1, unitPrice: 1000 }]
		}),
		/مفتاح العملية/
	);
	// Identical replay still returns the original.
	const replay = await createInvoice(db, A, inv('key-mod', 1000));
	assert.equal(replay.invoice.created, false);
	assert.equal(replay.invoice.total, 1000);
});

test('plan-limit rejection creates/mutates no client; modified replay at limit is 409', async () => {
	const { db, sqlite } = makeDb();
	for (let i = 0; i < 10; i++) await createInvoice(db, A, inv('key-p' + i));
	// 11th with a brand-new client: rejected, and no client row appears.
	await assert.rejects(
		createInvoice(db, A, { ...inv('key-p10'), clientName: 'عميل جديد', clientPhone: '01055555555' }),
		/الخطة المجانية/
	);
	assert.equal(clientRow(sqlite, 'phone:01055555555'), undefined);
	// 11th renaming the existing client: rejected, name untouched.
	await assert.rejects(
		createInvoice(db, A, { ...inv('key-p11'), clientName: 'اسم جديد' }),
		/الخطة المجانية/
	);
	assert.equal(clientRow(sqlite, 'phone:01000000001')?.name, 'عميل');
	assert.equal(count(sqlite, 'invoices'), 10);
	// Modified replay of an existing key while at the limit: 409, not LIMIT,
	// and still no client mutation.
	await assert.rejects(
		createInvoice(db, A, { ...inv('key-p0', 9999), clientName: 'اسم جديد' }),
		/مفتاح العملية/
	);
	assert.equal(clientRow(sqlite, 'phone:01000000001')?.name, 'عميل');
	// Identical replay at the limit still returns the original.
	assert.equal((await createInvoice(db, A, inv('key-p0'))).invoice.created, false);
});

test('payment retry-storm + modified replay 409; money applied once', async () => {
	const { db, sqlite } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-pp', 1000));
	const pay = { invoiceId: invoice.id, amount: 600, method: 'cash' as const, idempotencyKey: 'pay-storm' };
	const rs = await Promise.all(Array.from({ length: 20 }, () => recordPayment(db, A, pay)));
	assert.equal(new Set(rs.map((r) => r.payment.id)).size, 1);
	assert.equal(rs.filter((r) => r.payment.created).length, 1);
	assert.equal(count(sqlite, 'payments'), 1);
	assert.equal(rs[0].invoice.paid, 600);
	// Edited amount / method / target invoice under the same key: all 409.
	await assert.rejects(recordPayment(db, A, { ...pay, amount: 500 }), /مفتاح العملية/);
	await assert.rejects(recordPayment(db, A, { ...pay, method: 'bank' as const }), /مفتاح العملية/);
	const other = await createInvoice(db, A, inv('key-pp2', 300));
	await assert.rejects(
		recordPayment(db, A, { ...pay, invoiceId: other.invoice.id, amount: 300 }),
		/مفتاح العملية/
	);
	assert.equal(count(sqlite, 'payments'), 1);
	const dash = await dashboard(db, A);
	assert.equal(dash.invoices.find((i) => i.id === invoice.id)?.paid, 600);
});

test('stale snapshot payment rejected, key not burned, corrected retry succeeds', async () => {
	const { db } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-stale', 1000));
	await recordPayment(db, A, { invoiceId: invoice.id, amount: 600, method: 'cash', idempotencyKey: 'pay-s1' });
	// Stale UI still shows remaining=1000 and tries to pay it all.
	await assert.rejects(
		recordPayment(db, A, { invoiceId: invoice.id, amount: 1000, method: 'cash', idempotencyKey: 'pay-s2' }),
		/أكبر من المتبقي/
	);
	// Same key, corrected amount against fresh remaining: must succeed
	// (a rejected payment never burns its key).
	const done = await recordPayment(db, A, {
		invoiceId: invoice.id,
		amount: 400,
		method: 'cash',
		idempotencyKey: 'pay-s2'
	});
	assert.equal(done.invoice.status, 'paid');
	// Lost-response replay of that payment: original, no double-apply.
	const replay = await recordPayment(db, A, {
		invoiceId: invoice.id,
		amount: 400,
		method: 'cash',
		idempotencyKey: 'pay-s2'
	});
	assert.equal(replay.payment.created, false);
	assert.equal(replay.invoice.paid, 1000);
	// Edited replay after the fact: 409.
	await assert.rejects(
		recordPayment(db, A, { invoiceId: invoice.id, amount: 1, method: 'cash', idempotencyKey: 'pay-s2' }),
		/مفتاح العملية/
	);
});

test('legacy rows without fingerprint: identical replay ok, edited replay 409', async () => {
	const { db, sqlite } = makeDb();
	const { invoice } = await createInvoice(db, A, inv('key-legacy', 700));
	await recordPayment(db, A, { invoiceId: invoice.id, amount: 700, method: 'cash', idempotencyKey: 'pay-legacy' });
	sqlite.exec('UPDATE invoices SET payload_fingerprint = NULL');
	sqlite.exec('UPDATE payments SET payload_fingerprint = NULL');
	assert.equal((await createInvoice(db, A, inv('key-legacy', 700))).invoice.created, false);
	await assert.rejects(createInvoice(db, A, inv('key-legacy', 701)), /مفتاح العملية/);
	const replay = await recordPayment(db, A, {
		invoiceId: invoice.id,
		amount: 700,
		method: 'cash',
		idempotencyKey: 'pay-legacy'
	});
	assert.equal(replay.payment.created, false);
	await assert.rejects(
		recordPayment(db, A, { invoiceId: invoice.id, amount: 699, method: 'cash', idempotencyKey: 'pay-legacy' }),
		/مفتاح العملية/
	);
});
