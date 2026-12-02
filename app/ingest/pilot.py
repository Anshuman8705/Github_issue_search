"""Create and load a small, dated corpus of public VS Code bug reports."""

import csv
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import IncompleteRead
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from psycopg.types.json import Jsonb

REPOSITORY = "microsoft/vscode"
API = "https://api.github.com"
SAMPLE_SIZE = 12
REFRESH_WINDOW_PAGE = 100
GITHUB_BATCH_SIZE = 25


class GitHubRateLimited(ValueError):
    def __init__(self, retry_after):
        super().__init__(f"GitHub's rate limit was reached. Retry in {retry_after} seconds or later.")
        self.retry_after = retry_after


def read_pairs(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        pairs = []
        for row in csv.DictReader(source):
            if row["repository"] != REPOSITORY:
                raise ValueError(f"The pilot only supports {REPOSITORY}.")
            pairs.append((int(row["duplicate_issue_number"]), int(row["original_issue_number"])))
    if not pairs or len({duplicate for duplicate, _ in pairs}) != len(pairs):
        raise ValueError("The answer key must contain distinct draft issue numbers.")
    return pairs


def github_json(path, **parameters):
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "github-issue-search-pilot",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token := os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    query = f"?{urlencode(parameters)}" if parameters else ""
    request = Request(f"{API}{path}{query}", headers=headers)
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        except HTTPError as error:
            transient = error.code in (500, 502, 503, 504)
            delay = error.headers.get("Retry-After")
            exhausted = error.headers.get("X-RateLimit-Remaining") == "0"
            if error.code == 429 or (error.code == 403 and (delay or exhausted)):
                reset = error.headers.get("X-RateLimit-Reset", "")
                server_delay = int(delay) if delay and delay.isdecimal() else 0
                reset_delay = int(reset) + 1 - int(time.time()) if exhausted and reset.isdecimal() else 0
                raise GitHubRateLimited(max(60, server_delay, reset_delay)) from error
            if not transient or attempt == 2 or (delay and (not delay.isdigit() or int(delay) > 15)):
                raise
        except (URLError, TimeoutError, ConnectionError, IncompleteRead, json.JSONDecodeError,
                UnicodeDecodeError) as error:
            if attempt == 2:
                raise OSError("A complete GitHub response could not be read after three attempts.") from error
            delay = None
        time.sleep(int(delay) if delay else 2 ** attempt)


def issue_record(data):
    return {
        "issue_number": data["number"],
        "title": data["title"],
        "body": data.get("body") or "",
        "state": data["state"],
        "created_at": data["created_at"],
    }


def fetch_issue(number):
    data = github_json(f"/repos/{REPOSITORY}/issues/{number}")
    if "pull_request" in data or data["number"] != number:
        raise ValueError(f"Expected VS Code issue #{number}.")
    return issue_record(data)


def fetch_snapshot(pairs_path, destination):
    pairs = read_pairs(pairs_path)
    numbers = sorted({number for pair in pairs for number in pair})
    with ThreadPoolExecutor(max_workers=4) as requests:
        issues = {issue["issue_number"]: issue for issue in requests.map(fetch_issue, numbers)}

    for duplicate, original in pairs:
        filed = datetime.fromisoformat(issues[duplicate]["created_at"])
        if datetime.fromisoformat(issues[original]["created_at"]) >= filed:
            raise ValueError(f"Original issue #{original} must predate #{duplicate}.")

    for duplicate, _ in pairs:
        filed = datetime.fromisoformat(issues[duplicate]["created_at"])
        lower = (filed - timedelta(days=30)).date()
        upper = (filed - timedelta(days=1)).date()
        page = github_json(
            "/search/issues",
            q=f"repo:{REPOSITORY} is:issue label:bug created:{lower}..{upper}",
            sort="created", order="desc", per_page=SAMPLE_SIZE,
        )
        if page["incomplete_results"] or not page["items"]:
            raise ValueError(f"Could not collect nearby comparison issues for #{duplicate}.")
        for data in page["items"]:
            if "pull_request" not in data:
                issues.setdefault(data["number"], issue_record(data))

    snapshot = {
        "repository": REPOSITORY,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "issues": [issues[number] for number in sorted(issues)],
    }
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                                dir=destination.parent, delete=False) as output:
            temporary = Path(output.name)
            json.dump(snapshot, output, ensure_ascii=False, indent=2)
            output.write("\n")
        # Link the completed file atomically without replacing an existing fixture.
        destination.hardlink_to(temporary)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return len(issues)


