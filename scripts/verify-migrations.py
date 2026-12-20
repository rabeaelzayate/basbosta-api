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
}
assert expected <= tables, f"Missing tables: {expected - tables}"

connection.executemany(
    "INSERT INTO users (id, firebase_uid, username, display_name) VALUES (?, ?, ?, ?)",
    [("r", "firebase-r", "rabea", "Rabea"), ("b", "firebase-b", "basbosa", "Basbosa"), ("third", "firebase-third", "third", "Third")],
)
connection.execute("INSERT INTO conversations (id) VALUES ('private')")
connection.executemany(
    "INSERT INTO conversation_members (conversation_id, user_id) VALUES ('private', ?)",
    [("r",), ("b",)],
)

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

print(f"{len(list(Path('migrations').glob('*.sql')))} migrations apply successfully; {len(expected)} tables exist; two-member conversation constraints pass.")
