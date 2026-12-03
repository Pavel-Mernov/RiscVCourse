import json
import subprocess
import sys
import unittest
from pathlib import Path

from delta.progress import build_progress_report
from delta.recommendation import build_bravo_payload, build_recommendation_report


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "recommendation.synthetic.json"
PAID_IDS = ["memory", "stack-functions"]


def ranked_ids(result):
    return [row["course_id"] for row in result["ranked_courses"]]


class RecommendationTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.student = self.data["students"][0]

    def result(self, **kwargs):
        return build_recommendation_report(self.data, **kwargs)["students"][0]

    def exclusions(self, result):
        return {row["course_id"]: row["reasons"] for row in result["excluded_courses"]}

    def test_equal_budgets_give_different_rankings_and_exact_explanations(self):
        first, second = build_recommendation_report(self.data)["students"]
        self.assertEqual(first["budget"], second["budget"])
        self.assertEqual(ranked_ids(first), PAID_IDS)
        self.assertEqual(ranked_ids(second), PAID_IDS[::-1])
        memory, stack = first["ranked_courses"]
        self.assertEqual((memory["coverage"], memory["need_score"], memory["interest_score"], memory["score"]),
                         (1.0, 0.8, 0.8, 0.8))
        self.assertEqual(memory["topic_contributions"][1], {
            "topic_id": "memory", "weight": 0.8, "gap": 1.0, "weighted_gap": 0.8, "interested": True,
        })
        self.assertEqual(stack["score"], 0.1875)
        self.assertEqual([row["score"] for row in second["ranked_courses"]], [0.875, 0.3])

    def test_configurable_weights_and_unknown_interests(self):
        self.assertEqual(self.result(need_weight="0.5")["ranked_courses"][1]["score"], 0.125)
        self.student["interests"] = None
        stack = self.result(need_weight=0)["ranked_courses"][1]
        self.assertEqual(stack["score"], 0.25)
        self.assertIsNone(stack["interest_score"])
        for invalid in ("NaN", "Infinity", "-0.1", "1.1", True):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, "need_weight"):
                self.result(need_weight=invalid)

    def test_success_rate_and_separate_activity_window(self):
        result = self.result()
        self.assertEqual(result["success_rate_by_topic"], {
            "basics": 1.0, "memory": 0.0, "stack": 1.0, "functions": 0.5,
        })
        self.assertEqual(result["by_topic"]["basics"]["solved_count"], 1)
        self.assertEqual(result["activity"], {"active_days": 2, "last_submission_age_seconds": 169200.0})
        self.student["window_start"] = "2026-01-08T00:00:00Z"
        no_recent_activity = self.result()
        self.assertEqual(ranked_ids(no_recent_activity), PAID_IDS)
        self.assertEqual(no_recent_activity["activity"], {"active_days": 0, "last_submission_age_seconds": None})

    def test_insufficient_zero_and_unknown_budget(self):
        self.student["budget"]["amount_minor"] = 120000
        at_limit = self.result()
        self.assertEqual(ranked_ids(at_limit), ["memory"])
        self.assertEqual(self.exclusions(at_limit)["stack-functions"], ["insufficient_budget"])
        self.student["budget"]["amount_minor"] = 0
        self.assertEqual(self.result()["no_recommendation_reason"], "no_eligible_courses")
        self.student["budget"] = None
        unknown = self.result()
        self.assertEqual(ranked_ids(unknown), [])
        self.assertEqual(unknown["no_recommendation_reason"], "only_preliminary_recommendations")
        self.assertEqual([row["course_id"] for row in unknown["preliminary_courses"]], PAID_IDS)
        self.assertTrue(all(row["reasons"] == ["unknown_budget"] for row in unknown["preliminary_courses"]))

    def test_useful_free_course_with_unknown_or_zero_budget(self):
        self.student["available_course_ids"] = []
        self.student["completed_course_ids"] = []
        self.student["submissions"][0]["verdict"] = "WA"
        for budget in (None, {"amount_minor": 0, "currency": "USD"}):
            with self.subTest(budget=budget):
                self.student["budget"] = budget
                self.assertEqual(ranked_ids(self.result()), ["intro"])

    def test_mismatched_currencies(self):
        self.student["budget"]["currency"] = "USD"
        result = self.result()
        self.assertEqual(ranked_ids(result), [])
        self.assertEqual(self.exclusions(result)["memory"], ["currency_mismatch"])

    def test_access_does_not_confirm_prerequisite(self):
        self.student["completed_course_ids"] = []
        self.assertEqual(self.exclusions(self.result())["memory"], ["prerequisites_not_completed"])
        del self.student["completed_course_ids"]
        result = self.result()
        self.assertEqual(self.exclusions(result)["memory"], ["prerequisites_unknown"])
        self.assertEqual(ranked_ids(result), [])

    def test_unavailable_acquired_and_completed_courses(self):
        self.student["available_course_ids"].append("memory")
        self.data["courses"][2]["available"] = False
        excluded = self.exclusions(self.result())
        self.assertEqual(excluded["memory"], ["already_has_access"])
        self.assertEqual(excluded["stack-functions"], ["course_unavailable"])
        self.student["available_course_ids"].remove("memory")
        self.student["completed_course_ids"].append("memory")
        self.assertEqual(self.exclusions(self.result())["memory"], ["already_completed"])

    def test_no_history_has_unknown_need_and_success_rates(self):
        self.student["history_completeness"] = "unavailable"
        self.student["submissions"] = []
        result = self.result()
        self.assertEqual(result["no_recommendation_reason"], "insufficient_learning_data")
        self.assertEqual(result["ranked_courses"], [])
        self.assertEqual(result["preliminary_courses"], [])
        memory = next(row for row in result["excluded_courses"] if row["course_id"] == "memory")
        self.assertEqual(memory["coverage"], 0)
        self.assertIsNone(memory["score"])
        self.assertEqual(memory["interest_score"], 0.8)
        self.assertTrue(all(value is None for value in result["success_rate_by_topic"].values()))

    def test_partial_coverage_renormalizes_known_weights(self):
        self.student["submissions"].pop(0)
        result = self.result()
        self.assertEqual(ranked_ids(result), ["stack-functions"])
        row, = result["preliminary_courses"]
        self.assertEqual((row["course_id"], row["coverage"], row["need_score"], row["score"]),
                         ("memory", 0.8, 1.0, 0.95))
        self.assertIsNone(row["topic_contributions"][0]["weighted_gap"])
        self.assertEqual(row["reasons"], ["incomplete_coverage"])

    def test_partial_coverage_with_zero_observed_need_is_inconclusive(self):
        self.student["submissions"].pop(0)
        for row in self.student["submissions"]:
            row["verdict"] = "OK"
        self.assertEqual(self.result()["no_recommendation_reason"], "insufficient_learning_data")

    def test_interest_alone_does_not_justify_recommendation(self):
        for submission in self.student["submissions"]:
            submission["verdict"] = "OK"
        result = self.result()
        self.assertEqual(result["no_recommendation_reason"], "no_learning_need")
        self.assertEqual(result["ranked_courses"], [])
        self.assertEqual(result["preliminary_courses"], [])

    def test_ties_use_ids_and_ignore_catalog_order(self):
        self.data["courses"][2]["topic_weights"] = {"memory": "0.8", "basics": "0.2"}
        first = self.result()
        self.data["courses"].reverse()
        self.assertEqual(self.result(), first)
        self.assertEqual(ranked_ids(first), PAID_IDS)
        self.assertEqual([row["score"] for row in first["ranked_courses"]], [0.8, 0.8])

    def test_server_quote_changes_eligibility_without_changing_score(self):
        initial = self.result()["ranked_courses"][0]["score"]
        self.student["budget"]["amount_minor"] = 100000
        self.student["server_quotes"] = {"memory": {"amount_minor": 90000, "currency": "RUB"}}
        result = self.result()
        self.assertEqual(ranked_ids(result), ["memory"])
        self.assertEqual(result["ranked_courses"][0]["score"], initial)
        self.assertEqual(self.exclusions(result)["stack-functions"], ["not_in_server_candidates"])
        self.student["server_quotes"] = {}
        self.assertEqual(ranked_ids(self.result()), [])

    def test_payload_projects_only_final_eligible_ids_and_caps_at_ten(self):
        result = self.result()
        self.assertEqual(build_bravo_payload(result, cohort="active", eligible_course_ids=["stack-functions"]),
                         {"cohort": "active", "ranked_courses": ["stack-functions"]})
        self.student["submissions"].pop(0)
        self.assertEqual(build_bravo_payload(self.result(), cohort="active", eligible_course_ids=PAID_IDS),
                         {"cohort": "active", "ranked_courses": ["stack-functions"]})
        courses = [f"course-{i}" for i in range(12)]
        result["ranked_courses"] = [{"course_id": key} for key in [courses[0], *courses]]
        payload = build_bravo_payload(result, cohort="active", eligible_course_ids=courses)
        self.assertEqual(payload["ranked_courses"], courses[:10])
        result["budget"] = None
        with self.assertRaisesRegex(ValueError, "known RUB budget"):
            build_bravo_payload(result, cohort="active", eligible_course_ids=courses)

    def test_legacy_fixture_still_works_and_new_fields_are_validated(self):
        old_data = json.loads((ROOT / "fixtures" / "progress.synthetic.json").read_text(encoding="utf-8"))
        old, = build_progress_report({**old_data, "students": old_data["students"][:1]})["students"]
        self.assertEqual(old["progress_start"], old["window_start"])
        self.assertIsNone(old["completed_course_ids"])
        self.assertEqual(old["success_rate_by_topic"]["memory"], 1 / 3)
        self.assertIsNone(old["success_rate_by_topic"]["functions"])
        self.student["completed_course_ids"] = ["missing"]
        with self.assertRaisesRegex(ValueError, "completed_course_ids"):
            self.result()
        self.student["completed_course_ids"] = []
        self.student["progress_start"] = "2026-01-08T00:00:00Z"
        with self.assertRaisesRegex(ValueError, "progress_start"):
            self.result()

    def test_cli_matches_model(self):
        completed = subprocess.run(
            [sys.executable, "-B", "-m", "delta.recommendation_cli", "--input", str(FIXTURE),
             "--need-weight", "0.5"],
            cwd=ROOT, capture_output=True, encoding="utf-8",
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(json.loads(completed.stdout), build_recommendation_report(self.data, need_weight="0.5"))
