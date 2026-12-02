"""Validate the Bravo goal snapshot and derive local analytics."""

from datetime import datetime

STUDENT_COUNTS = {
    "assigned": (1, 10_000),
    "completed": (0, 10_000),
    "attempts": (0, 100_000),
}


def _integer(values, name, minimum, maximum=None):
    value = values.get(name)
    if type(value) is not int:
        raise ValueError(f"{name} must be an integer")
    if value < minimum or (maximum is not None and value > maximum):
        bounds = f">= {minimum}" if maximum is None else f"in [{minimum}, {maximum}]"
        raise ValueError(f"{name} must be {bounds}")
    return value


def _check_planning_due_at(goal):
    if "planning_due_at" not in goal:
        raise ValueError("planning_due_at is required")
    value = goal["planning_due_at"]
    if value is None:
        return
    if isinstance(value, str):
        try:
            due_at = datetime.fromisoformat(value)
        except ValueError:
            pass
        else:
            if due_at.tzinfo is not None:
                return
    raise ValueError("planning_due_at must be null or an ISO 8601 timestamp with timezone")


def validate_goal(goal):
    """Return a fresh goal snapshot with only the aggregates used for its mode."""
    if not isinstance(goal, dict):
        raise ValueError("goal must be an object")
    goal_id = _integer(goal, "goal_id", 1)
    mode = goal.get("mode")
    if mode not in ("sales", "teacher_sales", "team_sales"):
        raise ValueError("mode must be sales, teacher_sales, or team_sales")
    accepting = goal.get("accepting_insight")
    if type(accepting) is not bool:
        raise ValueError("accepting_insight must be a boolean")
    _check_planning_due_at(goal)
    features = goal.get("features")
    if not isinstance(features, dict):
        raise ValueError("features must be an object")

    if mode == "sales":
        aggregates = {
            name: _integer(features, name, minimum, maximum)
            for name, (minimum, maximum) in STUDENT_COUNTS.items()
        }
        if aggregates["completed"] > aggregates["assigned"]:
            raise ValueError("completed cannot exceed assigned")
        if aggregates["attempts"] < aggregates["completed"]:
            raise ValueError("attempts cannot be less than completed")
    else:
        aggregates = {}
        if "requested_seats" in features:
            aggregates["requested_seats"] = _integer(features, "requested_seats", 1, 500)

    return {
        "goal_id": goal_id,
        "mode": mode,
        "accepting_insight": accepting,
        "planning_due_at": goal["planning_due_at"],
        "features": aggregates,
    }


def derive_features(goal):
    """Compute local features from a goal returned by validate_goal."""
    aggregates = goal["features"]
    if goal["mode"] != "sales":
        return dict(aggregates)

    assigned = aggregates["assigned"]
    completed = aggregates["completed"]
    return {
        "completion_rate": completed / assigned,
        "attempts_per_assigned_task": aggregates["attempts"] / assigned,
        "unsolved_count": assigned - completed,
    }
