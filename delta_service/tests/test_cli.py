import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from delta.cli import build_report


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "goals.synthetic.json"


class CliTests(unittest.TestCase):
    def run_cli(self, path):
        return subprocess.run(
            [sys.executable, "-m", "delta.cli", "--input", str(path)],
            cwd=ROOT, capture_output=True, text=True, check=False,
        )

    def test_fixture_report_is_stable(self):
        first = self.run_cli(FIXTURE)
        second = self.run_cli(FIXTURE)
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(first.stderr, "")
        self.assertEqual(first.stdout, second.stdout)
        report = json.loads(first.stdout)
        self.assertIs(report["dry_run"], True)
        self.assertIs(report["synthetic"], True)
        self.assertEqual([row["goal_id"] for row in report["items"]], list(range(1001, 1011)))
        self.assertEqual(report["items"][1], {
            "goal_id": 1002,
            "mode": "sales",
            "accepting_insight": True,
            "planning_due_at": "2026-12-02T18:00:00Z",
            "aggregates": {"assigned": 20, "completed": 12, "attempts": 35},
            "derived_features": {
                "completion_rate": 0.6,
                "attempts_per_assigned_task": 1.75,
                "unsolved_count": 8,
            },
            "hint": {"cohort": "active"},
        })

    def test_empty_queue_is_valid(self):
        self.assertEqual(build_report({"items": []})["items"], [])

    def test_bad_format_and_missing_file(self):
        cases = (
            (None, "No such file"),
            (b"\xff", "decode"),
            (b"{ broken json }", "Expecting property name"),
            (b"[]", "items array"),
            (b"{}", "items array"),
            (b'{"items": {}}', "items array"),
            (b'{"items": [null]}', "items[0]: goal must be an object"),
        )
        with tempfile.TemporaryDirectory() as directory:
            for index, (content, message) in enumerate(cases):
                with self.subTest(content=content):
                    path = Path(directory) / f"{index}.json"
                    if content is not None:
                        path.write_bytes(content)
                    result = self.run_cli(path)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertIn(message, result.stderr)

    def test_bad_goal_reports_index_without_partial_output(self):
        fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        fixture["items"][1]["features"]["assigned"] = 0
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "invalid.json"
            path.write_text(json.dumps(fixture), encoding="utf-8")
            result = self.run_cli(path)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("items[1]: assigned", result.stderr)