def load_snapshot(connection, path):
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    return activate_snapshot(connection, snapshot)


def fetch_recent_snapshot(max_pages):
    """Fetch the latest records in small batches without changing the configured window."""
    issues = {}
    batches = max_pages * (REFRESH_WINDOW_PAGE // GITHUB_BATCH_SIZE)
    for page in range(1, batches + 1):
        batch = github_json(
            f"/repos/{REPOSITORY}/issues", state="all", sort="created",
            direction="desc", per_page=GITHUB_BATCH_SIZE, page=page,
        )
        for data in batch:
            if "pull_request" not in data:
                issues.setdefault(data["number"], issue_record(data))
        if len(batch) < GITHUB_BATCH_SIZE:
            break
    return {
        "repository": REPOSITORY,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "issues": [issues[number] for number in sorted(issues)],
    }


def activate_snapshot(connection, snapshot):
    if snapshot["repository"] != REPOSITORY or not snapshot["issues"]:
        raise ValueError("Provide a nonempty VS Code pilot snapshot.")
    records = sorted(snapshot["issues"], key=lambda issue: issue["issue_number"])
    encoded = json.dumps(records, sort_keys=True, ensure_ascii=False).encode("utf-8")
    version = hashlib.sha256(encoded).hexdigest()

    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute("LOCK TABLE issues IN SHARE ROW EXCLUSIVE MODE")
        cursor.execute("""
            CREATE TEMP TABLE incoming_issues (
                issue_number integer PRIMARY KEY, title text NOT NULL, body text NOT NULL,
                state text NOT NULL, created_at timestamptz NOT NULL
            ) ON COMMIT DROP
        """)
        cursor.executemany(
            """
            INSERT INTO incoming_issues (issue_number, title, body, state, created_at)
            VALUES (%(issue_number)s, %(title)s, %(body)s, %(state)s, %(created_at)s)
            """,
            records,
        )
        cursor.execute("""
            INSERT INTO issues (issue_number, title, body, state, created_at)
            SELECT issue_number, title, body, state, created_at FROM incoming_issues
            ON CONFLICT (issue_number) DO UPDATE
            SET title = excluded.title, body = excluded.body, state = excluded.state,
                created_at = excluded.created_at
            WHERE (issues.title, issues.body, issues.state, issues.created_at)
                IS DISTINCT FROM (excluded.title, excluded.body, excluded.state, excluded.created_at)
        """)
        cursor.execute("""
            DELETE FROM issues WHERE NOT EXISTS (
                SELECT 1 FROM incoming_issues WHERE incoming_issues.issue_number = issues.issue_number
            )
        """)
        cursor.execute("""
            DELETE FROM issue_embeddings AS embedding USING issues
            WHERE issues.issue_number = embedding.issue_number AND issues.content_hash <> embedding.content_hash
        """)
        cursor.execute(
            "INSERT INTO issue_snapshots (version, data) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (version, Jsonb(snapshot)),
        )
        cursor.execute("""
            INSERT INTO issue_index (active_version) VALUES (%s)
            ON CONFLICT (singleton) DO UPDATE
            SET active_version = excluded.active_version,
                previous_version = CASE WHEN issue_index.active_version <> excluded.active_version
                    THEN issue_index.active_version ELSE issue_index.previous_version END,
                activated_at = now()
        """, (version,))
        cursor.execute("""
            DELETE FROM issue_snapshots AS snapshot WHERE NOT EXISTS (
                SELECT 1 FROM issue_index
                WHERE snapshot.version IN (active_version, previous_version)
            )
        """)
        cursor.execute("DROP TABLE pg_temp.incoming_issues")
    return len(records)


def rollback_snapshot(connection):
    with connection.transaction():
        connection.execute("LOCK TABLE issues IN SHARE ROW EXCLUSIVE MODE")
        record = connection.execute("""
            SELECT data FROM issue_index JOIN issue_snapshots
              ON issue_index.previous_version = issue_snapshots.version
        """).fetchone()
        if record is None:
            raise ValueError("There is no previous issue snapshot to restore.")
        return activate_snapshot(connection, record[0])
