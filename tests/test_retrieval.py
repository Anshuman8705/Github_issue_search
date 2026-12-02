import json
import os
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg import sql

from app.api import main as api
from app.ingest.pilot import activate_snapshot, rollback_snapshot
from app.search.model import ModelUnavailable
from app.search.retrieval import build_embeddings, fuse, retrieve

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


def fake_encoder(texts):
    return [[1.0, 0.0] if "export" in text.lower() else [0.0, 1.0] for text in texts]


class RetrievalTest(unittest.TestCase):
    def test_fusion_uses_agreement_and_stable_ties(self):
        self.assertEqual(fuse([(2,), (3,)], [(1,), (3,)]), [(3,), (1,), (2,)])

    def test_readiness_requires_the_application_migrations(self):
        dsn = os.environ["DATABASE_URL"]
        name = f"readiness_test_{uuid4().hex}"
        namespace = sql.Identifier(name)
        migrations = sorted(MIGRATIONS.glob("*.sql"))

        def connect():
            return psycopg.connect(dsn, options=f"-c search_path={name}")

        with psycopg.connect(dsn, autocommit=True) as admin:
            admin.execute(sql.SQL("CREATE SCHEMA {}").format(namespace))
            try:
                with connect() as connection:
                    for migration in migrations[:2]:
                        connection.execute(migration.read_text(encoding="utf-8"))
                    connection.execute("""
                        INSERT INTO issues (issue_number, title, body, state, created_at)
                        VALUES (1, 'CSV export crashes', '', 'open', now())
                    """)

                with patch.object(api, "connect", side_effect=connect):
                    for response in (api.ready(), api.repositories()):
                        self.assertEqual(response.status_code, 503)
                        self.assertEqual(json.loads(response.body)["error"]["code"], "schema_not_ready")

                    with connect() as connection:
                        for migration in migrations:
                            connection.execute(migration.read_text(encoding="utf-8"))

                    ready = api.ready()
                    self.assertEqual(ready.status_code, 200)
                    self.assertEqual(ready.headers["Cache-Control"], "no-store")
                    self.assertEqual(json.loads(ready.body)["index_version"], "legacy")
                    repository = json.loads(api.repositories().body)["repos"][0]
                    self.assertEqual(repository["issue_count"], 1)
            finally:
                admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(namespace))

    def test_snapshot_refresh_reuses_vectors_and_rollback_restores_text(self):
        original = {
            "repository": "microsoft/vscode",
            "issues": [
                {"issue_number": 1, "title": "CSV export crashes", "body": "On an empty project.",
                 "state": "open", "created_at": "2026-01-01T00:00:00Z"},
                {"issue_number": 2, "title": "Terminal scrolling", "body": "",
                 "state": "open", "created_at": "2026-02-01T00:00:00Z"},
            ],
        }
        refreshed = deepcopy(original)
        refreshed["issues"][0]["state"] = "closed"
        refreshed["issues"][1]["body"] = "Scrolling is slow."
        namespace = sql.Identifier(f"retrieval_test_{uuid4().hex}")
        with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
            connection.execute(sql.SQL("CREATE SCHEMA {}").format(namespace))
            connection.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(namespace))
            for migration in sorted(MIGRATIONS.glob("*.sql")):
                connection.execute(migration.read_text(encoding="utf-8"))
            self.assertEqual(activate_snapshot(connection, original), 2)
            self.assertEqual(build_embeddings(connection, encoder=fake_encoder), 2)
            self.assertEqual(activate_snapshot(connection, original), 2)
            self.assertEqual(build_embeddings(connection, encoder=fake_encoder), 0)

            strong = retrieve(connection, "CSV export crashes", method="keyword", reliable_only=True)
            self.assertEqual([item["issue_number"] for item in strong], [1])
            weak = retrieve(connection, "CSV installer crashes while loading settings", method="keyword",
                            reliable_only=True)
            self.assertEqual(weak, [])

            semantic = retrieve(connection, "Export document", method="semantic",
                                before="2026-01-15T00:00:00Z", encoder=fake_encoder)
            self.assertEqual([item["issue_number"] for item in semantic], [1])
            self.assertEqual(activate_snapshot(connection, refreshed), 2)
            with self.assertRaises(ModelUnavailable):
                retrieve(connection, "Export document", method="hybrid", encoder=fake_encoder)
            self.assertEqual(build_embeddings(connection, encoder=fake_encoder), 1)
            hybrid = retrieve(connection, "Export document", method="hybrid", encoder=fake_encoder)
            self.assertEqual((hybrid[0]["issue_number"], hybrid[0]["state"]), (1, "closed"))

            self.assertEqual(rollback_snapshot(connection), 2)
            self.assertEqual(connection.execute(
                "SELECT body FROM issues WHERE issue_number = 2"
            ).fetchone(), ("",))
            self.assertEqual(connection.execute("SELECT count(*) FROM issue_snapshots").fetchone(), (2,))
            # Roll back the isolated schema with the data at the end of the test.
            connection.rollback()
