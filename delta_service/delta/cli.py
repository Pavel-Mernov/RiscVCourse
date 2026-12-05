"""Generate a local dry-run report for a synthetic Bravo goal queue."""

import argparse
import json
from pathlib import Path

from .baseline import build_hint
from .features import derive_features, validate_goal


def build_report(document):
    """Validate the entire batch before returning the report."""
    if not isinstance(document, dict) or not isinstance(document.get("items"), list):
        raise ValueError("expected a JSON object with an items array")

    rows = []
    for index, value in enumerate(document["items"]):
        try:
            goal = validate_goal(value)
        except ValueError as exc:
            raise ValueError(f"items[{index}]: {exc}") from exc
        rows.append({
            "goal_id": goal["goal_id"],
            "mode": goal["mode"],
            "accepting_insight": goal["accepting_insight"],
            "planning_due_at": goal["planning_due_at"],
            "aggregates": goal["features"],
            "derived_features": derive_features(goal),
            "hint": build_hint(goal),
        })
    return {"synthetic": True, "dry_run": True, "items": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Synthetic Bravo queue JSON file")
    args = parser.parse_args()
    try:
        document = json.loads(args.input.read_text(encoding="utf-8"))
        report = build_report(document)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"delta: {args.input}: {exc}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
