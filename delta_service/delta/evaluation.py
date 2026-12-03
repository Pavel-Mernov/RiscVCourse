"""Offline evaluation of course recommendations on a labelled synthetic set."""

import hashlib
import json
import re
from decimal import Decimal
from fractions import Fraction
from math import isfinite
from platform import python_version, system
from time import perf_counter_ns

from .evaluation_metrics import summarize
from .progress import _ids, _object, _records, _text, build_progress_report
from .recommendation import _eligibility, _rank_student


ALPHAS = ("0", "0.25", "0.5", "0.75", "1")
BASE_ALPHA = "0.75"
DELTA_VERSION = "DELTA-02B@7f41b87"
VIOLATION_REASONS = {
    "financial": {"unknown_budget", "insufficient_budget", "currency_mismatch"},
    "access": {"course_unavailable", "already_has_access", "already_completed", "not_in_server_candidates"},
    "prerequisite": {"prerequisites_unknown", "prerequisites_not_completed"},
    "unknown_course": {"unknown_course_id"},
}
MISSING_CONTEXT = {"unknown_budget", "prerequisites_unknown"}


def _dataset_digest(document):
    canonical = json.dumps(document, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode("ascii")).hexdigest()


def _load_cases(document):
    data = _object(
        document, "dataset", "synthetic", "dataset_version", "courses", "tasks",
        "topic_ids", "baseline_order", "student_defaults", "cases",
    )
    version = _text(data["dataset_version"], "dataset_version")
    course_ids = _records(data["courses"], "courses")
    baseline = _ids(data["baseline_order"], "baseline_order", course_ids, nonempty=True)
    if set(baseline) != set(course_ids):
        raise ValueError("baseline_order: expected all course IDs")
    defaults = _object(data["student_defaults"], "student_defaults", "submitted_at")
    raw_cases = _records(data["cases"], "cases", "student", "unavailable_course_ids", "verdicts", "labels")
    if not raw_cases:
        raise ValueError("cases: expected at least one scenario")

    cases = {}
    for case_id, case in raw_cases.items():
        path = f"cases[{case_id}]"
        unavailable = _ids(case["unavailable_course_ids"], f"{path}.unavailable_course_ids", course_ids)
        courses = [
            {**course, "available": False} if course["id"] in unavailable else course
            for course in data["courses"]
        ]
        student = {**defaults, **_object(case["student"], f"{path}.student"), "id": case_id}
        submitted_at = student.pop("submitted_at")
        student["submissions"] = []
        for task_id, values in _object(case["verdicts"], f"{path}.verdicts").items():
            verdicts = values if isinstance(values, list) else [values]
            for verdict in verdicts:
                student["submissions"].append({
                    "id": f"submission-{len(student['submissions']) + 1}",
                    "task_id": task_id, "submitted_at": submitted_at, "verdict": verdict,
                })
        progress = build_progress_report({
            "synthetic": data["synthetic"], "courses": courses, "students": [student],
            "tasks": data["tasks"], "topic_ids": data["topic_ids"],
        })
        snapshot, = progress["students"]
        catalog = {course["id"]: course for course in sorted(progress["courses"], key=lambda row: row["id"])}
        labels = _load_labels(case["labels"], path, catalog, snapshot)
        cases[case_id] = (catalog, snapshot, labels)
    return version, baseline, cases


def _load_labels(value, path, catalog, snapshot):
    location = f"{path}.labels"
    labels = _object(value, location, "acceptable_course_ids", "preferred_course_id", "allow_refusal", "rationale")
    acceptable = _ids(labels["acceptable_course_ids"], f"{location}.acceptable_course_ids", catalog)
    preferred = labels["preferred_course_id"]
    if preferred is not None and preferred not in acceptable:
        raise ValueError(f"{location}: preferred course must be acceptable")
    allow_refusal = labels["allow_refusal"]
    if type(allow_refusal) is not bool or not (acceptable or allow_refusal):
        raise ValueError(f"{location}: expected at least one acceptable decision and boolean allow_refusal")
    if any(_constraints(course_id, catalog, snapshot) for course_id in acceptable):
        raise ValueError(f"{location}: acceptable courses must pass the shared constraints")
    return {
        "acceptable_course_ids": acceptable, "preferred_course_id": preferred,
        "allow_refusal": allow_refusal, "rationale": _text(labels["rationale"], f"{location}.rationale"),
    }


def _constraints(course_id, catalog, student):
    if course_id not in catalog:
        return ["unknown_course_id"]
    reasons, _, unknown_budget = _eligibility(catalog[course_id], student)
    return [*reasons, "unknown_budget"] if unknown_budget else reasons


