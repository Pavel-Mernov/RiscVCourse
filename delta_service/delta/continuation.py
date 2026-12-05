"""Rank live continuation candidates using an explicitly chosen learning topic."""

import json

from .integration import COURSE_TOPICS, Decision, _cohort, course_slug
from .progress_cli import _unique_object


def course_topics(raw):
    try:
        mapping = json.loads(raw, object_pairs_hook=_unique_object)
    except ValueError:
        raise ValueError("DELTA_COURSE_TOPICS must be a JSON object") from None
    if not isinstance(mapping, dict) or not mapping:
        raise ValueError("DELTA_COURSE_TOPICS must map at least one real course ID")
    normalized = {}
    for course_id, topics in mapping.items():
        key = course_slug(course_id)
        if (not isinstance(topics, list) or not topics
                or any(not isinstance(topic, str) or topic not in COURSE_TOPICS for topic in topics)):
            raise ValueError("DELTA_COURSE_TOPICS contains an unsupported topic")
        normalized[key] = frozenset(topics)
    return normalized


def decide_continuation(goal, topics_by_course):
    if goal.kind != "course_path" or goal.preferred_topic is None:
        return Decision("unable_to_assess", "missing_topic")
    if goal.budget_minor is None or not goal.prerequisite_course_id or not goal.candidates:
        return Decision("unable_to_assess", "missing_eligible_candidates")
    assigned = goal.features.get("assigned")
    if not assigned or goal.features.get("completed") != assigned:
        return Decision("unable_to_assess", "unconfirmed_prerequisite")
    if any(candidate.course_id not in topics_by_course for candidate in goal.candidates):
        return Decision("unable_to_assess", "unmapped_candidates")
    matching = [
        candidate for candidate in goal.candidates
        if candidate.quote_minor <= goal.budget_minor and goal.preferred_topic in topics_by_course[candidate.course_id]
    ]
    if not matching:
        return Decision("unable_to_assess", "no_matching_topic")
    ordered = sorted(matching, key=lambda candidate: (candidate.quote_minor, candidate.course_id))
    try:
        cohort = _cohort(goal)
    except ValueError:
        return Decision("unable_to_assess", "invalid_learning_aggregates")
    ranking = {
        "budget": {"amount_minor": goal.budget_minor, "currency": "RUB"},
        "ranked_courses": [{"course_id": candidate.course_id} for candidate in ordered],
    }
    return Decision("recommend", "matched_selected_topic", cohort, ranking)
