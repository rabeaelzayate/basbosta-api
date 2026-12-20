import argparse
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,128}$")


def read_local_vars() -> dict[str, str]:
    values: dict[str, str] = {}
    file = ROOT / ".dev.vars"
    if file.exists():
        for line in file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                key, value = line.split("=", 1)
                values[key.strip()] = value.strip()
    return {**values, **{key: value for key, value in os.environ.items() if key in values}}


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Create the two private Basbosta application profiles and conversation memberships."
    )
    parser.add_argument(
        "--remote",
        action="store_true",
        help="Run against remote D1. Requires Wrangler authentication and applied migrations.",
    )
    args = parser.parse_args()
    values = read_local_vars()
    rabea_uid = values.get("AUTHORIZED_RABEA_UID", "")
    basbosa_uid = values.get("AUTHORIZED_BASBOSA_UID", "")
    if not UID_PATTERN.fullmatch(rabea_uid) or not UID_PATTERN.fullmatch(basbosa_uid):
        raise SystemExit("Configure both Firebase UIDs in .dev.vars before bootstrapping.")
    if rabea_uid == basbosa_uid:
        raise SystemExit("The two Firebase UIDs must be different.")

    sql = f"""
    INSERT INTO users (id, firebase_uid, username, display_name, language, timezone)
    VALUES ('user-rabea', '{rabea_uid}', 'rabea', 'Rabea', 'ar', 'Africa/Cairo')
    ON CONFLICT(firebase_uid) DO UPDATE SET
      username = excluded.username, display_name = excluded.display_name,
      language = excluded.language, timezone = excluded.timezone, is_active = 1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now');
    INSERT INTO users (id, firebase_uid, username, display_name, nickname, language, timezone)
    VALUES ('user-basbosa', '{basbosa_uid}', 'basbosa', 'Basbosa', 'بسبوسة', 'ar', 'Africa/Cairo')
    ON CONFLICT(firebase_uid) DO UPDATE SET
      username = excluded.username, display_name = excluded.display_name,
      nickname = excluded.nickname, language = excluded.language, timezone = excluded.timezone,
      is_active = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now');
    INSERT OR IGNORE INTO conversations (id) VALUES ('basbosta-private');
    INSERT OR IGNORE INTO conversation_members (conversation_id, user_id)
    SELECT 'basbosta-private', users.id FROM users
    WHERE users.firebase_uid IN ('{rabea_uid}', '{basbosa_uid}')
      AND NOT EXISTS (
        SELECT 1 FROM conversation_members
        WHERE conversation_id = 'basbosta-private' AND user_id = users.id
      );
    SELECT 'bootstrap' AS operation, COUNT(*) AS authorizedUsers FROM users
      WHERE firebase_uid IN ('{rabea_uid}', '{basbosa_uid}') AND is_active = 1;
    SELECT 'conversation' AS operation, COUNT(*) AS members FROM conversation_members
      WHERE conversation_id = 'basbosta-private';
    """
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", suffix=".sql", dir=ROOT, delete=False
    ) as file:
        file.write(sql)
        sql_path = Path(file.name)
    node = shutil.which("node") or "node"
    command = [
        node,
        str(ROOT / "node_modules" / "wrangler" / "bin" / "wrangler.js"),
        "d1",
        "execute",
        "basbosta-db",
        f"--file={sql_path}",
        "--json",
        "--remote" if args.remote else "--local",
    ]
    try:
        print(
            f"Provisioning exactly two private user profiles in {'remote' if args.remote else 'local'} D1."
        )
        subprocess.run(command, cwd=ROOT, check=True)
    finally:
        sql_path.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
