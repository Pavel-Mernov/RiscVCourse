"""Deterministic cohort rules matching Bravo's example client."""

COHORT_BY_MODE = {"teacher_sales": "educator", "team_sales": "institution"}


def build_hint(goal):
    """Build the Bravo PUT payload from a validated goal snapshot."""
    mode = goal["mode"]
    if mode == "sales":
        return {"cohort": "active" if goal["features"]["attempts"] > 0 else "new"}
    return {"cohort": COHORT_BY_MODE[mode]}
