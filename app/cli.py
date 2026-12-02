"""Command-line entry points for the first search milestone."""

import argparse
import json
import os
import sys
from pathlib import Path
from time import sleep

import psycopg

from app.ingest.pilot import (
    GitHubRateLimited, activate_snapshot, fetch_recent_snapshot, fetch_snapshot, load_snapshot,
    rollback_snapshot,
)
from app.search.keyword import search
from app.search.model import ModelUnavailable, fetch_model, model_directory
from app.search.retrieval import METHODS, build_embeddings, retrieve
from evaluation.benchmark import NO_MATCHES, benchmark
from evaluation.pilot import evaluate

ROOT = Path(__file__).resolve().parents[1]
PAIRS = ROOT / "evaluation" / "pilot_pairs.csv"
SNAPSHOT = ROOT / "evaluation" / "pilot_snapshot.json"
MIGRATIONS = ROOT / "migrations"
REFRESH_LOCK = 43861960
SYNC_ERRORS = (psycopg.Error, ValueError, OSError, KeyError, TypeError, ModelUnavailable)
SCHEMA_LOCK = 43861961


def initialize_schema(connection):
    with connection.transaction():
        connection.execute("SELECT pg_advisory_xact_lock(%s)", (SCHEMA_LOCK,))
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            connection.execute(migration.read_text(encoding="utf-8"))


def refresh_index(dsn, pages, embed):
    with psycopg.connect(dsn, autocommit=True, connect_timeout=5) as connection:
        if not connection.execute("SELECT pg_try_advisory_lock(%s)", (REFRESH_LOCK,)).fetchone()[0]:
            print("An index refresh is already running.", flush=True)
            return
        connection.execute("""
            INSERT INTO sync_status (started_at, status) VALUES (now(), 'running')
            ON CONFLICT (singleton) DO UPDATE SET started_at = now(), finished_at = NULL,
                status = 'running', error_type = NULL
        """)
        try:
            snapshot = fetch_recent_snapshot(pages)
            with connection.transaction():
                count = activate_snapshot(connection, snapshot)
                embedded = build_embeddings(connection) if embed else None
                connection.execute("UPDATE sync_status SET status = 'success', finished_at = clock_timestamp()")
        except SYNC_ERRORS as error:
            if not connection.closed:
                connection.execute("""
                    UPDATE sync_status SET status = 'failed', finished_at = now(), error_type = %s
                """, (type(error).__name__,))
            raise
        print(f"Activated {count} issues.", flush=True)
        if embedded is not None:
            print(f"Embedded {embedded} new or changed issues.", flush=True)


def watch_index(dsn, pages, embed, interval):
    while True:
        delay = interval
        try:
            refresh_index(dsn, pages, embed)
        except GitHubRateLimited as error:
            delay = max(delay, error.retry_after)
            print(f"GitHub rate limit reached. Retrying in {delay} seconds.", file=sys.stderr, flush=True)
        except SYNC_ERRORS as error:
            print(f"Index refresh failed ({type(error).__name__}). Retrying in {interval} seconds.",
                  file=sys.stderr, flush=True)
        sleep(delay)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init-db", help="Create the search table and index.")
    fetch = commands.add_parser("fetch-pilot", help="Fetch a fresh pilot snapshot from GitHub.")
    fetch.add_argument("--output", type=Path, required=True)
    load = commands.add_parser("load-pilot", help="Load a local snapshot into a dedicated database.")
    load.add_argument("--snapshot", type=Path, default=SNAPSHOT)
    refresh = commands.add_parser("refresh", help="Replace the active index with recent GitHub issues.")
    watch = commands.add_parser("watch", help="Refresh the GitHub issue index on a schedule.")
    for command in (refresh, watch):
        command.add_argument("--pages", type=int, choices=range(1, 21), default=3, metavar="1–20",
                             help="Size of the refresh window in units of 100 GitHub records.")
        command.add_argument("--embed", action="store_true", help="Build vectors before activating the refresh.")
    watch.add_argument("--interval", type=int, default=900, metavar="SECONDS",
                       help="Seconds between refresh attempts (minimum 60, default 900).")
    commands.add_parser("rollback", help="Restore the previous searchable issue snapshot.")
    commands.add_parser("fetch-model", help="Download the pinned model for offline CPU inference.")
    commands.add_parser("build-embeddings", help="Create embeddings for new or changed issues.")
    query = commands.add_parser("search", help="Show up to three matches for a draft.")
    query.add_argument("title")
    query.add_argument("--body", default="")
    query.add_argument("--method", choices=METHODS, default="keyword")
    commands.add_parser("evaluate", help="Compare the results with the five known duplicates.")
    comparison = commands.add_parser("benchmark", help="Compare ranking methods in an isolated schema.")
    comparison.add_argument("--snapshot", type=Path, default=SNAPSHOT)
    comparison.add_argument("--pairs", type=Path, default=PAIRS)
    comparison.add_argument("--no-matches", type=Path, default=NO_MATCHES)
    comparison.add_argument("--reliable-only", action="store_true", help="Apply the web search evidence rule.")
    args = parser.parse_args()
    if args.command == "watch" and args.interval < 60:
        watch.error("--interval must be at least 60 seconds")

    try:
        if args.command == "fetch-pilot":
            if args.output.exists():
                raise ValueError("Choose a new output path for the refreshed snapshot.")
            print(f"Fetched {fetch_snapshot(PAIRS, args.output)} issues.")
            return 0
        if args.command == "fetch-model":
            directory = model_directory()
            fetch_model(directory)
            print(f"MiniLM is available in {directory}.")
            return 0

        dsn = os.environ.get("DATABASE_URL")
        if not dsn:
            raise ValueError("Set DATABASE_URL to a dedicated PostgreSQL database first.")
        if args.command == "watch":
            try:
                watch_index(dsn, args.pages, args.embed, args.interval)
            except KeyboardInterrupt:
                return 0
        if args.command == "refresh":
            refresh_index(dsn, args.pages, args.embed)
            return 0
        with psycopg.connect(dsn, autocommit=True, connect_timeout=5) as connection:
            if args.command == "init-db":
                initialize_schema(connection)
                print("Search schema and index are ready.")
            elif args.command == "load-pilot":
                print(f"Loaded {load_snapshot(connection, args.snapshot)} issues.")
            elif args.command == "rollback":
                print(f"Restored {rollback_snapshot(connection)} issues.")
            elif args.command == "build-embeddings":
                print(f"Embedded {build_embeddings(connection)} new or changed issues.")
            elif args.command == "search":
                if args.method == "keyword":
                    matches = search(connection, args.title, args.body)
                else:
                    with connection.transaction():
                        connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                        matches = retrieve(connection, args.title, args.body, method=args.method)
                if matches:
                    print(json.dumps(matches, indent=2))
                else:
                    print("No matches. Try adding an error message or the affected feature.")
            elif args.command == "evaluate":
                print(json.dumps(evaluate(connection, PAIRS), indent=2))
            elif args.command == "benchmark":
                print(json.dumps(benchmark(connection, args.snapshot, args.pairs, args.no_matches,
                                           reliable_only=args.reliable_only),
                                 indent=2))
    except psycopg.OperationalError:
        print("Could not connect to PostgreSQL. Check DATABASE_URL and server availability.",
              file=sys.stderr)
        return 1
    except psycopg.Error as error:
        print(f"PostgreSQL error: {error.diag.message_primary}", file=sys.stderr)
        return 1
    except (ValueError, OSError, KeyError, ModelUnavailable) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
