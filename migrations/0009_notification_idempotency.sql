ALTER TABLE notifications ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX notifications_idempotency_idx ON notifications(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
