from datetime import timedelta
from math import sqrt
from uuid import uuid4

from django.db import transaction
from django.utils import timezone

from apps.events.dispatcher import emit

from .models import RecoveryStrategy
from .recovery import report

MIN_PER_ARM = 30


def wilson(successes, count, z=2.24140272760):
    # 97.5% per arm gives a conservative joint interval by Bonferroni.
    rate = successes / count
    z_squared = z * z
    margin = z * sqrt(rate * (1 - rate) / count + z_squared / (4 * count * count))
    center = rate + z_squared / (2 * count)
    scale = 1 + z_squared / count
    return max(0, (center - margin) / scale), min(1, (center + margin) / scale)


def recommendation(start, end, followup_hours, experiment):
    data = report(start, end, followup_hours, experiment)
    control = data["groups"]["holdout"]
    reminder = data["groups"]["reminder_policy"]
    result = {
        "experiment": experiment, "start": start.isoformat(), "end_exclusive": end.isoformat(),
        "followup_hours": followup_hours, "groups": data["groups"],
        "observed_difference_pp": data["observed_difference_pp"],
        "confidence_interval_pp": None, "minimum_buyers_per_arm": MIN_PER_ARM,
        "recommended_mode": None,
    }
    if end + timedelta(hours=followup_hours) > timezone.now():
        return {**result, "reason": "observation_window_open"}
    if min(control["buyers"], reminder["buyers"]) < MIN_PER_ARM:
        return {**result, "reason": "insufficient_sample"}
    if control["reminders_created"] or not reminder["reminders_created"]:
        return {**result, "reason": "reminder_exposure_not_supported"}
    control_low, control_high = wilson(control["verified_payments"], control["buyers"])
    reminder_low, reminder_high = wilson(reminder["verified_payments"], reminder["buyers"])
    low, high = reminder_low - control_high, reminder_high - control_low
    result["confidence_interval_pp"] = [round(low * 100, 4), round(high * 100, 4)]
    if low > 0:
        return {**result, "recommended_mode": RecoveryStrategy.Mode.REMINDER, "reason": "observed_advantage"}
    if high < 0:
        return {**result, "recommended_mode": RecoveryStrategy.Mode.HOLDOUT, "reason": "observed_advantage"}
    return {**result, "reason": "inconclusive"}


def active_mode():
    return RecoveryStrategy.objects.filter(pk="default").values_list("mode", flat=True).first() or (
        RecoveryStrategy.Mode.REMINDER
    )


@transaction.atomic
def set_strategy(user, mode, evidence):
    state, _ = RecoveryStrategy.objects.get_or_create(pk="default")
    state = RecoveryStrategy.objects.select_for_update().get(pk=state.pk)
    if state.mode != mode or state.evidence != evidence:
        state.mode, state.evidence = mode, evidence
        state.save()
        emit(user, "recovery.strategy_changed", str(uuid4()), {"mode": mode, "evidence": evidence})
    return state
