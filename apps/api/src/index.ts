import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { implement, ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { contract, type InvoiceInput, type PaymentInput } from '../../../packages/contracts/src/index';
import { createAuth, requireActor, type Actor, type Env } from './auth';
import { ensureSchema } from './db/ddl';
import { claimReminder, createInvoice, dashboard, DomainError, listInvoices, recordPayment } from './services/invoices';

const os = implement(contract).$context<{ env: Env; actor: Actor }>();

function wrap<A, R>(fn: (actor: Actor, input: A, env: Env) => Promise<R>) {
	return async ({ input, context }: { input: A; context: { env: Env; actor: Actor } }) => {
		try {
			return await fn(context.actor, input, context.env);
		} catch (e) {
			if (e instanceof DomainError) {
				const code = e.code === 'LIMIT' ? 'FORBIDDEN' : e.code;
				throw new ORPCError(code, { message: e.message });
			}
			throw e;
		}
	};
}

const router = os.router({
	health: os.health.handler(async () => ({ ok: true, service: 'fatoraty-api' })),
	dashboard: os.dashboard.handler(wrap((actor, _i, env) => dashboard(env.DB, actor))),
	invoices: os.invoices.handler(wrap((actor, _i, env) => listInvoices(env.DB, actor))),
	createInvoice: os.createInvoice.handler(wrap((actor, input: InvoiceInput, env) => createInvoice(env.DB, actor, input))),
	recordPayment: os.recordPayment.handler(wrap((actor, input: PaymentInput, env) => recordPayment(env.DB, actor, input))),
	claimReminder: os.claimReminder.handler(
		wrap((actor, input: { invoiceId: string; channel: string }, env) => claimReminder(env.DB, actor, input.invoiceId, input.channel))
	)
});

const app = new Hono<{ Bindings: Env }>();
app.use('*', secureHeaders());
app.use('*', cors({ origin: ['http://localhost:8081', 'http://localhost:19006'], credentials: true }));
app.get('/health', (c) => c.json({ ok: true, service: 'fatoraty-api' }));
app.get('/', (c) => c.json({ service: 'fatoraty-api', rpc: '/rpc', auth: '/api/auth/*' }));

app.all('/api/auth/*', async (c) => {
	await ensureSchema(c.env.DB);
	const auth = createAuth(c.env);
	if (!auth) return c.json({ error: 'auth_not_configured' }, 501);
	return auth.handler(c.req.raw);
});

const handler = new RPCHandler(router);
app.all('/rpc/*', async (c) => {
	await ensureSchema(c.env.DB);
	// Fail closed: no session => no data, no default role, no client-supplied owner.
	const actor = await requireActor(c.env, c.req.raw.headers);
	if (!actor) return c.json({ error: 'unauthorized' }, 401);
	const { response } = await handler.handle(c.req.raw, { prefix: '/rpc', context: { env: c.env, actor } });
	return response ?? c.json({ error: 'not_found' }, 404);
});

export default app;