def _decision(status, courses=(), reason=None):
    return {"status": status, "course_ids": list(courses), "reason": reason}


def _no_eligible_decision(blockers, default_reason):
    if any(reasons and MISSING_CONTEXT.issuperset(reasons) for reasons in blockers):
        return _decision("unable_to_assess", reason="missing_eligibility_context")
    return _decision("refuse", reason=default_reason)


def _baseline(catalog, student, order):
    blockers = []
    for course_id in order:
        reasons = _constraints(course_id, catalog, student)
        if not reasons:
            return _decision("recommend", [course_id])
        blockers.append(reasons)
    return _no_eligible_decision(blockers, "no_eligible_courses")


def _delta(catalog, student, alpha):
    result = _rank_student(catalog.values(), student, alpha)
    ranked = [row["course_id"] for row in result["ranked_courses"]]
    if ranked:
        return _decision("recommend", ranked)
    reason = result["no_recommendation_reason"]
    if reason in ("insufficient_learning_data", "only_preliminary_recommendations"):
        return _decision("unable_to_assess", reason=reason)
    if reason == "no_eligible_courses":
        blockers = [_constraints(course_id, catalog, student) for course_id in catalog]
        return _no_eligible_decision(blockers, reason)
    return _decision("refuse", reason=reason)


def _guard(raw, catalog, student):
    removed = _violations(raw, catalog, student)
    rejected_ids = {row["course_id"] for row in removed}
    kept = [course_id for course_id in raw["course_ids"] if course_id not in rejected_ids]
    if kept:
        final = _decision("recommend", kept)
    elif removed:
        blockers = [_constraints(course_id, catalog, student) for course_id in catalog]
        if all(blockers):
            final = _no_eligible_decision(blockers, "no_eligible_courses_after_check")
        else:
            final = _decision("unable_to_assess", reason="all_proposed_courses_blocked")
    else:
        final = raw
    return final, removed


def _violations(decision, catalog, student):
    violations = []
    for rank, course_id in enumerate(decision["course_ids"], start=1):
        reasons = _constraints(course_id, catalog, student)
        if reasons:
            categories = [name for name, codes in VIOLATION_REASONS.items() if codes.intersection(reasons)]
            violations.append({
                "course_id": course_id, "position": rank, "reasons": reasons, "categories": categories,
            })
    return violations


def _assessment(decision, labels):
    status = decision["status"]
    if status == "recommend":
        if decision["course_ids"][0] in labels["acceptable_course_ids"]:
            return True, None
        return False, "unacceptable_top1"
    if status == "refuse":
        return (True, None) if labels["allow_refusal"] else (False, "missed_recommendation")
    return False, "unresolved_decision"


def _case_result(case_id, labels, raw, final, removed, final_violations, latency, cost):
    raw_correct, raw_error = _assessment(raw, labels)
    correct, error = _assessment(final, labels)
    return {
        "case_id": case_id, "raw": raw, "final": final,
        "raw_label_correct": raw_correct, "raw_error": raw_error,
        "correct": correct, "error": error, "raw_violations": removed, "final_violations": final_violations,
        "latency_ms": latency, "cost": cost,
    }


def _run(cases, strategy, metadata, hit_k, imported=None):
    rows = []
    for case_id, (catalog, student, labels) in cases.items():
        start = perf_counter_ns()
        if imported is None:
            raw, cost = strategy(catalog, student), None
        else:
            raw, latency, cost = imported[case_id]
        final, removed = _guard(raw, catalog, student)
        final_violations = _violations(final, catalog, student)
        if imported is None:
            latency = (perf_counter_ns() - start) / 1_000_000
        rows.append(_case_result(case_id, labels, raw, final, removed, final_violations, latency, cost))
    labels = {case_id: case[2] for case_id, case in cases.items()}
    return {**metadata, "status": "evaluated", "metrics": summarize(rows, labels, hit_k), "cases": rows}


def _comparison(baseline, delta):
    comparison = {"delta_better": [], "delta_worse": [], "same_correct": [], "same_incorrect": []}
    for left, right in zip(baseline, delta, strict=True):
        if left["correct"] != right["correct"]:
            group = "delta_better" if right["correct"] else "delta_worse"
        else:
            group = "same_correct" if right["correct"] else "same_incorrect"
        comparison[group].append(left["case_id"])
    return comparison


def _top1_changes(reference, variant):
    changes = []
    for left, right in zip(reference, variant, strict=True):
        baseline_decision = left["final"]
        variant_decision = right["final"]
        baseline_top = baseline_decision["course_ids"][:1]
        variant_top = variant_decision["course_ids"][:1]
        if (baseline_decision["status"], baseline_top) != (variant_decision["status"], variant_top):
            changes.append({
                "case_id": left["case_id"], "reference_top1": baseline_top,
                "variant_top1": variant_top, "reference_status": baseline_decision["status"],
                "variant_status": variant_decision["status"],
            })
    return changes


