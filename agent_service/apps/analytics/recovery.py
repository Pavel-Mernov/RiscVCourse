from datetime import timedelta
from secrets import choice

from django.conf import settings
from django.db import transaction
from django.db.models import OuterRef, Subquery, Value
from django.db.models.functions import Concat
from django.utils import timezone

from apps.commerce.models import Order
from apps.events.models import BusinessEvent
from evaluation.metrics import ratio

from .cohorts import bounded_rows, in_window

ENROLLMENT = "recovery_experiment_enrolled"
ASSIGNMENT = "recovery_experiment_assigned"


@transaction.atomic
def enroll(order, user):
    enrollments = BusinessEvent.objects.filter(user=user, kind=ENROLLMENT, key=str(order.pk))
    enrollment = enrollments.first()
    if enrollment:
        return enrollment.data["group"]
    name = settings.RECOVERY_EXPERIMENT
    if not name:
        return None
    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status != "pending":
        return None
    enrollment = enrollments.first()
    if enrollment:
        return enrollment.data["group"]
    arm = choice(("holdout", "reminder_policy"))
    assignment, _ = BusinessEvent.objects.get_or_create(
        user=user, kind=ASSIGNMENT, key=name, defaults={"data": {"group": arm}},
    )
    BusinessEvent.objects.create(user=user, kind=ENROLLMENT, key=str(order.pk),
                                 data={"experiment": name, "group": assignment.data["group"]})
    return assignment.data["group"]


def report(start, end, followup_hours, experiment):
    as_of = timezone.now()
    followup = timedelta(hours=followup_hours)
    mature_until = min(end, as_of - followup)
    all_enrollments = BusinessEvent.objects.filter(kind=ENROLLMENT, data__experiment=experiment)
    first_for_buyer = all_enrollments.filter(user_id=OuterRef("user_id")).order_by(
        "created_at", "pk",
    ).values("pk")[:1]
    selected = all_enrollments.filter(pk=Subquery(first_for_buyer), created_at__gte=start, created_at__lt=end)
    paid = BusinessEvent.objects.filter(user_id=OuterRef("user_id"), kind="payment.status_changed",
                                        key=Concat(OuterRef("key"), Value("-succeeded")))
    reminder = BusinessEvent.objects.filter(user_id=OuterRef("user_id"), kind="checkout_reminder", key=OuterRef("key"))
    rows = selected.filter(created_at__lt=mature_until).annotate(
        paid_at=Subquery(paid.values("created_at")[:1]),
        reminder_at=Subquery(reminder.values("created_at")[:1]),
    ).order_by("pk").values_list("created_at", "data__group", "paid_at", "reminder_at")
    groups = {
        name: {"buyers": 0, "verified_payments": 0, "reminders_created": 0}
        for name in ("holdout", "reminder_policy")
    }
    for entered_at, group, paid_at, reminder_at in bounded_rows(rows):
        deadline = entered_at + followup
        counters = groups[group]
        counters["buyers"] += 1
        counters["verified_payments"] += in_window(paid_at, entered_at, deadline)
        counters["reminders_created"] += in_window(reminder_at, entered_at, deadline)

    for counters in groups.values():
        counters["conversion"] = ratio(counters["verified_payments"], counters["buyers"])
    control = groups["holdout"]["conversion"]
    treatment = groups["reminder_policy"]["conversion"]
    return {
        "experiment": experiment,
        "period": {"start": start, "end_exclusive": end, "as_of": as_of, "followup_hours": followup_hours},
        "groups": groups,
        "awaiting_full_followup": selected.filter(created_at__gte=mature_until, created_at__lt=as_of).count(),
        "observed_difference_pp": round((treatment - control) * 100, 4)
        if control is not None and treatment is not None else None,
    }
