export const API = 'https://fatoraty-api.zeyadsleem1.workers.dev';

// Session token lives in memory for now (re-login on app restart).
// TODO production: persist via expo-secure-store.
let token: string | null = null;
export const setToken = (t: string | null) => {
	token = t;
};
export const hasToken = () => !!token;

export const newIdempotencyKey = () =>
	'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
	});

// Every request has a hard timeout (2026-12-25 audit): a hung connection
// must not leave a mutation pending forever. On timeout the outcome is
// unknown, so callers keep the same idempotency key and retry the SAME
// payload — the server replays the original instead of duplicating.
export const REQUEST_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
	constructor(
		message: string,
		public status: number,
		public timedOut = false
	) {
		super(message);
	}
}

// Server 409 for "same idempotency key, edited payload": the original
// operation is saved and the edit was NOT applied. The form must keep the
// user's edits and rotate to a fresh key so a deliberate resubmit creates a
// new operation instead of looping on the conflict forever.
export const isIdempotencyConflict = (e: unknown) =>
	e instanceof ApiError && e.status === 409 && e.message.includes('مفتاح العملية');

export async function fetchWithTimeout(
	url: string,
	init: RequestInit,
	timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), timeoutMs);
	try {
		return await fetch(url, { ...init, signal: ctrl.signal });
	} catch (e) {
		if ((e as Error)?.name === 'AbortError') {
			throw new ApiError(
				'الاتصال طول ومش متأكدين العملية وصلت ولا لأ؛ جرّب تاني بنفس البيانات وده آمن ومش هيكرر العملية.',
				0,
				true
			);
		}
		throw e;
	} finally {
		clearTimeout(timer);
	}
}

async function rpc<T>(proc: string, input?: unknown): Promise<T> {
	const r = await fetchWithTimeout(`${API}/rpc/${proc}`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			...(token ? { authorization: `Bearer ${token}` } : {})
		},
		body: JSON.stringify({ json: input ?? null })
	});
	const body = await r.json().catch(() => ({}));
	if (!r.ok) {
		// Preserve the HTTP status: 409 (idempotency payload conflict / stale
		// amount) needs different handling than a lost response.
		throw new ApiError(body?.json?.message || body?.message || body?.error || 'api_error', r.status);
	}
	return body.json as T;
}

export interface Invoice {
	id: string;
	number: number;
	code: string;
	client: string;
	phone: string;
	total: number;
	paid: number;
	remaining: number;
	status: 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled';
	due: string;
	issued: string;
	created?: boolean;
}

export const dashboard = () =>
	rpc<{
		monthIncome: number;
		due: number;
		overdue: number;
		invoices: Invoice[];
		clients: { id: string; name: string; phone: string; total: number; outstanding: number }[];
	}>('dashboard');

export const createInvoice = (input: {
	clientName: string;
	clientPhone?: string;
	lines: { description: string; qty: number; unitPrice: number }[];
	dueDate: string;
	idempotencyKey: string;
}) => rpc<{ invoice: Invoice }>('createInvoice', { discountPct: 0, taxPct: 0, ...input });

export const recordPayment = (input: { invoiceId: string; amount: number; idempotencyKey: string }) =>
	rpc<{ payment: { id: string; created: boolean }; invoice: Invoice }>('recordPayment', {
		method: 'cash',
		...input
	});

export const claimReminder = (invoiceId: string) =>
	rpc<{ claimed: boolean; reason: string; phone: string; message: string }>('claimReminder', {
		invoiceId,
		channel: 'whatsapp'
	});

async function authCall(path: string, payload: Record<string, string>) {
	const r = await fetchWithTimeout(`${API}/api/auth/${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: API },
		body: JSON.stringify(payload)
	});
	const body = await r.json().catch(() => ({}));
	if (!r.ok) throw new ApiError(body?.message || 'auth_error', r.status);
	const t = r.headers.get('set-auth-token') || body?.token;
	if (!t) throw new Error('no_token');
	setToken(t);
	return body;
}
export const signIn = (email: string, password: string) => authCall('sign-in/email', { email, password });
export const signUp = (name: string, email: string, password: string) =>
	authCall('sign-up/email', { name, email, password });

export const money = (n: number) => new Intl.NumberFormat('ar-EG').format(n) + ' ج';
