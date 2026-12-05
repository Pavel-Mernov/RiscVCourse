"""Rank synthetic course candidates using observed learning gaps."""

import re
from decimal import Decimal, InvalidOperation
from fractions import Fraction

from .progress import _ids, build_progress_report


def _eligibility(course, student):
    course_id = course["id"]
    reasons = []
    if not course["available"]:
        reasons.append("course_unavailable")
    if course_id in student["available_course_ids"]:
        reasons.append("already_has_access")

    completed = student["completed_course_ids"]
    missing = sorted(set(course["prerequisites"]).difference(completed or ()))
    if completed is not None and course_id in completed:
        reasons.append("already_completed")
    if missing:
        reasons.append("prerequisites_unknown" if completed is None else "prerequisites_not_completed")

    quotes = student["server_quotes"]
    price = course["price"] if quotes is None else quotes.get(course_id)
    if price is None:
        reasons.append("not_in_server_candidates")
        return reasons, missing, False

    budget = student["budget"]
    paid = price["amount_minor"] > 0
    unknown_budget = budget is None and (paid or course["price"]["amount_minor"] > 0)
    if budget is not None and paid:
        if budget["currency"] != price["currency"]:
            reasons.append("currency_mismatch")
        elif budget["amount_minor"] < price["amount_minor"]:
            reasons.append("insufficient_budget")
    return reasons, missing, unknown_budget


def _score(course, student, need_weight):
    interests = student["interests"]
    coverage = weighted_need = interest_score = Fraction(0)
    topics = []
    for topic, raw_weight in sorted(course["topic_weights"].items()):
        weight = Fraction(raw_weight)
        gap = student["gap_vector"][topic]
        weighted_gap = None
        if gap is not None:
            # Recover the exact coordinate behind the JSON float for stable ties.
            counts = student["by_topic"][topic]
            gap = Fraction(counts["assigned_count"] - counts["solved_count"], counts["assigned_count"])
            weighted_gap = weight * gap
            weighted_need += weighted_gap
            coverage += weight
        interested = None if interests is None else topic in interests
        if interested:
            interest_score += weight
        topics.append({
            "topic_id": topic, "weight": float(weight),
            "gap": None if gap is None else float(gap),
            "weighted_gap": None if weighted_gap is None else float(weighted_gap),
            "interested": interested,
        })

    need = weighted_need / coverage if coverage else None
    score = need
    if need is not None and interests is not None:
        score = need_weight * need + (1 - need_weight) * interest_score
    return score, need, coverage, {
        "course_id": course["id"],
        "name": course["title"],
        "score": None if score is None else float(score),
        "need_score": None if need is None else float(need),
        "coverage": float(coverage),
        "interest_score": None if interests is None else float(interest_score),
        "topic_contributions": topics,
    }


def _rank_student(catalog, student, need_weight):
    ranked = []
    preliminary = []
    excluded = []
    for course in catalog:
        reasons, missing, unknown_budget = _eligibility(course, student)
        if reasons:
            excluded.append({
                "course_id": course["id"], "reasons": reasons, "missing_prerequisite_ids": missing,
            })
            continue

        score, need, coverage, row = _score(course, student, need_weight)
        if need is None or need == 0:
            reason = "insufficient_learning_data" if coverage < 1 else "no_learning_need"
            excluded.append({**row, "reasons": [reason]})
            continue

        if coverage < 1:
            reasons.append("incomplete_coverage")
        if unknown_budget:
            reasons.append("unknown_budget")
        if reasons:
            preliminary.append((score, {**row, "reasons": reasons}))
        else:
            ranked.append((score, row))

    reason = None
    if not ranked:
        if preliminary:
            reason = "only_preliminary_recommendations"
        elif any("insufficient_learning_data" in row["reasons"] for row in excluded):
            reason = "insufficient_learning_data"
        elif any("no_learning_need" in row["reasons"] for row in excluded):
            reason = "no_learning_need"
        else:
            reason = "no_eligible_courses"
    return {
        **student,
        "ranked_courses": [row for _, row in sorted(ranked, key=_ranking_key)],
        "preliminary_courses": [row for _, row in sorted(preliminary, key=_ranking_key)],
        "excluded_courses": excluded,
        "no_recommendation_reason": reason,
    }


def _ranking_key(entry):
    score, row = entry
    return -score, row["course_id"]


def build_recommendation_report(document, *, need_weight="0.75"):
    """Validate a synthetic dataset and return recommendations with explanations."""
    try:
        weight = Decimal(str(need_weight))
    except InvalidOperation as exc:
        raise ValueError("need_weight: expected a finite decimal in [0, 1]") from exc
    if not weight.is_finite() or not 0 <= weight <= 1:
        raise ValueError("need_weight: expected a finite decimal in [0, 1]")
    weight = Fraction(weight)
    progress = build_progress_report(document)
    catalog = sorted(progress["courses"], key=lambda course: course["id"])
    return {
        "synthetic": True,
        "scoring": {"need_weight": float(weight), "interest_weight": float(1 - weight)},
        "students": [_rank_student(catalog, student, weight) for student in progress["students"]],
    }


def build_bravo_payload(student_result, *, cohort, eligible_course_ids):
    """Project a local ranking for a future, budget-scoped Bravo course path."""
    if cohort not in ("new", "active", "returning", "educator", "institution"):
        raise ValueError("cohort: unsupported by Bravo")
    budget = student_result["budget"]
    if budget is None or budget["currency"] != "RUB":
        raise ValueError("Bravo course paths require a known RUB budget")
    allowed = set(_ids(eligible_course_ids, "eligible_course_ids"))
    if any(re.fullmatch(r"[a-zA-Z0-9_-]{1,96}", course_id) is None for course_id in allowed):
        raise ValueError("eligible_course_ids: expected valid Bravo course IDs")
    ordered = (
        row["course_id"] for row in student_result["ranked_courses"] if row["course_id"] in allowed
    )
    return {"cohort": cohort, "ranked_courses": list(dict.fromkeys(ordered))[:10]}
