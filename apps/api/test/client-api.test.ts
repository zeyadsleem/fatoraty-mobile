import { test } from 'node:test';
import assert from 'node:assert/strict';
// The mobile API client is pure TS (no React Native imports), so its timeout
// and error-status behavior is tested here directly.
import {
	ApiError,
	createInvoice,
	fetchWithTimeout,
	isIdempotencyConflict
} from '../../mobile/src/shared/api';

const realFetch = globalThis.fetch;

test('fetchWithTimeout aborts a hung request instead of pending forever', async () => {
	globalThis.fetch = ((_url: string, init: RequestInit) =>
		new Promise((_resolve, reject) => {
			init.signal?.addEventListener('abort', () =>
				reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
			);
		})) as typeof fetch;
	try {
		await assert.rejects(fetchWithTimeout('https://example.invalid', {}, 30), (e: unknown) => {
			assert.ok(e instanceof ApiError);
			assert.equal(e.timedOut, true);
			assert.match(e.message, /بنفس البيانات/);
			return true;
		});
	} finally {
		globalThis.fetch = realFetch;
	}
});

test('rpc preserves HTTP 409 so the UI can rotate the idempotency key', async () => {
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({
				json: { message: 'نفس مفتاح العملية اتستخدم قبل كده ببيانات مختلفة' }
			}),
			{ status: 409, headers: { 'content-type': 'application/json' } }
		)) as typeof fetch;
	try {
		await assert.rejects(
			createInvoice({
				clientName: 'عميل',
				lines: [{ description: 'خدمة', qty: 1, unitPrice: 10 }],
				dueDate: '2027-01-01',
				idempotencyKey: 'key-client-409'
			}),
			(e: unknown) => {
				assert.ok(e instanceof ApiError);
				assert.equal(e.status, 409);
				assert.equal(isIdempotencyConflict(e), true);
				return true;
			}
		);
	} finally {
		globalThis.fetch = realFetch;
	}
});
