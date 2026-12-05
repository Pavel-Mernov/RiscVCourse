"""Adapt Bravo snapshots to Delta's local models and project decisions."""

import re
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from .baseline import COHORT_BY_MODE, build_hint
from .features import STUDENT_COUNTS, validate_goal
from .progress import _time, build_progress_report
from .recommendation import build_bravo_payload, build_recommendation_report


CONTRACTS = ("legacy", "pr3")
COMMON_FIELDS = {"goal_id", "mode", "features", "accepting_insight", "planning_due_at"}
PATH_FIELDS = {"prerequisite_course_id", "budget_rub", "course_candidates", "preferred_topic"}
COURSE_TOPICS = {"memory", "stack"}
MODES = {"sales", *COHORT_BY_MODE}


class IncompatibleContract(ValueError):
    """A goal includes fields outside its configured envelope."""


def integer(value, low, high, field):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{field}: invalid integer")
    return value


def course_slug(value):
    if not isinstance(value, str) or re.fullmatch(r"[a-zA-Z0-9_-]{1,96}", value) is None:
        raise ValueError("invalid course ID")
    return value


def rubles_to_kopecks(value):
    """Parse the unsigned decimal notation used by Bravo without rounding."""
    if not isinstance(value, str) or re.fullmatch(r"[0-9]{1,8}(?:\.[0-9]{1,2})?", value) is None:
        raise ValueError("invalid RUB amount")
    rubles, _, fraction = value.partition(".")
    return 100 * int(rubles) + int(fraction.ljust(2, "0"))


@dataclass(frozen=True)
class Candidate:
    course_id: str
    name: str
    quote_minor: int


@dataclass(frozen=True)
class Goal:
    goal_id: int
    mode: str
    kind: str
    features: dict
    accepting_insight: bool
    planning_due_at: datetime | None
    course_id: str | None = None
    prerequisite_course_id: str | None = None
    budget_minor: int | None = None
    candidates: tuple[Candidate, ...] | None = None
    preferred_topic: str | None = None


def _read_features(features):
    if not isinstance(features, dict) or set(features) - {*STUDENT_COUNTS, "requested_seats"}:
        raise ValueError("invalid features object")
    # Bravo GET can expose zero assigned. DELTA-01 applies its own stricter minimum.
    counts = {
        key: integer(value, 1 if key == "requested_seats" else 0,
                     500 if key == "requested_seats" else STUDENT_COUNTS[key][1], key)
        for key, value in features.items()
    }
    if {"assigned", "completed"} <= counts.keys() and counts["completed"] > counts["assigned"]:
        raise ValueError("completed exceeds assigned")
    if {"completed", "attempts"} <= counts.keys() and counts["attempts"] < counts["completed"]:
        raise ValueError("attempts below completed")
    return counts


def _read_candidates(rows, budget, prerequisite):
    if not isinstance(rows, list):
        raise ValueError("course_candidates must be an array")
    by_id = {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"course_id", "name", "minimum_quote_rub"}:
            raise ValueError("invalid course candidate")
        key = course_slug(row["course_id"])
        if key in by_id or key == prerequisite:
            raise ValueError("duplicate or self-prerequisite course candidate")
        name = row["name"]
        if not isinstance(name, str) or not name.strip():
            raise ValueError("invalid candidate name")
        price = rubles_to_kopecks(row["minimum_quote_rub"])
        if budget is not None and price > budget:
            raise ValueError("candidate quote exceeds budget")
        by_id[key] = Candidate(key, name, price)
    return tuple(by_id[key] for key in sorted(by_id))


def parse_goal(raw, contract):
    if contract not in CONTRACTS:
        raise ValueError("expected legacy or pr3 contract")
    if not isinstance(raw, dict) or not COMMON_FIELDS <= raw.keys():
        raise ValueError("incomplete goal envelope")
    extra = raw.keys() - COMMON_FIELDS
    course_path = bool(extra & PATH_FIELDS)
    specific = "course_id" in extra
    if (extra - PATH_FIELDS - {"course_id"} or (extra and contract == "legacy")
            or (course_path and specific) or (extra and raw["mode"] != "sales")):
        raise IncompatibleContract("goal fields are incompatible with the configured contract")
    mode = raw["mode"]
    if not isinstance(mode, str) or mode not in MODES or type(raw["accepting_insight"]) is not bool:
        raise ValueError("invalid goal mode or accepting_insight")
    goal_id = integer(raw["goal_id"], 1, 2**63 - 1, "goal_id")
    due = raw["planning_due_at"]
    due = _time(due, "planning_due_at") if due is not None else None
    features = _read_features(raw["features"])
    if not course_path:
        return Goal(
            goal_id, mode, "specific_course" if specific else "cohort_only", features,
            raw["accepting_insight"], due, course_id=course_slug(raw["course_id"]) if specific else None,
        )

    preferred_topic = raw.get("preferred_topic")
    if "preferred_topic" in raw and (not isinstance(preferred_topic, str) or preferred_topic not in COURSE_TOPICS):
        raise ValueError("invalid continuation topic")
    prerequisite = course_slug(raw["prerequisite_course_id"]) if "prerequisite_course_id" in raw else None
    budget = rubles_to_kopecks(raw["budget_rub"]) if raw.get("budget_rub") is not None else None
    candidates = _read_candidates(raw["course_candidates"], budget, prerequisite) if "course_candidates" in raw else None
    if candidates and (features.get("assigned") == 0 or (
        {"assigned", "completed"} <= features.keys() and features["completed"] != features["assigned"]
    )):
        raise ValueError("candidates contradict prerequisite progress")
    return Goal(
        goal_id, mode, "course_path", features, raw["accepting_insight"], due,
        prerequisite_course_id=prerequisite, budget_minor=budget, candidates=candidates, preferred_topic=preferred_topic,
    )


