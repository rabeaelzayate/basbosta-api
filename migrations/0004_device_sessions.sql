ALTER TABLE sessions ADD COLUMN token_hash TEXT;
CREATE UNIQUE INDEX sessions_token_hash_idx ON sessions(token_hash) WHERE token_hash IS NOT NULL;
ALTER TABLE devices ADD COLUMN last_seen_at TEXT;

CREATE INDEX sessions_expiration_idx ON sessions(expires_at) WHERE revoked_at IS NULL;
