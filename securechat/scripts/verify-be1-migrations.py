"""Verify merged migration histories with the real Compose migration runner.

Requires the selected project's PostgreSQL to be running. Uses temporary schemas,
never the application's public schema, down migrations, or volume removal.
"""

import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="securechat-local")
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    compose = ["docker", "compose", "-p", args.project, "-f", "docker-compose.yml"]

    def run(command, data=None):
        result = subprocess.run(
            command, cwd=root, input=data, text=True, encoding="utf-8",
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120,
        )
        if result.returncode:
            raise RuntimeError(result.stderr.strip() or result.stdout.strip())
        return result.stdout.strip()

    postgres = run(compose + ["ps", "-q", "postgres"])
    if not postgres or len(postgres.splitlines()) != 1:
        raise RuntimeError("Expected exactly one running PostgreSQL in the selected project")

    def sql(statement):
        return run(["docker", "exec", "-i", postgres, "psql", "-X", "-U",
                    "securechat", "-d", "securechat", "-v", "ON_ERROR_STOP=1",
                    "-At"], statement)

    results = []
    with tempfile.TemporaryDirectory(prefix="securechat-pr9-migrations-") as temp:
        legacy = Path(temp)
        for path in (root / "backend/migrations").glob("*.sql"):
            if int(path.name.split("_", 1)[0]) <= 4:
                shutil.copy2(path, legacy / path.name)
        for path in (root / "docs/migrations/legacy-be1").glob("*.sql"):
            shutil.copy2(path, legacy / path.name)

        for history in ["fresh", "mainline_version_6", "legacy_be1_version_5"]:
            schema = "be1_upgrade_" + uuid.uuid4().hex
            # Generated identifiers are safe for search_path and schema DDL.
            sql("CREATE SCHEMA " + schema)
            dsn = ("postgres://securechat:securechat@postgres:5432/securechat"
                   "?sslmode=disable&search_path=" + schema)

            def migrate(legacy_history=False, steps=None):
                command = compose + ["run", "--rm", "--no-deps", "-T"]
                if legacy_history:
                    command += ["-v", str(legacy) + ":/legacy-migrations:ro"]
                command += ["migrate", "-path=" + (
                    "/legacy-migrations" if legacy_history else "/migrations"),
                    "-database=" + dsn, "up"]
                if steps is not None:
                    command.append(str(steps))
                run(command)

            def query(statement):
                return sql("SET search_path TO " + schema + ";\n" + statement).removeprefix("SET\n")

            try:
                migrate(legacy_history=history == "legacy_be1_version_5",
                        steps=6 if history == "mainline_version_6" else None)
                initial = query("SELECT version || ':' || dirty FROM schema_migrations;")
                expected = {"fresh": "8:false", "mainline_version_6": "6:false",
                            "legacy_be1_version_5": "5:false"}[history]
                if initial != expected:
                    raise AssertionError((history, "initial migration state", initial))

                sender, peer, conv, message, event, attachment = [str(uuid.uuid4()) for _ in range(6)]
                query(f"""
                    INSERT INTO users(id,username,password_hash) VALUES
                        ('{sender}','upgrade_sender','opaque-fixture-hash'),
                        ('{peer}','upgrade_peer',NULL);
                    INSERT INTO conversations(id,last_seq) VALUES ('{conv}',1);
                    INSERT INTO conversation_members(conversation_id,user_id) VALUES
                        ('{conv}','{sender}'),('{conv}','{peer}');
                    INSERT INTO messages(id,conversation_id,seq,sender_id,client_message_id,ciphertext)
                        VALUES ('{message}','{conv}',1,'{sender}','upgrade-preserve',decode('010203','hex'));
                    INSERT INTO outbox(event_id,event_type,topic,key,payload)
                        VALUES ('{event}','MessageAccepted','chat.messages','{conv}','{{}}');
                """)
                attachment_sql = f"""
                    INSERT INTO attachments(id,conversation_id,uploader_id,object_key,size_bytes,status,created_seq,expires_at)
                        VALUES ('{attachment}','{conv}','{sender}','upgrade-preserve',3,'ready',1,now()+interval '1 hour');
                """
                has_attachment = history != "legacy_be1_version_5"
                if has_attachment:
                    query(attachment_sql)

                def fingerprint():
                    tables = {
                        "users": "SELECT id,username,created_at,password_hash FROM users ORDER BY id",
                        "conversations": "SELECT * FROM conversations ORDER BY id",
                        "members": "SELECT * FROM conversation_members ORDER BY user_id",
                        "messages": "SELECT * FROM messages ORDER BY id",
                        "outbox": "SELECT * FROM outbox ORDER BY id",
                    }
                    if has_attachment:
                        tables["attachments"] = "SELECT * FROM attachments ORDER BY id"
                    return {name: query("SELECT md5(jsonb_agg(to_jsonb(t))::text) FROM (" + statement + ") t;")
                            for name, statement in tables.items()}

                before = fingerprint()
                migrate()
                if fingerprint() != before:
                    raise AssertionError((history, "existing data changed during upgrade"))
                if not has_attachment:
                    query(attachment_sql)  # Version 8 restores the skipped attachment schema.
                ready = query("""
                    SELECT (SELECT version = 8 AND NOT dirty FROM schema_migrations)
                        AND (SELECT count(*) = 1 FROM attachments WHERE object_key='upgrade-preserve')
                        AND (SELECT count(*) = 3 FROM pg_indexes WHERE schemaname=current_schema()
                            AND indexname IN ('idx_users_username_lower_prefix','idx_attachments_expiry','idx_attachments_uploader'))
                        AND (SELECT count(*) = 3 FROM information_schema.columns WHERE table_schema=current_schema()
                            AND table_name='users' AND column_name IN ('recovery_hash','recovery_failures','recovery_locked_until'));
                """)
                if ready != "t":
                    raise AssertionError((history, "final schema incomplete", ready))
                # Normal forward up is safe to repeat at the current version.
                migrate()
                if fingerprint() != before or query("SELECT version || ':' || dirty FROM schema_migrations;") != "8:false":
                    raise AssertionError((history, "repeat forward up changed state"))
                results.append({"history": history, "initialVersion": initial,
                                "finalVersion": 8, "dirty": False,
                                "existingDataPreserved": True, "attachmentAvailable": True,
                                "repeatUpSafe": True, "passed": True})
            finally:
                sql("DROP SCHEMA " + schema + " CASCADE")
                if sql("SELECT count(*) FROM pg_namespace WHERE nspname='" + schema + "';") != "0":
                    raise AssertionError("Temporary migration schema was not removed")

    report = {
        "at": datetime.now(timezone.utc).isoformat(), "project": args.project,
        "runner": "migrate/migrate:v4.17.1 via docker-compose.yml",
        "passed": True, "cases": results, "temporarySchemasRemoved": True,
        "migrations": {path.name: hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
                       for path in sorted((root / "backend/migrations").glob("*.up.sql"))},
    }
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"passed": True, "cases": len(results), "report": str(args.report)}))


if __name__ == "__main__":
    main()
