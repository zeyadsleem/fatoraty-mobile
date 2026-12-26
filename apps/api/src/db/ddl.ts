// Generated from migrations/0001_init.sql — keep in sync (scripts/gen-ddl).
export const DDL: string[] = [
 "CREATE TABLE IF NOT EXISTS \"user\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"name\" TEXT NOT NULL,\n  \"email\" TEXT NOT NULL UNIQUE,\n  \"email_verified\" INTEGER NOT NULL DEFAULT 0,\n  \"image\" TEXT,\n  \"role\" TEXT NOT NULL DEFAULT 'owner',\n  \"plan\" TEXT NOT NULL DEFAULT 'free',\n  \"created_at\" INTEGER NOT NULL,\n  \"updated_at\" INTEGER NOT NULL\n)",
 "CREATE TABLE IF NOT EXISTS \"session\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"expires_at\" INTEGER NOT NULL,\n  \"token\" TEXT NOT NULL UNIQUE,\n  \"created_at\" INTEGER NOT NULL,\n  \"updated_at\" INTEGER NOT NULL,\n  \"ip_address\" TEXT,\n  \"user_agent\" TEXT,\n  \"user_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\")\n)",
 "CREATE TABLE IF NOT EXISTS \"account\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"account_id\" TEXT NOT NULL,\n  \"provider_id\" TEXT NOT NULL,\n  \"user_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\"),\n  \"access_token\" TEXT,\n  \"refresh_token\" TEXT,\n  \"id_token\" TEXT,\n  \"access_token_expires_at\" INTEGER,\n  \"refresh_token_expires_at\" INTEGER,\n  \"scope\" TEXT,\n  \"password\" TEXT,\n  \"created_at\" INTEGER NOT NULL,\n  \"updated_at\" INTEGER NOT NULL\n)",
 "CREATE TABLE IF NOT EXISTS \"verification\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"identifier\" TEXT NOT NULL,\n  \"value\" TEXT NOT NULL,\n  \"expires_at\" INTEGER NOT NULL,\n  \"created_at\" INTEGER,\n  \"updated_at\" INTEGER\n)",
 "CREATE TABLE IF NOT EXISTS \"clients\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"owner_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\"),\n  \"name\" TEXT NOT NULL,\n  \"phone\" TEXT NOT NULL DEFAULT '',\n  \"normalized_key\" TEXT NOT NULL,\n  \"created_at\" INTEGER NOT NULL\n)",
 "CREATE UNIQUE INDEX IF NOT EXISTS \"clients_owner_key_unique\" ON \"clients\" (\"owner_id\", \"normalized_key\")",
 "CREATE TABLE IF NOT EXISTS \"invoice_counters\" (\n  \"owner_id\" TEXT PRIMARY KEY NOT NULL REFERENCES \"user\"(\"id\"),\n  \"next_number\" INTEGER NOT NULL\n)",
 "CREATE TABLE IF NOT EXISTS \"invoices\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"owner_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\"),\n  \"client_id\" TEXT NOT NULL REFERENCES \"clients\"(\"id\"),\n  \"number\" INTEGER NOT NULL,\n  \"idempotency_key\" TEXT NOT NULL,\n  \"payload_fingerprint\" TEXT,\n  \"status\" TEXT NOT NULL DEFAULT 'sent',\n  \"subtotal_cents\" INTEGER NOT NULL CHECK (\"subtotal_cents\" >= 0),\n  \"discount_cents\" INTEGER NOT NULL DEFAULT 0 CHECK (\"discount_cents\" >= 0),\n  \"tax_cents\" INTEGER NOT NULL DEFAULT 0 CHECK (\"tax_cents\" >= 0),\n  \"total_cents\" INTEGER NOT NULL CHECK (\"total_cents\" >= 0),\n  \"paid_cents\" INTEGER NOT NULL DEFAULT 0 CHECK (\"paid_cents\" >= 0 AND \"paid_cents\" <= \"total_cents\"),\n  \"due_date\" TEXT NOT NULL,\n  \"issued_at\" INTEGER NOT NULL,\n  \"last_reminded_at\" INTEGER,\n  \"version\" INTEGER NOT NULL DEFAULT 1,\n  \"created_at\" INTEGER NOT NULL,\n  \"updated_at\" INTEGER NOT NULL\n)",
 "CREATE UNIQUE INDEX IF NOT EXISTS \"invoices_owner_number_unique\" ON \"invoices\" (\"owner_id\", \"number\")",
 "CREATE UNIQUE INDEX IF NOT EXISTS \"invoices_owner_idem_unique\" ON \"invoices\" (\"owner_id\", \"idempotency_key\")",
 "CREATE INDEX IF NOT EXISTS \"invoices_owner_issued_idx\" ON \"invoices\" (\"owner_id\", \"issued_at\")",
 "CREATE TABLE IF NOT EXISTS \"invoice_lines\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"invoice_id\" TEXT NOT NULL REFERENCES \"invoices\"(\"id\") ON DELETE CASCADE,\n  \"description\" TEXT NOT NULL,\n  \"qty\" REAL NOT NULL CHECK (\"qty\" > 0),\n  \"unit_price_cents\" INTEGER NOT NULL CHECK (\"unit_price_cents\" >= 0),\n  \"line_total_cents\" INTEGER NOT NULL\n)",
 "CREATE TABLE IF NOT EXISTS \"payments\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"owner_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\"),\n  \"invoice_id\" TEXT NOT NULL REFERENCES \"invoices\"(\"id\"),\n  \"amount_cents\" INTEGER NOT NULL CHECK (\"amount_cents\" > 0),\n  \"method\" TEXT NOT NULL DEFAULT 'cash',\n  \"idempotency_key\" TEXT NOT NULL,\n  \"payload_fingerprint\" TEXT,\n  \"created_at\" INTEGER NOT NULL\n)",
 "CREATE UNIQUE INDEX IF NOT EXISTS \"payments_owner_idem_unique\" ON \"payments\" (\"owner_id\", \"idempotency_key\")",
 "CREATE INDEX IF NOT EXISTS \"payments_owner_created_idx\" ON \"payments\" (\"owner_id\", \"created_at\")",
 "CREATE TABLE IF NOT EXISTS \"reminders\" (\n  \"id\" TEXT PRIMARY KEY NOT NULL,\n  \"owner_id\" TEXT NOT NULL REFERENCES \"user\"(\"id\"),\n  \"invoice_id\" TEXT NOT NULL REFERENCES \"invoices\"(\"id\"),\n  \"channel\" TEXT NOT NULL DEFAULT 'whatsapp',\n  \"window_key\" TEXT NOT NULL,\n  \"created_at\" INTEGER NOT NULL\n)",
 "CREATE UNIQUE INDEX IF NOT EXISTS \"reminders_invoice_channel_window_unique\" ON \"reminders\" (\"invoice_id\", \"channel\", \"window_key\")"
];

let ready: Promise<void> | null = null;
// Idempotent bootstrap: every statement is IF NOT EXISTS, safe across isolates.
// Existing databases predate payload_fingerprint (2026-12-25): CREATE TABLE
// IF NOT EXISTS will not add it, so ALTER in afterwards. A duplicate-column
// error means another isolate (or a fresh CREATE above) already added it;
// any other failure is real and fails closed.
const ALTERS = [
  'ALTER TABLE "invoices" ADD COLUMN "payload_fingerprint" TEXT',
  'ALTER TABLE "payments" ADD COLUMN "payload_fingerprint" TEXT'
];
export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await db.batch(DDL.map((s) => db.prepare(s)));
      for (const sql of ALTERS) {
        try {
          await db.prepare(sql).run();
        } catch (e) {
          if (!/duplicate column/i.test(String(e))) throw e;
        }
      }
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}
