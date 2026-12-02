"""Compare three ranking methods on a frozen corpus and labeled queries."""

import hashlib
import math
import re
from collections import defaultdict
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from psycopg import sql

from app.ingest.pilot import load_snapshot, read_pairs
from app.search.model import MODEL_REVISION, get_encoder, model_directory
from app.search.retrieval import METHODS, RANKING_VERSION, RELIABLE_RANKING_VERSION, build_embeddings, retrieve
from evaluation.pilot import get_pilot_draft

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "evaluation" / "pilot_snapshot.json"
PAIRS = ROOT / "evaluation" / "pilot_pairs.csv"
NO_MATCHES = ROOT / "evaluation" / "pilot_no_matches.txt"


def _input_digest(path):
    return hashlib.sha256(path.read_text(encoding="utf-8").encode("utf-8")).hexdigest()


def benchmark(connection, snapshot=SNAPSHOT, pairs=PAIRS, no_matches=NO_MATCHES, *, reliable_only=False):
    encoder = get_encoder(model_directory())
    encoder(["Warm up the local model."])
    schema = sql.Identifier(f"rank_eval_{uuid4().hex}")
    with connection.transaction():
        connection.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        connection.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(schema))
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            connection.execute(migration.read_text(encoding="utf-8"))
        count = load_snapshot(connection, snapshot)
        build_embeddings(connection, encoder=encoder)
        metrics = _measure(connection, encoder, pairs, no_matches, reliable_only=reliable_only)
        connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
    return {
        "corpus": snapshot.name,
        "corpus_sha256": _input_digest(snapshot),
        "pairs_sha256": _input_digest(pairs),
        "no_matches_sha256": _input_digest(no_matches),
        "issues": count,
        "model_revision": MODEL_REVISION,
        "ranking_version": RELIABLE_RANKING_VERSION if reliable_only else RANKING_VERSION,
        "methods": metrics,
    }


def _measure(connection, encoder, pairs_path, no_matches_path, *, reliable_only):
    pairs = read_pairs(pairs_path)
    negatives = [line.strip() for line in no_matches_path.read_text(encoding="utf-8").splitlines()
                 if line.strip()]
    cases = defaultdict(list)
    durations = defaultdict(list)
    no_match_cases = defaultdict(list)

    for duplicate, original in pairs:
        title, filed = get_pilot_draft(connection, duplicate, original)
        draft = re.sub(r"https?://\S+|#\d+", "", title).strip()
        for method in METHODS:
            start = perf_counter()
            results = retrieve(connection, draft, method=method, before=filed, exclude=duplicate,
                               limit=5, encoder=encoder, reliable_only=reliable_only)
            durations[method].append((perf_counter() - start) * 1000)
            numbers = [item["issue_number"] for item in results]
            cases[method].append({
                "draft_issue": duplicate, "expected_issue": original,
                "rank": numbers.index(original) + 1 if original in numbers else None,
                "top_five": numbers,
            })
    for draft in negatives:
        for method in METHODS:
            start = perf_counter()
            results = retrieve(connection, draft, method=method, encoder=encoder, reliable_only=reliable_only)
            durations[method].append((perf_counter() - start) * 1000)
            no_match_cases[method].append({
                "draft": draft,
                "top_three": [item["issue_number"] for item in results],
            })

    stats = {}
    for method in METHODS:
        ranks = [case["rank"] for case in cases[method] if case["rank"] is not None]
        times = sorted(durations[method])
        stats[method] = {
            "hits_at_3": sum(rank <= 3 for rank in ranks),
            "hits_at_5": len(ranks),
            "positive_queries": len(pairs),
            "mean_reciprocal_rank_at_5": round(sum(1 / rank for rank in ranks) / len(pairs), 4),
            "no_match_queries": len(negatives),
            "no_match_queries_with_suggestions": sum(bool(case["top_three"]) for case in no_match_cases[method]),
            "p95_retrieval_ms": round(times[math.ceil(0.95 * len(times)) - 1], 2),
            "cases": cases[method],
            "no_match_cases": no_match_cases[method],
        }
    return stats
