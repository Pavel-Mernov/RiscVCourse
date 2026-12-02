from decimal import Decimal
from xml.etree import ElementTree


def junit_results(path):
    root = ElementTree.parse(path).getroot()
    cases = root.findall(".//testcase")
    statuses = {
        "passed": sum(all(case.find(kind) is None for kind in ("failure", "error", "skipped")) for case in cases),
        "failed": sum(case.find("failure") is not None or case.find("error") is not None for case in cases),
        "skipped": sum(case.find("skipped") is not None for case in cases),
    }
    return {
        "mode": "local_test_suite",
        **statuses,
        "test_success_rate": ratio(statuses["passed"], statuses["passed"] + statuses["failed"]),
        "mean_test_seconds": ratio(sum(float(case.attrib["time"]) for case in cases), len(cases)),
        "yookassa_live": "not_measured",
    }


def ratio(numerator, denominator):
    return numerator / denominator if denominator else None


def economics(inputs):
    allowed = (
        "monthly_orders", "manual_minutes", "agent_minutes", "operator_cost_per_hour", "conversion_lift",
        "margin_per_extra_order", "infrastructure_monthly", "model_monthly", "setup_cost",
    )
    if set(inputs) != set(allowed):
        raise ValueError(f"Required assumptions: {', '.join(allowed)}")
    values = {name: Decimal(str(inputs[name])) for name in allowed}
    if any(not value.is_finite() for value in values.values()):
        raise ValueError("Economics values must be finite")
    if any(value < 0 for name, value in values.items() if name != "conversion_lift"):
        raise ValueError("Economics values must be non-negative except conversion lift")
    if not -1 <= values["conversion_lift"] <= 1:
        raise ValueError("Conversion lift must be within [-1, 1]")
    hours = values["monthly_orders"] * (values["manual_minutes"] - values["agent_minutes"]) / 60
    savings = hours * values["operator_cost_per_hour"]
    margin = values["monthly_orders"] * values["conversion_lift"] * values["margin_per_extra_order"]
    monthly_cost = values["infrastructure_monthly"] + values["model_monthly"]
    net = savings + margin - monthly_cost
    first_year_cost = values["setup_cost"] + 12 * monthly_cost
    return {
        "mode": "assumptions",
        "hours_saved_monthly": hours,
        "labor_savings_monthly": savings,
        "incremental_margin_monthly": margin,
        "operating_cost_monthly": monthly_cost,
        "net_monthly": net,
        "break_even_conversion_lift": ratio(
            monthly_cost - savings, values["monthly_orders"] * values["margin_per_extra_order"],
        ),
        "first_year_roi": ratio(12 * net - values["setup_cost"], first_year_cost),
        "payback_months": ratio(values["setup_cost"], net) if net > 0 else None,
    }
