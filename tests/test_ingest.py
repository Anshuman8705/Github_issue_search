import json
import unittest
from email.message import Message
from http.client import IncompleteRead
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from app import cli
from app.ingest import pilot


class GitHubSyncTest(unittest.TestCase):
    @patch.object(pilot.time, "sleep")
    @patch.object(pilot, "urlopen")
    def test_retries_a_truncated_download(self, open_url, sleep):
        response = open_url.return_value.__enter__.return_value
        response.read.side_effect = [IncompleteRead(b'[{"number":'), b'[{"number": 12}]']

        self.assertEqual(pilot.github_json("/repos/microsoft/vscode/issues"), [{"number": 12}])
        self.assertEqual(open_url.call_count, 2)
        sleep.assert_called_once_with(1)

    @patch.object(cli, "sleep", side_effect=KeyboardInterrupt)
    @patch.object(cli, "activate_snapshot")
    @patch.object(cli.psycopg, "connect")
    @patch.object(pilot.time, "sleep")
    @patch.object(pilot, "urlopen")
    def test_partial_refresh_never_activates_and_worker_stays_alive(
        self, open_url, http_sleep, connect, activate, worker_sleep,
    ):
        connection = connect.return_value.__enter__.return_value
        connection.execute.return_value.fetchone.return_value = (True,)
        response = open_url.return_value.__enter__.return_value
        response.read.side_effect = IncompleteRead(b"[1,")

        with self.assertRaises(KeyboardInterrupt):
            cli.watch_index("unused", 3, False, 900)

        self.assertEqual(open_url.call_count, 3)
        self.assertEqual([call.args for call in http_sleep.call_args_list], [(1,), (2,)])
        worker_sleep.assert_called_once_with(900)
        activate.assert_not_called()

    @patch.object(pilot.time, "time", return_value=1000)
    @patch.object(pilot, "urlopen")
    def test_rate_limit_honors_reset_and_retry_after(self, open_url, _time):
        headers = Message()
        headers["X-RateLimit-Remaining"] = "0"
        headers["X-RateLimit-Reset"] = "2500"
        headers["Retry-After"] = "120"
        open_url.side_effect = HTTPError(pilot.API, 429, "Rate limited", headers, BytesIO())

        with self.assertRaises(pilot.GitHubRateLimited) as error:
            pilot.github_json("/repos/microsoft/vscode/issues")

        self.assertEqual(error.exception.retry_after, 1501)
        open_url.assert_called_once()

    @patch.object(cli, "sleep", side_effect=KeyboardInterrupt)
    @patch.object(cli, "refresh_index", side_effect=pilot.GitHubRateLimited(1501))
    def test_worker_waits_for_rate_limit(self, _refresh, sleep):
        with self.assertRaises(KeyboardInterrupt):
            cli.watch_index("unused", 3, False, 900)
        sleep.assert_called_once_with(1501)

    @patch.object(pilot, "urlopen")
    def test_small_batches_preserve_the_window_and_skip_pull_requests(self, open_url):
        def get_page(request, timeout):
            params = parse_qs(urlsplit(request.full_url).query)
            self.assertEqual(params["per_page"], ["25"])
            self.assertEqual(params["state"], ["all"])
            start = (int(params["page"][0]) - 1) * 25 + 1
            issues = [
                {"number": number, "state": "open", "title": f"Issue {number}",
                 "created_at": "2026-01-01T00:00:00Z"}
                for number in range(start, start + 25)
            ]
            issues[0]["pull_request"] = {}
            return BytesIO(json.dumps(issues).encode())

        open_url.side_effect = get_page
        snapshot = pilot.fetch_recent_snapshot(2)

        self.assertEqual(open_url.call_count, 8)
        self.assertEqual([issue["issue_number"] for issue in snapshot["issues"]],
                         [number for number in range(1, 201) if number % 25 != 1])
