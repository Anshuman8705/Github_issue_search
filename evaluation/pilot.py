"""Measure whether the keyword search finds the earlier report."""

from app.ingest.pilot import read_pairs
from app.search.keyword import search


def evaluate(connection, pairs_path):
    cases = []
    with connection.transaction():
        connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        for duplicate, original in read_pairs(pairs_path):
            title, filed = get_pilot_draft(connection, duplicate, original)
            results = search(connection, title, before=filed, exclude=duplicate, limit=5)
            numbers = [result["issue_number"] for result in results]
            rank = numbers.index(original) + 1 if original in numbers else None
            cases.append({
                "draft_issue": duplicate,
                "expected_issue": original,
                "rank": rank,
                "top_five": numbers,
            })
    return {
        "method": "keyword",
        "cases": cases,
        "hits_at_3": sum(case["rank"] is not None and case["rank"] <= 3 for case in cases),
        "hits_at_5": sum(case["rank"] is not None for case in cases),
        "mean_reciprocal_rank_at_5": round(
            sum(1 / case["rank"] for case in cases if case["rank"] is not None) / len(cases), 4
        ),
    }


def get_pilot_draft(connection, duplicate, original):
    rows = connection.execute(
        "SELECT issue_number, title, created_at FROM issues WHERE issue_number IN (%s, %s)",
        (duplicate, original),
    )
    records = {number: (title, filed) for number, title, filed in rows}
    if duplicate not in records or original not in records:
        raise ValueError(f"Snapshot is missing part of pair #{duplicate} → #{original}.")
    if records[original][1] >= records[duplicate][1]:
        raise ValueError(f"Original issue #{original} must predate #{duplicate}.")
    return records[duplicate]
