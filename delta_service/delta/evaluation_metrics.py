"""Metrics for labelled recommendation decisions and observed measurements."""

from decimal import Decimal
from math import ceil
from statistics import mean


def _metric(value, n, *, numerator=None, reason=None, unit=None):
    return {"value": value, "n": n, "numerator": numerator, "reason": reason, "unit": unit}


def _rate(numerator, denominator, reason):
    if not denominator:
        return _metric(None, 0, numerator=numerator, reason=reason)
    return _metric(numerator / denominator, denominator, numerator=numerator)


def _first_relevant_rank(row, acceptable):
    return next(
        (rank for rank, course in enumerate(row["final"]["course_ids"], start=1) if course in acceptable), None,
    )


def _category_count(rows, stage, category):
    return sum(
        any(category in item["categories"] for item in row[f"{stage}_violations"])
        for row in rows
    )


def _cost_metric(rows):
    measured = [row["cost"] for row in rows if row["cost"] is not None]
    if not measured:
        return _metric(None, 0, reason="no_cost_measurements")
    currencies = {row["currency"] for row in measured}
    if len(currencies) != 1:
        return _metric(None, len(measured), reason="mixed_cost_currencies")
    average = mean(Decimal(row["amount"]) for row in measured)
    return _metric(str(average), len(measured), unit=currencies.pop())


def summarize(rows, labels, hit_k, *, unavailable_reason=None):
    """Aggregate one row per scenario; count latency and cost on measured rows."""
    total = len(rows)
    recommend = [row for row in rows if row["final"]["status"] == "recommend"]
    relevant = [row for row in rows if labels[row["case_id"]]["acceptable_course_ids"]]
    ranks = [_first_relevant_rank(row, labels[row["case_id"]]["acceptable_course_ids"]) for row in relevant]
    true_positive = sum(row["final"]["status"] == "recommend" for row in relevant)
    refusal_allowed = [row for row in rows if labels[row["case_id"]]["allow_refusal"]]
    preferred = [row for row in rows if labels[row["case_id"]]["preferred_course_id"] is not None]
    latencies = sorted(row["latency_ms"] for row in rows if row["latency_ms"] is not None)
    n_latency = len(latencies)
    metrics = {
        "top1_accuracy": _rate(sum(row["correct"] for row in rows), total, "no_evaluated_scenarios"),
        "raw_top1_accuracy": _rate(sum(row["raw_label_correct"] for row in rows), total, "no_evaluated_scenarios"),
        "hit_rate_at_k": _rate(sum(rank is not None and rank <= hit_k for rank in ranks), len(relevant), "no_relevant_courses"),
        "mrr": _rate(sum(1 / rank for rank in ranks if rank is not None), len(relevant), "no_relevant_courses"),
        "recommendation_precision": _rate(true_positive, len(recommend), "no_recommendations"),
        "recommendation_recall": _rate(true_positive, len(relevant), "no_relevant_courses"),
        "correct_refusal_rate": _rate(
            sum(row["final"]["status"] == "refuse" for row in refusal_allowed),
            len(refusal_allowed), "no_refusal_allowed",
        ),
        "incorrect_recommendation_rate": _rate(
            sum(not row["correct"] for row in recommend), len(recommend), "no_recommendations",
        ),
        "unresolved_decision_rate": _rate(
            sum(row["final"]["status"] == "unable_to_assess" for row in rows), total, "no_evaluated_scenarios",
        ),
        "preferred_top1_rate": _rate(
            sum(row["final"]["course_ids"][:1] == [labels[row["case_id"]]["preferred_course_id"]] for row in preferred),
            len(preferred), "no_preferred_course",
        ),
        "mean_cost": _cost_metric(rows),
    }
    for stage in ("raw", "final"):
        for category in ("financial", "access", "prerequisite", "unknown_course"):
            metrics[f"{stage}_{category}_violation_rate"] = _rate(
                _category_count(rows, stage, category), total, "no_evaluated_scenarios",
            )
    for name, value in (
        ("mean_latency_ms", mean(latencies) if latencies else None),
        ("p50_latency_ms", latencies[ceil(0.50 * n_latency) - 1] if latencies else None),
        ("p95_latency_ms", latencies[ceil(0.95 * n_latency) - 1] if latencies else None),
    ):
        metrics[name] = _metric(value, n_latency, reason=None if latencies else "no_latency_measurements", unit="ms")
    if unavailable_reason is not None:
        for metric in metrics.values():
            metric.update(value=None, numerator=None, reason=unavailable_reason)
    return metrics
