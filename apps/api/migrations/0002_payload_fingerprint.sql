-- 2026-12-25 extended concurrency audit: bind every idempotency key to a
-- SHA-256 fingerprint of its payload. Replaying a key with an edited payload
-- is a 409, never a silent success. NULL = row created before this column;
-- the service falls back to comparing stored fields for those rows.
-- Applied live by ensureSchema() in src/db/ddl.ts (idempotent ALTER).
ALTER TABLE "invoices" ADD COLUMN "payload_fingerprint" TEXT;
ALTER TABLE "payments" ADD COLUMN "payload_fingerprint" TEXT;
