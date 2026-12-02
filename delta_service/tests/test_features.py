import unittest

from delta.features import derive_features, validate_goal


def student_goal(**counts):
    return {
        "goal_id": 1,
        "mode": "sales",
        "accepting_insight": True,
        "planning_due_at": None,
        "features": counts,
    }


class FeatureTests(unittest.TestCase):
    def test_partial_progress(self):
        goal = student_goal(assigned=20, completed=12, attempts=35)
        self.assertEqual(derive_features(validate_goal(goal)), {
            "completion_rate": 0.6,
            "attempts_per_assigned_task": 1.75,
            "unsolved_count": 8,
        })

    def test_no_attempts(self):
        goal = student_goal(assigned=10, completed=0, attempts=0)
        self.assertEqual(derive_features(validate_goal(goal)), {
            "completion_rate": 0.0,
            "attempts_per_assigned_task": 0.0,
            "unsolved_count": 10,
        })

    def test_completed_at_upper_limits(self):
        goal = student_goal(assigned=10_000, completed=10_000, attempts=100_000)
        self.assertEqual(derive_features(validate_goal(goal)), {
            "completion_rate": 1.0,
            "attempts_per_assigned_task": 10.0,
            "unsolved_count": 0,
        })

    def test_minimum_assignment(self):
        goal = student_goal(assigned=1, completed=0, attempts=0)
        self.assertEqual(derive_features(validate_goal(goal))["unsolved_count"], 1)

    def test_seats_are_optional_and_student_counts_are_unused(self):
        for mode, seats in (("teacher_sales", {}), ("team_sales", {"requested_seats": 500})):
            with self.subTest(mode=mode):
                goal = student_goal(assigned=20, completed=12, attempts=35, **seats)
                goal["mode"] = mode
                self.assertEqual(derive_features(validate_goal(goal)), seats)
                self.assertEqual(goal["features"]["assigned"], 20)

    def test_seat_bounds_and_types(self):
        for seats in (0, 501, -1, True, None, "25", 25.0):
            with self.subTest(seats=seats):
                goal = student_goal(requested_seats=seats)
                goal["mode"] = "team_sales"
                with self.assertRaisesRegex(ValueError, "requested_seats"):
                    validate_goal(goal)

    def test_bad_student_counts(self):
        cases = (
            ({"assigned": None}, "assigned"),
            ({"assigned": 0}, "assigned"),
            ({"assigned": -1}, "assigned"),
            ({"assigned": 10_001}, "assigned"),
            ({"completed": -1}, "completed"),
            ({"attempts": -1}, "attempts"),
            ({"completed": 10_001}, "completed"),
            ({"attempts": 100_001}, "attempts"),
            ({"completed": 21}, "completed cannot exceed assigned"),
            ({"attempts": 11}, "attempts cannot be less than completed"),
            ({"assigned": True}, "assigned"),
            ({"attempts": False}, "attempts"),
            ({"completed": 12.0}, "completed"),
            ({"assigned": "20"}, "assigned"),
        )
        for updates, field in cases:
            with self.subTest(updates=updates):
                counts = {"assigned": 20, "completed": 12, "attempts": 35}
                counts.update(updates)
                with self.assertRaisesRegex(ValueError, field):
                    validate_goal(student_goal(**counts))

    def test_missing_count(self):
        with self.assertRaisesRegex(ValueError, "attempts"):
            validate_goal(student_goal(assigned=1, completed=0))

    def test_invalid_goal_fields(self):
        cases = (
            ({"goal_id": True}, "goal_id"),
            ({"goal_id": 0}, "goal_id"),
            ({"mode": "unknown"}, "mode"),
            ({"features": []}, "features"),
            ({"accepting_insight": 1}, "accepting_insight"),
            ({"planning_due_at": "2026-12-02T18:00:00"}, "planning_due_at"),
            ({"planning_due_at": "impossible"}, "planning_due_at"),
        )
        for updates, field in cases:
            with self.subTest(updates=updates):
                goal = student_goal(assigned=1, completed=0, attempts=0)
                goal.update(updates)
                with self.assertRaisesRegex(ValueError, field):
                    validate_goal(goal)

    def test_missing_planning_timestamp(self):
        goal = student_goal(assigned=1, completed=0, attempts=0)
        del goal["planning_due_at"]
        with self.assertRaisesRegex(ValueError, "planning_due_at"):
            validate_goal(goal)
