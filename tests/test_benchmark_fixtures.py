import json
import unittest
from datetime import datetime
from pathlib import Path

from app.ingest.pilot import read_pairs
from evaluation.benchmark import _input_digest

EVALUATION = Path(__file__).resolve().parents[1] / "evaluation"


def issue_dates(snapshot):
    records = json.loads(snapshot.read_text(encoding="utf-8"))["issues"]
    return {row["issue_number"]: datetime.fromisoformat(row["created_at"]) for row in records}


class BenchmarkFixturesTest(unittest.TestCase):
    def test_heldout_pairs_are_unique_and_later_than_the_pilot(self):
        pilot = read_pairs(EVALUATION / "pilot_pairs.csv")
        heldout = read_pairs(EVALUATION / "heldout_pairs.csv")
        pilot_issues = issue_dates(EVALUATION / "pilot_snapshot.json")
        heldout_issues = issue_dates(EVALUATION / "heldout_snapshot.json")
        pilot_numbers = {number for pair in pilot for number in pair}
        heldout_numbers = {number for pair in heldout for number in pair}
        pilot_end = max(pilot_issues[draft] for draft, _ in pilot)

        self.assertEqual(len(heldout), 60)
        self.assertEqual(len(heldout_numbers), 2 * len(heldout))
        self.assertTrue(pilot_numbers.isdisjoint(heldout_numbers))
        for draft, original in heldout:
            self.assertGreater(heldout_issues[draft], pilot_end)
            self.assertLess(heldout_issues[original], heldout_issues[draft])

    def test_no_match_drafts_are_distinct(self):
        rows = (EVALUATION / "heldout_no_matches.txt").read_text(encoding="utf-8").splitlines()
        self.assertEqual(len({row.strip().casefold() for row in rows if row.strip()}), 20)

    def test_saved_report_matches_frozen_inputs(self):
        for report_name in ("heldout_benchmark.json", "heldout_reliable_benchmark.json"):
            report = json.loads((EVALUATION / report_name).read_text(encoding="utf-8"))
            for key, name in (("corpus", "heldout_snapshot.json"), ("pairs", "heldout_pairs.csv"),
                              ("no_matches", "heldout_no_matches.txt")):
                self.assertEqual(report[f"{key}_sha256"], _input_digest(EVALUATION / name))