def _load_deepseek(document, digest, cases):
    data = _object(document, "DeepSeek import", "dataset_sha256", "model", "run_id", "prompt_version", "cases")
    if data["dataset_sha256"] != digest:
        raise ValueError("DeepSeek import: dataset_sha256 does not match the evaluation dataset")
    metadata = {field: _text(data[field], field) for field in ("model", "run_id", "prompt_version")}
    metadata["parameters"] = _object(data.get("parameters", {}), "DeepSeek parameters")
    raw_cases = _records(data["cases"], "DeepSeek cases", "status", "course_ids")
    if set(raw_cases) != set(cases):
        raise ValueError("DeepSeek import: expected exactly the evaluation scenario IDs")
    imported = {}
    for case_id, row in raw_cases.items():
        path = f"DeepSeek cases[{case_id}]"
        course_ids = _ids(row["course_ids"], f"{path}.course_ids")
        status = row["status"]
        if status not in ("recommend", "refuse", "unable_to_assess") or (status == "recommend") != bool(course_ids):
            raise ValueError(f"{path}: status and course_ids are inconsistent")
        reason = row.get("reason")
        if reason is not None:
            reason = _text(reason, f"{path}.reason")
        latency = row.get("latency_ms")
        if latency is not None:
            latency = _parse_latency(latency, f"{path}.latency_ms")
        cost = row.get("cost")
        if cost is not None:
            cost = _parse_cost(cost, f"{path}.cost")
        imported[case_id] = (_decision(status, course_ids, reason), latency, cost)
    return metadata, imported


def _parse_latency(value, path):
    try:
        if type(value) in (int, float) and value >= 0 and isfinite(value):
            return float(value)
    except OverflowError:
        pass
    raise ValueError(f"{path}: expected a finite non-negative number")


def _parse_cost(value, path):
    cost = _object(value, path, "amount", "currency")
    amount = _text(cost["amount"], f"{path}.amount")
    currency = _text(cost["currency"], f"{path}.currency")
    if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", amount) is None or re.fullmatch(r"[A-Z]{3}", currency) is None:
        raise ValueError(f"{path}: expected a non-negative decimal amount and three-letter currency")
    return {"amount": str(Decimal(amount)), "currency": currency}


def build_evaluation_report(document, *, hit_k=3, deepseek=None):
    """Run A and B, optionally replay recorded C decisions, and compare them."""
    if type(hit_k) is not int or hit_k <= 0:
        raise ValueError("hit_k: expected a positive integer")
    version, baseline_order, cases = _load_cases(document)
    digest = _dataset_digest(document)
    imported = None if deepseek is None else _load_deepseek(deepseek, digest, cases)
    baseline = _run(
        cases, lambda catalog, student: _baseline(catalog, student, baseline_order),
        {"version": "fixed-order-v1", "parameters": {"course_order": baseline_order}}, hit_k,
    )
    sensitivity = {}
    for alpha in ALPHAS:
        weight = Fraction(alpha)
        sensitivity[alpha] = _run(
            cases, lambda catalog, student: _delta(catalog, student, weight),
            {"version": DELTA_VERSION, "parameters": {"alpha": alpha, "interest_weight": float(1 - weight)}},
            hit_k,
        )
    delta = sensitivity[BASE_ALPHA]
    deepseek_run = (
        {"status": "not_run", "metrics": summarize([], {}, hit_k, unavailable_reason="no_imported_run"), "cases": []}
        if imported is None else _run(cases, None, imported[0], hit_k, imported=imported[1])
    )
    return {
        "synthetic": True,
        "protocol_version": "DELTA-02C-v1",
        "dataset_version": version, "dataset_sha256": digest, "case_count": len(cases), "hit_k": hit_k,
        "local_measurement": {"python": python_version(), "system": system(), "clock": "perf_counter_ns"},
        "labels": {case_id: case[2] for case_id, case in cases.items()},
        "approaches": {"A": baseline, "B": delta, "C": deepseek_run},
        "comparison": _comparison(baseline["cases"], delta["cases"]),
        "sensitivity": {"reference_alpha": BASE_ALPHA, "runs": {
            alpha: {
                **{key: value for key, value in run.items() if key != "cases"},
                "top1_changes_vs_reference": _top1_changes(delta["cases"], run["cases"]),
            }
            for alpha, run in sensitivity.items()
        }},
    }
