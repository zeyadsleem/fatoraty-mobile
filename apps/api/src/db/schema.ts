import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Better Auth tables (+ role/plan for RBAC & freemium, never client-settable).
export const user = sqliteTable('user', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
	image: text('image'),
	role: text('role').notNull().default('owner'),
	plan: text('plan').notNull().default('free'),
	createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});
export const session = sqliteTable('session', {
	id: text('id').primaryKey(),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	token: text('token').notNull().unique(),
	createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
	ipAddress: text('ip_address'),
	userAgent: text('user_agent'),
	userId: text('user_id').notNull().references(() => user.id)
});
export const account = sqliteTable('account', {
	id: text('id').primaryKey(),
	accountId: text('account_id').notNull(),
	providerId: text('provider_id').notNull(),
	userId: text('user_id').notNull().references(() => user.id),
	accessToken: text('access_token'),
	refreshToken: text('refresh_token'),
	idToken: text('id_token'),
	accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp' }),
	refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp' }),
	scope: text('scope'),
	password: text('password'),
	createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});
export const verification = sqliteTable('verification', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	createdAt: integer('created_at', { mode: 'timestamp' }),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
});

// Business tables. Every row is owner-scoped; uniqueness is owner-scoped too.
export const clients = sqliteTable(
	'clients',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id').notNull().references(() => user.id),
		name: text('name').notNull(),
		phone: text('phone').notNull().default(''),
		normalizedKey: text('normalized_key').notNull(),
		createdAt: integer('created_at').notNull()
	},
	(t) => [uniqueIndex('clients_owner_key_unique').on(t.ownerId, t.normalizedKey)]
);

export const invoiceCounters = sqliteTable('invoice_counters', {
	ownerId: text('owner_id').primaryKey().references(() => user.id),
	nextNumber: integer('next_number').notNull()
});

export const invoices = sqliteTable(
	'invoices',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id').notNull().references(() => user.id),
		clientId: text('client_id').notNull().references(() => clients.id),
		number: integer('number').notNull(),
		idempotencyKey: text('idempotency_key').notNull(),
		payloadFingerprint: text('payload_fingerprint'),
		status: text('status').notNull().default('sent'),
		subtotalCents: integer('subtotal_cents').notNull(),
		discountCents: integer('discount_cents').notNull().default(0),
		taxCents: integer('tax_cents').notNull().default(0),
		totalCents: integer('total_cents').notNull(),
		paidCents: integer('paid_cents').notNull().default(0),
		dueDate: text('due_date').notNull(),
		issuedAt: integer('issued_at').notNull(),
		lastRemindedAt: integer('last_reminded_at'),
		version: integer('version').notNull().default(1),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	(t) => [
		uniqueIndex('invoices_owner_number_unique').on(t.ownerId, t.number),
		uniqueIndex('invoices_owner_idem_unique').on(t.ownerId, t.idempotencyKey)
	]
);

export const invoiceLines = sqliteTable('invoice_lines', {
	id: text('id').primaryKey(),
	invoiceId: text('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
	description: text('description').notNull(),
	qty: real('qty').notNull(),
	unitPriceCents: integer('unit_price_cents').notNull(),
	lineTotalCents: integer('line_total_cents').notNull()
});

export const payments = sqliteTable(
	'payments',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id').notNull().references(() => user.id),
		invoiceId: text('invoice_id').notNull().references(() => invoices.id),
		amountCents: integer('amount_cents').notNull(),
		method: text('method').notNull().default('cash'),
		idempotencyKey: text('idempotency_key').notNull(),
		payloadFingerprint: text('payload_fingerprint'),
		createdAt: integer('created_at').notNull()
	},
	(t) => [uniqueIndex('payments_owner_idem_unique').on(t.ownerId, t.idempotencyKey)]
);

export const reminders = sqliteTable(
	'reminders',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id').notNull().references(() => user.id),
		invoiceId: text('invoice_id').notNull().references(() => invoices.id),
		channel: text('channel').notNull().default('whatsapp'),
		windowKey: text('window_key').notNull(),
		createdAt: integer('created_at').notNull()
	},
	(t) => [uniqueIndex('reminders_invoice_channel_window_unique').on(t.invoiceId, t.channel, t.windowKey)]
);
