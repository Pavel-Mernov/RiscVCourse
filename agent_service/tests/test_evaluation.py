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
