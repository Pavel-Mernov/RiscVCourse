import unittest

from delta.baseline import build_hint
from delta.features import validate_goal


class BaselineTests(unittest.TestCase):
    def test_only_cohort_in_hint(self):
        cases = (
            ("sales", {"assigned": 10, "completed": 0, "attempts": 0}, "new"),
            ("sales", {"assigned": 20, "completed": 12, "attempts": 35}, "active"),
            ("sales", {"assigned": 5, "completed": 0, "attempts": 50}, "active"),
            ("sales", {"assigned": 6, "completed": 6, "attempts": 9}, "active"),
            ("teacher_sales", {}, "educator"),
            ("team_sales", {"requested_seats": 25}, "institution"),
        )
        for mode, features, expected in cases:
            with self.subTest(mode=mode, features=features):
                goal = validate_goal({
                    "goal_id": 1,
                    "mode": mode,
                    "features": features,
                    "accepting_insight": True,
                    "planning_due_at": None,
                })
                self.assertEqual(build_hint(goal), {"cohort": expected})
