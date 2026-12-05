import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from delta.progress import build_progress_report


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "progress.synthetic.json"


def load_fixture():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


class ProgressTests(unittest.TestCase):
    def setUp(self):
        self.data = load_fixture()
        self.student = self.data["students"][0]

    def snapshot(self):
        return build_progress_report(self.data)["students"][0]

    def test_catalog_metadata(self):
        report = build_progress_report(self.data)
        self.assertIs(report["synthetic"], True)
        self.assertEqual([row["price"]["amount_minor"] for row in report["courses"]], [0, 120000, 150000])
        self.assertEqual(report["courses"][2]["prerequisites"], ["intro", "memory"])
        self.assertEqual(report["courses"][1]["topic_weights"], {"basics": "0.2", "memory": "0.8"})
        self.data["courses"][2]["available"] = False
        self.assertIs(build_progress_report(self.data)["courses"][2]["available"], False)

    def test_repeated_success_and_explicit_verdict_buckets(self):
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["basics"], {
            "assigned_count": 2, "solved_count": 2, "completion_rate": 1.0,
            "successful": 3, "unsuccessful": 0, "unfinished": 0, "unknown": 0,
        })
        self.assertEqual(snapshot["by_topic"]["memory"], {
            "assigned_count": 2, "solved_count": 1, "completion_rate": 0.5,
            "successful": 1, "unsuccessful": 2, "unfinished": 1, "unknown": 1,
        })
        self.assertEqual(snapshot["knowledge_vector"], {
            "basics": 1.0, "memory": 0.5, "stack": None, "functions": None,
        })
        self.assertEqual(snapshot["gap_vector"], {
            "basics": 0.0, "memory": 0.5, "stack": None, "functions": None,
        })
        self.assertEqual(snapshot["activity"], {
            "active_days": 4, "last_submission_age_seconds": 172800.0,
        })

    def test_multiple_topics_and_observed_zero(self):
        student = build_progress_report(self.data)["students"][1]
        self.assertEqual(student["by_topic"]["stack"]["unsuccessful"], 1)
        self.assertEqual(student["by_topic"]["functions"]["unsuccessful"], 1)
        self.assertEqual(student["knowledge_vector"]["functions"], 0.5)
        self.assertEqual(student["knowledge_vector"]["stack"], 0.0)
        self.assertEqual(student["gap_vector"]["stack"], 1.0)

    def test_empty_and_unavailable_history(self):
        self.student["submissions"] = []
        self.student["assigned_task_ids"] = ["load"]
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["memory"]["completion_rate"], 0.0)
        self.assertIsNone(snapshot["by_topic"]["basics"]["completion_rate"])
        self.assertTrue(all(value is None for value in snapshot["knowledge_vector"].values()))
        self.assertEqual(snapshot["activity"], {"active_days": 0, "last_submission_age_seconds": None})
        self.student["history_completeness"] = "unavailable"
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["memory"]["assigned_count"], 1)
        for key in ("solved_count", "completion_rate", "successful", "unsuccessful", "unfinished", "unknown"):
            self.assertIsNone(snapshot["by_topic"]["memory"][key])
        self.assertTrue(all(value is None for value in snapshot["gap_vector"].values()))
        self.assertEqual(snapshot["activity"], {"active_days": None, "last_submission_age_seconds": None})

    def test_partial_history_keeps_observed_counts(self):
        self.student["history_completeness"] = "partial"
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["memory"]["completion_rate"], 0.5)
        self.assertIsNone(snapshot["knowledge_vector"]["memory"])
        self.assertIsNone(snapshot["gap_vector"]["memory"])
        self.assertEqual(snapshot["activity"]["active_days"], 4)

    def test_only_unknown_and_pending_verdicts(self):
        self.student["submissions"] = self.student["submissions"][5:7]
        self.student["submissions"][1]["verdict"] = None
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["memory"]["unknown"], 1)
        self.assertEqual(snapshot["by_topic"]["memory"]["unfinished"], 1)
        self.assertIsNone(snapshot["knowledge_vector"]["memory"])
        self.assertIsNone(snapshot["gap_vector"]["memory"])

    def test_activity_uses_utc_and_includes_unassigned_submissions(self):
        self.student["assigned_task_ids"] = []
        submissions = self.student["submissions"][:2]
        submissions[0]["submitted_at"] = "2026-01-08T11:30:00Z"
        submissions[1]["submitted_at"] = "2026-01-09T01:00:00+13:00"
        self.student["submissions"] = submissions
        snapshot = self.snapshot()
        self.assertEqual(snapshot["by_topic"]["basics"]["successful"], 0)
        self.assertEqual(snapshot["activity"], {"active_days": 1, "last_submission_age_seconds": 0.0})

    def test_unknown_budget_differs_from_zero(self):
        self.student["budget"]["amount_minor"] = 0
        first, second = build_progress_report(self.data)["students"]
        self.assertEqual(first["budget"], {"amount_minor": 0, "currency": "RUB"})
        self.assertIsNone(second["budget"])
        self.assertIsNone(second["interests"])
        self.assertEqual(second["available_course_ids"], ["intro", "memory"])

    def test_invalid_values_and_references(self):
        cases = [
            (("synthetic",), 1, "input.synthetic"),
            (("courses", 0, "price", "amount_minor"), 0.0, "amount_minor"),
            (("courses", 0, "available"), 1, "available"),
            (("courses", 0, "topic_weights"), {"basics": "0.9"}, "sum to 1"),
            (("courses", 0, "topic_weights"), {"basics": "NaN"}, "decimal string"),
            (("courses", 0, "prerequisites"), ["memory"], "cyclic prerequisites"),
            (("courses", 1, "prerequisites"), ["missing"], "unknown IDs"),
            (("tasks", 0, "topic_ids"), ["bad-topic"], "unknown IDs"),
            (("tasks", 0, "id"), "branch", "duplicate ID"),
            (("students", 0, "budget", "amount_minor"), True, "amount_minor"),
            (("students", 0, "budget", "amount_minor"), -1, "amount_minor"),
            (("students", 0, "budget", "currency"), "rub", "currency"),
            (("students", 0, "available_course_ids"), ["missing"], "unknown IDs"),
            (("students", 0, "assigned_task_ids"), ["load", "load"], "duplicate IDs"),
            (("students", 0, "as_of"), "2026-01-09T12:00:00", "timestamp"),
            (("students", 0, "as_of"), "2025-01-09T12:00:00Z", "window_start"),
            (("students", 0, "history_completeness"), "unavailable", "must be empty"),
            (("students", 0, "submissions", 0, "id"), "s2", "duplicate ID"),
            (("students", 0, "submissions", 0, "task_id"), "missing", "unknown task"),
            (("students", 0, "submissions", 0, "submitted_at"), "2026-01-09T12:00:00Z", "outside observation window"),
            (("students", 0, "submissions", 0, "verdict"), 123, "verdict"),
        ]
        for path, invalid, error in cases:
            with self.subTest(path=path, invalid=invalid):
                data = load_fixture()
                node = data
                for key in path[:-1]:
                    node = node[key]
                node[path[-1]] = invalid
                with self.assertRaisesRegex(ValueError, error):
                    build_progress_report(data)

    def test_budget_requires_explicit_value_or_null(self):
        del self.student["budget"]
        with self.assertRaisesRegex(ValueError, r"budget: required"):
            self.snapshot()


class ProgressCliTests(unittest.TestCase):
    def run_cli(self, path):
        return subprocess.run(
            [sys.executable, "-B", "-m", "delta.progress_cli", "--input", str(path)],
            cwd=ROOT, capture_output=True, encoding="utf-8",
        )

    def test_cli_matches_model_and_is_deterministic(self):
        result = self.run_cli(FIXTURE)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), build_progress_report(load_fixture()))
        self.assertEqual(result.stdout, self.run_cli(FIXTURE).stdout)

    def test_cli_rejects_duplicate_keys_without_partial_output(self):
        with TemporaryDirectory(dir=ROOT) as folder:
            path = Path(folder) / "invalid.json"
            path.write_text('{"synthetic": false, "synthetic": true}', encoding="utf-8")
            result = self.run_cli(path)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("duplicate JSON key", result.stderr)
