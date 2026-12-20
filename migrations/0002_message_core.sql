ALTER TABLE conversations ADD COLUMN next_sequence INTEGER NOT NULL DEFAULT 1;
ALTER TABLE conversations ADD COLUMN wallpaper_key TEXT;
ALTER TABLE conversations ADD COLUMN notifications_muted_until TEXT;
CREATE UNIQUE INDEX conversation_members_single_conversation_idx ON conversation_members(user_id);

CREATE TRIGGER conversation_members_two_user_limit
BEFORE INSERT ON conversation_members
WHEN (SELECT COUNT(*) FROM conversation_members WHERE conversation_id = NEW.conversation_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'private conversation cannot have more than two members');
END;

CREATE TABLE message_receipts (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delivered_at TEXT,
  read_at TEXT,
  PRIMARY KEY(message_id, user_id)
);

CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK(length(emoji) BETWEEN 1 AND 32),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(message_id, user_id, emoji)
);

CREATE TABLE message_user_states (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_read_sequence INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE message_versions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  editor_id TEXT NOT NULL REFERENCES users(id),
  body TEXT,
  edited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE message_attachments (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  PRIMARY KEY(message_id, attachment_id)
);
