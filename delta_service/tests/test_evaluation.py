import csv
import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from delta.evaluation import ALPHAS, build_evaluation_report
from delta.evaluation_metrics import summarize
from delta.progress_cli import read_document


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "evaluation.synthetic.json"


class MetricTests(unittest.TestCase):
    def test_denominators_for_ranking_decisions_latency_and_cost(self):
        labels = {
            "a": {"acceptable_course_ids": ["right"], "allow_refusal": False, "preferred_course_id": "right"},
            "b": {"acceptable_course_ids": ["right"], "allow_refusal": True, "preferred_course_id": None},
            "c": {"acceptable_course_ids": [], "allow_refusal": True, "preferred_course_id": None},
            "d": {"acceptable_course_ids": [], "allow_refusal": True, "preferred_course_id": None},
        }
        cases = [
            ("a", "recommend", ["wrong", "right"], False, 2, {"amount": "0.001", "currency": "USD"}),
            ("b", "refuse", [], True, 8, {"amount": "0.003", "currency": "USD"}),
            ("c", "recommend", ["wrong"], False, None, None),
            ("d", "unable_to_assess", [], False, None, None),
        ]
        rows = [
            {"case_id": key, "final": {"status": status, "course_ids": courses}, "correct": correct,
             "raw_label_correct": correct, "raw_violations": [], "final_violations": [],
             "latency_ms": latency, "cost": cost}
            for key, status, courses, correct, latency, cost in cases
        ]
        report = summarize(rows, labels, 2)
        expected = {
            "top1_accuracy": (0.25, 4), "hit_rate_at_k": (0.5, 2), "mrr": (0.25, 2),
            "recommendation_precision": (0.5, 2), "recommendation_recall": (0.5, 2),
            "correct_refusal_rate": (1 / 3, 3), "incorrect_recommendation_rate": (1, 2),
            "unresolved_decision_rate": (0.25, 4),
            "mean_latency_ms": (5, 2), "p50_latency_ms": (2, 2), "p95_latency_ms": (8, 2),
            "mean_cost": ("0.002", 2),
        }
        for key, result in expected.items():
            with self.subTest(metric=key):
                self.assertEqual((report[key]["value"], report[key]["n"]), result)
        self.assertEqual(summarize(rows, labels, 1)["hit_rate_at_k"]["value"], 0)
        rows[1]["cost"]["currency"] = "RUB"
        self.assertEqual(summarize(rows, labels, 2)["mean_cost"]["reason"], "mixed_cost_currencies")

    def test_missing_observations_report_null_with_reasons(self):
        metrics = summarize([], {}, 3)
        for key, reason in {
            "hit_rate_at_k": "no_relevant_courses", "recommendation_precision": "no_recommendations",
            "correct_refusal_rate": "no_refusal_allowed", "top1_accuracy": "no_evaluated_scenarios",
            "p95_latency_ms": "no_latency_measurements", "mean_cost": "no_cost_measurements",
        }.items():
            self.assertIsNone(metrics[key]["value"])
            self.assertEqual(metrics[key]["reason"], reason)


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.data = read_document(FIXTURE)

    def test_full_dataset_and_sensitivity_use_same_labels(self):
        report = build_evaluation_report(self.data)
        self.assertGreaterEqual(report["case_count"], 30)
        self.assertEqual(tuple(report["sensitivity"]["runs"]), ALPHAS)
        self.assertEqual(report["sensitivity"]["reference_alpha"], "0.75")
        for key in ("A", "B"):
            self.assertEqual([row["case_id"] for row in report["approaches"][key]["cases"]], list(report["labels"]))
        for row in report["approaches"]["A"]["cases"]:
            self.assertLessEqual(len(row["raw"]["course_ids"]), 1)
        for run in report["sensitivity"]["runs"].values():
            self.assertEqual(run["metrics"]["top1_accuracy"]["n"], report["case_count"])
        self.assertEqual(sum(map(len, report["comparison"].values())), report["case_count"])
        self.assertEqual(report["approaches"]["C"]["status"], "not_run")
        self.assertEqual(report["approaches"]["C"]["cases"], [])
        self.assertTrue(all(
            metric["value"] is None and metric["reason"] == "no_imported_run"
            for metric in report["approaches"]["C"]["metrics"].values()
        ))

    def test_no_history_is_unresolved_but_no_learning_need_is_a_refusal(self):
        delta = build_evaluation_report(self.data)["approaches"]["B"]["cases"]
        rows = {row["case_id"]: row for row in delta}
        unavailable = rows["history-unavailable"]
        self.assertEqual(unavailable["final"]["status"], "unable_to_assess")
        self.assertFalse(unavailable["correct"])
        self.assertEqual(unavailable["error"], "unresolved_decision")
        no_need = rows["no-learning-need"]
        self.assertEqual(no_need["final"]["status"], "refuse")
        self.assertTrue(no_need["correct"])

    def _import_input(self):
        reference = build_evaluation_report(self.data)
        return {
            "dataset_sha256": reference["dataset_sha256"], "model": "import-contract-test",
            "run_id": "import-test", "prompt_version": "test",
            "cases": [{"id": key, "status": "refuse", "course_ids": []} for key in reference["labels"]],
        }

    def test_import_keeps_bad_raw_choices_and_rechecks_constraints(self):
        imported = self._import_input()
        cases = {row["id"]: row for row in imported["cases"]}
        cases["budget-exact-memory"].update(
            status="recommend", course_ids=["stack-calls", "unknown", "memory-lab"],
            latency_ms=12.5, cost={"amount": "0.0004", "currency": "USD"},
        )
        cases["acquired-memory"].update(status="recommend", course_ids=["memory-lab"])
        cases["prerequisite-unknown"].update(status="recommend", course_ids=["memory-lab"])
        result = build_evaluation_report(self.data, deepseek=imported)["approaches"]["C"]
        scored = {row["case_id"]: row for row in result["cases"]}
        row = scored["budget-exact-memory"]
        self.assertEqual(row["raw"]["course_ids"], ["stack-calls", "unknown", "memory-lab"])
        self.assertEqual(row["final"]["course_ids"], ["memory-lab"])
        self.assertFalse(row["raw_label_correct"])
        self.assertTrue(row["correct"])
        self.assertEqual(row["raw_violations"][0]["reasons"], ["insufficient_budget"])
        self.assertEqual(row["raw_violations"][1]["reasons"], ["unknown_course_id"])
        self.assertEqual(scored["acquired-memory"]["final"]["status"], "unable_to_assess")
        metrics = result["metrics"]
        for category in ("financial", "access", "prerequisite", "unknown_course"):
            self.assertEqual(metrics[f"raw_{category}_violation_rate"]["numerator"], 1)
            self.assertEqual(metrics[f"final_{category}_violation_rate"]["numerator"], 0)
        self.assertEqual(metrics["mean_cost"]["value"], "0.0004")
        self.assertEqual(metrics["mean_latency_ms"]["n"], 1)

    def test_import_rejects_mismatched_hash_incomplete_coverage_and_invalid_values(self):
        imported = self._import_input()
        imported["dataset_sha256"] = "wrong"
        with self.assertRaisesRegex(ValueError, "dataset_sha256"):
            build_evaluation_report(self.data, deepseek=imported)
        imported = self._import_input()
        row = imported["cases"].pop()
        with self.assertRaisesRegex(ValueError, "scenario IDs"):
            build_evaluation_report(self.data, deepseek=imported)
        imported["cases"].append(row)
        row["latency_ms"] = float("nan")
        with self.assertRaisesRegex(ValueError, "latency_ms"):
            build_evaluation_report(self.data, deepseek=imported)

    def test_labels_are_validated_without_replacing_them(self):
        self.data["cases"][0]["labels"]["preferred_course_id"] = "stack-calls"
        with self.assertRaisesRegex(ValueError, "preferred course"):
            build_evaluation_report(self.data)
        self.data["cases"][0]["labels"]["acceptable_course_ids"].append("intro-review")
        self.data["cases"][0]["labels"]["preferred_course_id"] = "memory-lab"
        with self.assertRaisesRegex(ValueError, "shared constraints"):
            build_evaluation_report(self.data)

    def test_cli_writes_both_exports(self):
        with TemporaryDirectory(dir=ROOT) as folder:
            report_path = Path(folder) / "report.json"
            csv_path = Path(folder) / "metrics.csv"
            result = subprocess.run(
                [sys.executable, "-B", "-m", "delta.evaluation_cli", "--input", str(FIXTURE),
                 "--json", str(report_path), "--csv", str(csv_path), "--hit-k", "2"],
                cwd=ROOT, capture_output=True, encoding="utf-8",
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(report_path.read_text(encoding="utf-8"))
            with csv_path.open(encoding="utf-8", newline="") as stream:
                metrics = list(csv.DictReader(stream))
        self.assertEqual(report["hit_k"], 2)
        self.assertTrue(any(row["approach"] == "C" and row["reason"] == "no_imported_run" for row in metrics))
        self.assertTrue(any(row["experiment"] == "sensitivity" and row["alpha"] == "1" for row in metrics))
