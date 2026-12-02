from collections import Counter
from datetime import timedelta
from decimal import Decimal
from math import ceil

from django.db.models import Case, Count, DecimalField, F, OuterRef, Subquery, Sum, When
from django.utils import timezone

from apps.agents.models import AgentAction, AgentGoal
from evaluation.metrics import ratio

SIGNALS = ("learning_signal", "student.progress_updated", "submission.completed", "student.course_path_requested")
MAX_COHORT_SIZE = 10000


class CohortTooLarge(Exception):
    pass


def bounded_rows(queryset):
    for index, row in enumerate(queryset[:MAX_COHORT_SIZE + 1].iterator(chunk_size=500)):
        if index == MAX_COHORT_SIZE:
            raise CohortTooLarge("Narrow the report dates")
        yield row


def in_window(timestamp, start, end):
    return timestamp is not None and start <= timestamp < end


def summarize_latency(samples):
    samples.sort()
    count = len(samples)
    if not count:
        return {"sample_count": 0, "p50_seconds": None, "p95_seconds": None}
    return {
        "sample_count": count,
        "p50_seconds": round(samples[ceil(count * 0.50) - 1], 3),
        "p95_seconds": round(samples[ceil(count * 0.95) - 1], 3),
    }


def first_action(action):
    dates = AgentAction.objects.filter(goal_id=OuterRef("pk"), action=action)
    return Subquery(dates.order_by("created_at", "pk").values("created_at")[:1])


def report(start, end, followup_hours, source=None):
    as_of = timezone.now()
    followup = timedelta(hours=followup_hours)
    mature_until = min(end, as_of - followup)
    selected = AgentGoal.objects.filter(event__kind__in=SIGNALS, event__created_at__gte=start,
                                        event__created_at__lt=end, mode="sales")
    if source:
        selected = selected.filter(event__source=source)
    audit = AgentAction.objects.filter(
        goal_id=OuterRef("pk"),
        created_at__gte=OuterRef("event__created_at"), created_at__lt=OuterRef("event__created_at") + followup,
    ).order_by().values("goal_id")
    usage = audit.filter(action="llm_usage")
    reservations = audit.filter(action="llm_request_reserved")
    cohort = selected.filter(event__created_at__lt=mature_until)
    rows = cohort.annotate(
        confirmed_at=Case(When(offer__order__payment__status="succeeded",
                               then=F("offer__order__payment__checked_at"))),
        escalated_at=first_action("manual_review"),
        estimated_cost=Subquery(usage.annotate(value=Sum("cost_usd")).values("value"),
                                output_field=DecimalField(max_digits=14, decimal_places=8)),
        usage_records=Subquery(usage.annotate(value=Count("pk")).values("value")),
        reserved_requests=Subquery(reservations.annotate(value=Count("pk")).values("value")),
    ).order_by("pk").values_list(
        "event__created_at", "offer__created_at", "offer__order__consent_at",
        "offer__order__payment__dispatched_at", "confirmed_at", "offer__order__license__issued_at",
        "escalated_at", "estimated_cost", "usage_records", "reserved_requests", "event__source",
    )

    stages = ("signals", "offers", "consents", "dispatch_reserved", "verified_payments", "licenses")
    transitions = {
        "signal_to_offer": ("signals", "offers"),
        "offer_to_consent": ("offers", "consents"),
        "consent_to_verified_payment": ("consents", "verified_payments"),
        "verified_payment_to_license": ("verified_payments", "licenses"),
        "signal_to_license": ("signals", "licenses"),
    }
    latencies = {key: [] for key in transitions}
    counts, sources = Counter(), Counter()
    estimated_cost = Decimal("0")
    recorded_usage_goals = reservations_total = usage_total = escalated = automated = 0
    for row in bounded_rows(rows):
        times = row[:6]
        review_at, cost, usage_count, reserved_count, event_source = row[6:]
        signal_at = times[0]
        sources[event_source] += 1
        deadline = signal_at + followup
        previous_at = signal_at
        reached = {}
        for stage, timestamp in zip(stages, times):
            if not in_window(timestamp, previous_at, deadline):
                break
            counts[stage] += 1
            reached[stage] = previous_at = timestamp
        reviewed = "consents" in reached and in_window(review_at, reached["consents"], deadline)
        escalated += reviewed
        automated += "licenses" in reached and not reviewed
        reservations_total += reserved_count or 0
        usage_total += usage_count or 0
        if usage_count:
            estimated_cost += cost or Decimal("0")
            recorded_usage_goals += 1
        for key, (left, right) in transitions.items():
            if right in reached:
                latencies[key].append((reached[right] - reached[left]).total_seconds())

    return {
        "period": {"start": start, "end_exclusive": end, "as_of": as_of, "followup_hours": followup_hours},
        "source": source,
        "mature_by_source": dict(sources),
        "awaiting_full_followup": selected.filter(
            event__created_at__gte=mature_until, event__created_at__lt=as_of,
        ).count(),
        "funnel": [
            {"stage": stage, "count": counts[stage],
             "from_previous": ratio(counts[stage], counts[stages[index - 1]]) if index else None,
             "from_signal": ratio(counts[stage], counts["signals"])}
            for index, stage in enumerate(stages)
        ],
        "latency": {key: summarize_latency(values) for key, values in latencies.items()},
        "cost": {
            "estimated_deepseek_usd": str(estimated_cost) if recorded_usage_goals else None,
            "goals_with_recorded_usage": recorded_usage_goals,
            "requests_reserved": reservations_total,
            "requests_with_usage": usage_total,
            "usage_coverage_rate": ratio(usage_total, reservations_total),
            "estimated_usd_per_verified_payment": (
                str((estimated_cost / counts["verified_payments"]).quantize(Decimal("0.00000001")))
                if recorded_usage_goals and counts["verified_payments"] else None
            ),
        },
        "operations": {
            "orders_escalated": escalated,
            "consented_orders": counts["consents"],
            "escalation_rate": ratio(escalated, counts["consents"]),
            "licenses_without_escalation": automated,
            "license_without_escalation_rate": ratio(automated, counts["consents"]),
        },
    }
