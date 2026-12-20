from pathlib import Path
import sqlite3

connection = sqlite3.connect(":memory:")
for migration in sorted(Path("migrations").glob("*.sql")):
    connection.executescript(migration.read_text(encoding="utf-8"))

tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
expected = {
    "users",
    "devices",
    "sessions",
    "conversations",
    "conversation_members",
    "messages",
    "attachments",
    "upload_reservations",
    "message_receipts",
    "message_reactions",
    "message_user_states",
    "message_versions",
    "message_attachments",
    "message_user_deletions",
    "pinned_messages",
    "user_settings",
    "scheduled_messages",
    "encryption_devices",
    "one_time_prekeys",
    "calls",
    "relationships",
    "relationship_milestones",
    "albums",
    "memories",
    "memory_attachments",
    "album_memories",
    "memory_favorites",
    "memory_reactions",
    "love_notes",
    "love_note_reactions",
    "dreams",
    "calendar_events",
    "reminders",
    "notifications",
    "notification_outbox",
    "usage_counters",
    "privacy_exports",
    "audit_logs",
    "conversation_user_settings",
    "websocket_tickets",
}
assert expected <= tables, f"Missing tables: {expected - tables}"

connection.executemany(
    "INSERT INTO users (id, firebase_uid, username, display_name) VALUES (?, ?, ?, ?)",
    [("r", "firebase-r", "rabea", "Rabea"), ("b", "firebase-b", "basbosa", "Basbosa"), ("third", "firebase-third", "third", "Third")],
)
connection.executemany(
    "INSERT INTO devices (id, user_id, device_name, platform) VALUES (?, ?, ?, ?)",
    [("device-r", "r", "Rabea phone", "android"), ("device-b", "b", "Basbosa phone", "android")],
)
connection.executemany(
    "INSERT INTO encryption_devices (id, user_id, device_id, identity_public_key, signed_prekey_id, signed_prekey, signed_prekey_signature) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
        ("enc-r", "r", "device-r", "identity-public-key-r", "spk-r", "signed-r", "signature-r"),
        ("enc-b", "b", "device-b", "identity-public-key-b", "spk-b", "signed-b", "signature-b"),
    ],
)
connection.execute(
    "INSERT INTO one_time_prekeys (id, encryption_device_id, public_key) VALUES ('otk', 'enc-b', 'one-time-key')"
)
claim_sql = """UPDATE one_time_prekeys SET claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), claimed_by = ?
WHERE id = (SELECT id FROM one_time_prekeys WHERE encryption_device_id = ? AND claimed_at IS NULL ORDER BY created_at LIMIT 1)
RETURNING id, public_key"""
claimed = connection.execute(claim_sql, ("enc-r", "enc-b")).fetchone()
unavailable = connection.execute(claim_sql, ("enc-r", "enc-b")).fetchone()
assert claimed == ("otk", "one-time-key") and unavailable is None, "One-time prekey was claimed more than once"

connection.execute(
    "INSERT INTO sessions (id, user_id, device_id, token_hash, expires_at) VALUES ('session-r', 'r', 'device-r', 'session-hash', '2099-01-01T00:00:00.000Z')"
)
try:
    connection.execute(
        "INSERT INTO sessions (id, user_id, device_id, token_hash, expires_at) VALUES ('session-r2', 'r', 'device-r', 'session-hash', '2099-01-01T00:00:00.000Z')"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Session token hash is not unique")
assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
assert {row[1] for row in connection.execute("PRAGMA table_info(sessions)")} >= {
    "token_hash",
    "expires_at",
    "revoked_at",
}
assert {row[1] for row in connection.execute("PRAGMA table_info(attachments)")} >= {
    "category",
    "is_encrypted",
}
assert "idempotency_key" in {
    row[1] for row in connection.execute("PRAGMA table_info(notifications)")
}
connection.execute("INSERT INTO conversations (id) VALUES ('private')")
connection.executemany(
    "INSERT INTO conversation_members (conversation_id, user_id) VALUES ('private', ?)",
    [("r",), ("b",)],
)
connection.execute(
    "INSERT INTO calls (id, conversation_id, caller_id, callee_id, call_type, status) VALUES ('call-1', 'private', 'r', 'b', 'voice', 'ringing')"
)
try:
    connection.execute(
        "INSERT INTO calls (id, conversation_id, caller_id, callee_id, call_type, status) VALUES ('call-2', 'private', 'b', 'r', 'video', 'initiated')"
    )
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("The database allowed concurrent active calls in a conversation")

try:
    connection.execute("INSERT INTO conversation_members (conversation_id, user_id) VALUES ('private', 'third')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("The database allowed a third conversation member")

try:
    connection.execute("INSERT INTO conversation_members (conversation_id, user_id) VALUES ('another', 'r')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("The database allowed a user to join a second conversation")

print(f"{len(list(Path('migrations').glob('*.sql')))} migrations apply successfully; {len(expected)} tables exist; two-member, session uniqueness, and one-time-prekey claims pass.")
