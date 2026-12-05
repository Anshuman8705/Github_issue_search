import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from fastapi import Request

from app.api.main import SearchDraft, search_issues
from app.search import public_github


class PublicGitHubTest(unittest.TestCase):
    def test_repository_input_accepts_slug_and_github_repository_url(self):
        for value in ("pallets/flask", " https://github.com/pallets/flask/ ",
                      "https://www.github.com/pallets/flask.git?tab=readme#readme"):
            self.assertEqual(public_github.repository_slug(value), "pallets/flask")

    def test_untrusted_urls_and_query_operators_are_rejected(self):
        for value in ("https://github.com.example/pallets/flask", "https://github.com@evil.test/a/b",
                      "http://localhost/pallets/flask", "owner/%2E%2E", "owner/repo is:pr"):
            with self.assertRaises(public_github.PublicSearchError):
                public_github.repository_slug(value)

    @patch("app.api.main.connect")
    @patch.object(public_github, "github_json")
    def test_public_search_is_live_scoped_and_does_not_require_the_index(self, github, connect):
        issue = {"number": 17, "title": "Session cookie domain", "state": "closed",
                 "body": "The session cookie domain is incorrect.",
                 "html_url": "https://github.com/pallets/flask/issues/17"}
        github.side_effect = [
            {"full_name": "pallets/flask", "has_issues": True},
            {"items": [dict(issue, html_url="https://github.com/other/repo/issues/17"),
                       dict(issue, pull_request={}), issue],
             "incomplete_results": True},
        ]
        result = search_issues(
            SearchDraft(repo_slug="https://github.com/pallets/flask", title="Session cookie domain",
                        body="description-stays-local"),
            Request({"type": "http"}),
        )
        self.assertEqual(result.status_code, 200)
        payload = json.loads(result.body)
        self.assertEqual((payload["repo_slug"], payload["source"], payload["index_version"]),
                         ("pallets/flask", "github", None))
        self.assertTrue(payload["incomplete"])
        self.assertEqual(len(payload["results"]), 1)
        self.assertEqual(payload["results"][0]["body"], issue["body"])
        self.assertEqual(payload["results"][0]["state"], "closed")
        github.assert_any_call("/repos/pallets/flask", missing_repo=True)
        request = github.call_args.args[0]
        query = parse_qs(urlsplit(request).query)["q"][0]
        self.assertIn("repo:pallets/flask is:issue", query)
        self.assertNotIn("description-stays-local", request)
        connect.assert_not_called()

    @patch.object(public_github, "urlopen")
    def test_github_rate_limit_is_distinct_from_an_empty_result(self, urlopen):
        urlopen.side_effect = HTTPError("https://api.github.com/search/issues", 403,
                                      "Rate limited", {"Retry-After": "45"}, None)
        with self.assertRaises(public_github.PublicSearchError) as caught:
            public_github.github_json("/search/issues")
        self.assertEqual((caught.exception.status, caught.exception.retry_after), (429, "45"))
        self.assertIsNone(urlopen.call_args.args[0].get_header("Authorization"))
