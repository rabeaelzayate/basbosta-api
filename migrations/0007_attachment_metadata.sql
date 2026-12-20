ALTER TABLE attachments ADD COLUMN category TEXT NOT NULL DEFAULT 'messages/documents';
ALTER TABLE attachments ADD COLUMN is_encrypted INTEGER NOT NULL DEFAULT 0 CHECK(is_encrypted IN (0,1));
CREATE INDEX attachments_owner_status_idx ON attachments(owner_id, status, created_at DESC);
