import unittest
from copy import deepcopy
from dataclasses import replace
from pathlib import Path

from delta.integration import (
    Candidate, IncompatibleContract, SyntheticContextProvider, decide, parse_goal, project_payload,
    rubles_to_kopecks,
)
from delta.progress_cli import read_document


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.data = read_document(FIXTURES / "recommendation.synthetic.json")
        self.fixtures = read_document(FIXTURES / "integration.synthetic.json")["goals"]
        self.path = self.fixtures["pr3"][1]
        self.provider = SyntheticContextProvider(self.data, {12: "synthetic-memory"})

    def test_exact_rubles_and_invalid_values(self):
        for value, kop in (("0", 0), ("0.01", 1), ("1.2", 120), ("99999999.99", 9999999999), ("1199.05", 119905)):
            self.assertEqual(rubles_to_kopecks(value), kop)
        for value in (0, 1.01, True, None, "1.001", "-0.01", "+1", "1e2", "1,20", " 1", "1.", "NaN", "100000000"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                rubles_to_kopecks(value)

    def test_legacy_modes_and_specific_course_emit_only_cohort_hint(self):
        inputs = [(raw, "legacy") for raw in self.fixtures["legacy"]] + [(self.fixtures["pr3"][0], "pr3")]
        for (raw, contract), cohort in zip(inputs, ("new", "educator", "institution", "active"), strict=True):
            with self.subTest(raw=raw):
                goal = parse_goal(raw, contract)
                self.assertIsNone(decide(goal, self.provider).outcome)
                self.assertEqual(project_payload(goal, decide(goal, self.provider), 168),
                                 {"cohort": cohort, "ttl_hours": 168})
        self.assertEqual(goal.course_id, "memory")

    def test_missing_aggregates_remain_absent_and_zero_is_preserved(self):
        raw = {**self.fixtures["legacy"][0], "features": {"assigned": 2, "completed": 0}}
        goal = parse_goal(raw, "legacy")
        self.assertEqual(goal.features, {"assigned": 2, "completed": 0})
        self.assertEqual(decide(goal, self.provider).outcome, "unable_to_assess")
        self.assertIsNone(project_payload(goal, decide(goal, self.provider)))
        zero = parse_goal({**raw, "features": {"assigned": 0, "completed": 0, "attempts": 0}}, "legacy")
        self.assertEqual(zero.features["assigned"], 0)
        self.assertEqual(decide(zero, self.provider).reason, "missing_or_inapplicable_aggregates")

    def test_wrong_version_and_invalid_goal_types(self):
        for raw, contract in ((self.path, "legacy"), ({**self.path, "course_id": "memory"}, "pr3"),
                              ({**self.path, "mode": "team_sales"}, "pr3")):
            with self.subTest(raw=raw), self.assertRaises(IncompatibleContract):
                parse_goal(raw, contract)
        for fields in ({"goal_id": True}, {"accepting_insight": 1}, {"planning_due_at": "2026-03-01T10:00:00"},
                       {"features": {"attempts": "0"}}, {"features": {"assigned": 3, "completed": 4}},
                       {"features": {"completed": 1, "attempts": 0}}, {"features": {"assigned": 0}}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                parse_goal({**self.path, **fields}, "pr3")

    def test_candidate_duplicates_invalid_ids_and_budget_inconsistency(self):
        example = self.path["course_candidates"][0]
        for candidates in ([example, example], [{**example, "course_id": "a/b"}],
                           [{**example, "course_id": "intro"}],
                           [{**example, "minimum_quote_rub": "1800.01"}], [{**example, "name": ""}]):
            with self.subTest(candidates=candidates), self.assertRaises(ValueError):
                parse_goal({**self.path, "course_candidates": candidates}, "pr3")

    def test_budget_absence_and_zero_have_different_outcomes(self):
        missing = dict(self.path)
        del missing["budget_rub"]
        goal = parse_goal(missing, "pr3")
        self.assertEqual(decide(goal, self.provider).reason, "missing_budget")
        self.assertIsNone(project_payload(goal, decide(goal, self.provider)))
        zero = parse_goal({**self.path, "budget_rub": "0", "course_candidates": []}, "pr3")
        self.assertEqual(zero.budget_minor, 0)
        decision = decide(zero, self.provider)
        self.assertEqual(decision.outcome, "refuse")
        self.assertEqual(project_payload(zero, decision), {"cohort": "active", "ranked_courses": [], "ttl_hours": 24})

    def test_provider_binding_and_server_quotes_override_local_budget(self):
        self.data["students"][0]["budget"] = {"amount_minor": 1, "currency": "USD"}
        provider = SyntheticContextProvider(self.data, {12: "synthetic-memory"})
        goal = parse_goal(self.path, "pr3")
        decision = decide(goal, provider)
        self.assertEqual(decision.outcome, "recommend")
        self.assertEqual(decision.ranking["id"], "synthetic-memory")
        self.assertEqual(decision.ranking["server_quotes"]["memory"]["amount_minor"], 119905)
        payload = project_payload(goal, decision)
        self.assertEqual(payload, {"cohort": "active", "ranked_courses": ["memory", "stack-functions"], "ttl_hours": 24})
        self.assertEqual(self.data["students"][0]["budget"]["currency"], "USD")

    def test_missing_context_or_fields_do_not_generate_refusal(self):
        missing = parse_goal({**self.path, "goal_id": 13}, "pr3")
        self.assertEqual(decide(missing, self.provider).reason, "missing_learning_context")
        self.assertIsNone(project_payload(missing, decide(missing, self.provider)))
        incomplete = dict(self.path)
        del incomplete["course_candidates"]
        goal = parse_goal(incomplete, "pr3")
        self.assertEqual(decide(goal, self.provider).reason, "incomplete_course_path")

    def test_incomplete_coverage_is_diagnostic_and_does_not_send_empty_rank(self):
        self.data["students"][0]["submissions"] = [
            row for row in self.data["students"][0]["submissions"] if row["task_id"] not in ("registers", "call")
        ]
        # A known gap on stack and missing evidence for functions need separate tasks.
        self.data["tasks"][3]["topic_ids"] = ["stack"]
        self.data["students"][0]["submissions"][-1]["verdict"] = "WA"
        provider = SyntheticContextProvider(self.data, {12: "synthetic-memory"})
        goal = parse_goal(self.path, "pr3")
        decision = decide(goal, provider)
        self.assertEqual(decision.outcome, "unable_to_assess")
        self.assertTrue(decision.ranking["preliminary_courses"])
        self.assertIsNone(project_payload(goal, decision))

    def test_zero_learning_need_is_an_explicit_refusal(self):
        for row in self.data["students"][0]["submissions"]:
            row["verdict"] = "OK"
        goal = parse_goal(self.path, "pr3")
        provider = SyntheticContextProvider(self.data, {12: "synthetic-memory"})
        decision = decide(goal, provider)
        self.assertEqual((decision.outcome, decision.reason), ("refuse", "no_learning_need"))
        self.assertEqual(project_payload(goal, decision)["ranked_courses"], [])

    def test_unmapped_catalog_or_empty_projection_is_not_refusal(self):
        goal = parse_goal(self.path, "pr3")
        original = decide(goal, self.provider)
        unmapped = replace(goal, candidates=(Candidate("unknown", "Unmapped", 100),))
        self.assertEqual(decide(unmapped, self.provider).reason, "unmapped_candidates")
        self.assertIsNone(project_payload(unmapped, original))
        self.assertIsNone(project_payload(replace(goal, candidates=()), original))

    def test_synthetic_provider_rejects_unlabelled_data_and_owns_copies(self):
        snapshot = self.provider.for_goal(12)
        self.assertIsNotNone(snapshot)
        snapshot["students"][0]["interests"] = []
        self.assertEqual(self.provider.for_goal(12)["students"][0]["interests"], ["memory"])
        real = deepcopy(self.data)
        real["synthetic"] = False
        with self.assertRaises(ValueError):
            SyntheticContextProvider(real, {12: "synthetic-memory"})
