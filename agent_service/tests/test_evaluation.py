from decimal import Decimal

from evaluation.metrics import economics


def test_economic_model_labels_assumptions_and_calculates_roi():
    result = economics({
        "monthly_orders": 60, "manual_minutes": 5, "agent_minutes": 3, "operator_cost_per_hour": 20,
        "conversion_lift": "0.1", "margin_per_extra_order": 10, "infrastructure_monthly": 20,
        "model_monthly": 5, "setup_cost": 75,
    })
    assert result["mode"] == "assumptions"
    assert result["hours_saved_monthly"] == Decimal(2)
    assert result["net_monthly"] == Decimal(75)
    assert result["payback_months"] == Decimal(1)
    assert result["first_year_roi"] == Decimal("2.2")


def test_recovery_recommendation_requires_mature_clean_exposure(monkeypatch):
    from datetime import timedelta

    from django.utils import timezone

    from apps.analytics.strategy import recommendation

    data = {"groups": {
        "holdout": {"buyers": 100, "verified_payments": 5, "reminders_created": 0},
        "reminder_policy": {"buyers": 100, "verified_payments": 55, "reminders_created": 90},
    }, "observed_difference_pp": 50.0}
    monkeypatch.setattr("apps.analytics.strategy.report", lambda *args: data)
    now = timezone.now()
    assert recommendation(now - timedelta(days=5), now, 48, "pilot")["reason"] == "observation_window_open"
    start, end = now - timedelta(days=10), now - timedelta(days=3)
    assert recommendation(start, end, 48, "pilot")["recommended_mode"] == "reminder_policy"
    data["groups"]["holdout"]["reminders_created"] = 1
    assert recommendation(start, end, 48, "pilot")["reason"] == "reminder_exposure_not_supported"
    data["groups"]["holdout"]["buyers"] = 10
    assert recommendation(start, end, 48, "pilot")["reason"] == "insufficient_sample"
