CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "email_verified" INTEGER NOT NULL DEFAULT 0,
  "image" TEXT,
  "role" TEXT NOT NULL DEFAULT 'owner',
  "plan" TEXT NOT NULL DEFAULT 'free',
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS "session" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "expires_at" INTEGER NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "user_id" TEXT NOT NULL REFERENCES "user"("id")
);
CREATE TABLE IF NOT EXISTS "account" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "account_id" TEXT NOT NULL,
  "provider_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL REFERENCES "user"("id"),
  "access_token" TEXT,
  "refresh_token" TEXT,
  "id_token" TEXT,
  "access_token_expires_at" INTEGER,
  "refresh_token_expires_at" INTEGER,
  "scope" TEXT,
  "password" TEXT,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expires_at" INTEGER NOT NULL,
  "created_at" INTEGER,
  "updated_at" INTEGER
);
CREATE TABLE IF NOT EXISTS "clients" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "owner_id" TEXT NOT NULL REFERENCES "user"("id"),
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL DEFAULT '',
  "normalized_key" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "clients_owner_key_unique" ON "clients" ("owner_id", "normalized_key");
CREATE TABLE IF NOT EXISTS "invoice_counters" (
  "owner_id" TEXT PRIMARY KEY NOT NULL REFERENCES "user"("id"),
  "next_number" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS "invoices" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "owner_id" TEXT NOT NULL REFERENCES "user"("id"),
  "client_id" TEXT NOT NULL REFERENCES "clients"("id"),
  "number" INTEGER NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'sent',
  "subtotal_cents" INTEGER NOT NULL CHECK ("subtotal_cents" >= 0),
  "discount_cents" INTEGER NOT NULL DEFAULT 0 CHECK ("discount_cents" >= 0),
  "tax_cents" INTEGER NOT NULL DEFAULT 0 CHECK ("tax_cents" >= 0),
  "total_cents" INTEGER NOT NULL CHECK ("total_cents" >= 0),
  "paid_cents" INTEGER NOT NULL DEFAULT 0 CHECK ("paid_cents" >= 0 AND "paid_cents" <= "total_cents"),
  "due_date" TEXT NOT NULL,
  "issued_at" INTEGER NOT NULL,
  "last_reminded_at" INTEGER,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_owner_number_unique" ON "invoices" ("owner_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_owner_idem_unique" ON "invoices" ("owner_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "invoices_owner_issued_idx" ON "invoices" ("owner_id", "issued_at");
CREATE TABLE IF NOT EXISTS "invoice_lines" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "invoice_id" TEXT NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
  "description" TEXT NOT NULL,
  "qty" REAL NOT NULL CHECK ("qty" > 0),
  "unit_price_cents" INTEGER NOT NULL CHECK ("unit_price_cents" >= 0),
  "line_total_cents" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS "payments" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "owner_id" TEXT NOT NULL REFERENCES "user"("id"),
  "invoice_id" TEXT NOT NULL REFERENCES "invoices"("id"),
  "amount_cents" INTEGER NOT NULL CHECK ("amount_cents" > 0),
  "method" TEXT NOT NULL DEFAULT 'cash',
  "idempotency_key" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payments_owner_idem_unique" ON "payments" ("owner_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "payments_owner_created_idx" ON "payments" ("owner_id", "created_at");
CREATE TABLE IF NOT EXISTS "reminders" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "owner_id" TEXT NOT NULL REFERENCES "user"("id"),
  "invoice_id" TEXT NOT NULL REFERENCES "invoices"("id"),
  "channel" TEXT NOT NULL DEFAULT 'whatsapp',
  "window_key" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "reminders_invoice_channel_window_unique" ON "reminders" ("invoice_id", "channel", "window_key");