class LearningContextProvider(Protocol):
    def for_goal(self, goal_id: int) -> dict | None:
        """Return a dataset for one explicitly identified learner, or None."""
        ...


class SyntheticContextProvider:
    def __init__(self, dataset, bindings):
        snapshots = build_progress_report(dataset)["students"]
        student_ids = {row["id"] for row in snapshots}
        for goal_id, student_id in bindings.items():
            integer(goal_id, 1, 2**63 - 1, "binding goal_id")
            if not isinstance(student_id, str) or student_id not in student_ids:
                raise ValueError("binding references an unknown synthetic student")
        self._dataset = deepcopy(dataset)
        self._bindings = dict(bindings)

    def for_goal(self, goal_id):
        student_id = self._bindings.get(goal_id)
        if student_id is None:
            return None
        student = next(row for row in self._dataset["students"] if row["id"] == student_id)
        return deepcopy({**self._dataset, "students": [student]})


@dataclass(frozen=True)
class Decision:
    outcome: str | None
    reason: str
    cohort: str | None = None
    ranking: dict | None = None


def _cohort(goal):
    snapshot = {
        "goal_id": goal.goal_id, "mode": goal.mode, "features": goal.features,
        "accepting_insight": goal.accepting_insight,
        "planning_due_at": goal.planning_due_at.isoformat() if goal.planning_due_at is not None else None,
    }
    return build_hint(validate_goal(snapshot))["cohort"]


def decide(goal, provider):
    try:
        cohort = _cohort(goal)
    except ValueError:
        return Decision("unable_to_assess", "missing_or_inapplicable_aggregates")
    if goal.kind != "course_path":
        return Decision(None, "cohort_only", cohort)
    if goal.budget_minor is None:
        return Decision("unable_to_assess", "missing_budget")
    if goal.prerequisite_course_id is None or goal.candidates is None:
        return Decision("unable_to_assess", "incomplete_course_path")

    context = provider.for_goal(goal.goal_id)
    if context is None:
        return Decision("unable_to_assess", "missing_learning_context")
    if not isinstance(context, dict) or context.get("synthetic") is not True:
        return Decision("unable_to_assess", "unsupported_context_origin")

    # Only IDs explicitly present in both this fixture and Bravo can be scored.
    # Keep the whole local catalog so existing prerequisites remain referentially valid.
    try:
        student, = context["students"]
        known_ids = {row["id"] for row in context["courses"]}
        if goal.prerequisite_course_id not in known_ids:
            return Decision("unable_to_assess", "unmapped_prerequisite")
        if goal.candidates and goal.prerequisite_course_id not in (student.get("completed_course_ids") or ()):
            return Decision("unable_to_assess", "unconfirmed_prerequisite_context")
        quotes = {
            row.course_id: {"amount_minor": row.quote_minor, "currency": "RUB"}
            for row in goal.candidates if row.course_id in known_ids
        }
        source = {
            **context, "students": [{
                **student, "budget": {"amount_minor": goal.budget_minor, "currency": "RUB"},
                "server_quotes": quotes,
            }],
        }
        ranking, = build_recommendation_report(source)["students"]
    except (ValueError, KeyError, TypeError, AttributeError):
        return Decision("unable_to_assess", "invalid_learning_context")

    ranking["unmapped_candidate_ids"] = [row.course_id for row in goal.candidates if row.course_id not in quotes]
    if ranking["ranked_courses"]:
        return Decision("recommend", "ranked", cohort, ranking)
    if ranking["unmapped_candidate_ids"]:
        return Decision("unable_to_assess", "unmapped_candidates", cohort, ranking)
    reason = ranking["no_recommendation_reason"]
    unknown_prereqs = any("prerequisites_unknown" in row["reasons"] for row in ranking["excluded_courses"]
                          if row["course_id"] in quotes)
    if unknown_prereqs or reason in ("insufficient_learning_data", "only_preliminary_recommendations"):
        return Decision("unable_to_assess", "unknown_prerequisites" if unknown_prereqs else reason, cohort, ranking)
    return Decision("refuse", reason, cohort, ranking)


def project_payload(goal, decision, ttl_hours=24):
    integer(ttl_hours, 1, 168, "ttl_hours")
    if decision.outcome == "unable_to_assess":
        return None
    payload = {"cohort": decision.cohort, "ttl_hours": ttl_hours}
    if goal.kind != "course_path":
        return payload if decision.outcome is None and decision.cohort is not None else None
    if goal.budget_minor is None or goal.candidates is None or goal.prerequisite_course_id is None:
        return None
    if decision.outcome == "refuse":
        return {**payload, "ranked_courses": []}
    if decision.outcome != "recommend":
        return None
    projected = build_bravo_payload(
        decision.ranking, cohort=decision.cohort, eligible_course_ids=[row.course_id for row in goal.candidates],
    )
    if not projected["ranked_courses"]:
        return None
    return {**projected, "ttl_hours": ttl_hours}
