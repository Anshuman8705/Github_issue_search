import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import psycopg

from app.ingest.pilot import load_snapshot
from app.search.keyword import search


class KeywordSearchTest(unittest.TestCase):
    def setUp(self):
        self.connection = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
        self.addCleanup(self.connection.close)
        self.connection.execute("CREATE TEMP TABLE issues (LIKE public.issues INCLUDING ALL)")
        with self.connection.cursor() as cursor:
            cursor.executemany(
                "INSERT INTO issues (issue_number, title, body, state, created_at) "
                "VALUES (%s, %s, %s, 'open', %s)",
                [
                    (1, "Export crashes", "CSV export crashes with an empty input.",
                     "2025-01-01T00:00:00Z"),
                    (2, "Export crashes", "", "2025-01-02T00:00:00Z"),
                    (3, "Export crashes", "", "2025-01-04T00:00:00Z"),
                    (4, "Terminal scrolling", "", "2025-01-01T00:00:00Z"),
                ],
            )

    def test_excludes_the_draft_and_future_issues(self):
        results = search(self.connection, "Export crashes", before="2025-01-03T00:00:00Z", exclude=2)
        self.assertEqual([result["issue_number"] for result in results], [1])
        result = results[0]
        self.assertEqual(result["excerpt"], "CSV export crashes with an empty input.")
        self.assertEqual(result["url"], "https://github.com/microsoft/vscode/issues/1")

    def test_returns_no_results_for_stop_words(self):
        self.assertEqual(search(self.connection, "the and of"), [])

    def test_punctuation_is_text_and_ranking_is_stable(self):
        results = search(self.connection, """'export' OR "crashes"; + résultat?!""")
        self.assertEqual([result["issue_number"] for result in results], [1, 2, 3])

    def test_failed_reload_preserves_existing_issues(self):
        issue = {
            "issue_number": 42, "title": "Example", "body": "", "state": "open",
            "created_at": "2025-01-01T00:00:00Z",
        }
        with TemporaryDirectory() as scratch:
            snapshot = Path(scratch) / "duplicate.json"
            snapshot.write_text(json.dumps({
                "repository": "microsoft/vscode", "issues": [issue, issue],
            }), encoding="utf-8")
            with self.assertRaises(psycopg.errors.UniqueViolation):
                load_snapshot(self.connection, snapshot)
        self.assertEqual(self.connection.execute("SELECT count(*) FROM issues").fetchone(), (4,))
