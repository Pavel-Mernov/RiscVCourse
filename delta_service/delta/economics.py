"""Compare financial scenarios using supplied quote snapshots."""

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction

from .progress import _ids, _object, _records, _text


ZERO = Decimal(0)


@dataclass(frozen=True)
class Quote:
    id: str
    amount: Decimal
    commission: Decimal
    unit_cost: Decimal | None
    margin: Decimal | None
    included_cost_ids: frozenset


@dataclass(frozen=True)
class CostProfile:
    per_opportunity: dict
    fixed: dict


def _decimal(value, path, *, signed=False):
    if not isinstance(value, str) or re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)?", value) is None:
        raise ValueError(f"{path}: expected a finite decimal string")
    amount = Decimal(value)
    if not signed and amount < 0:
        raise ValueError(f"{path}: expected a non-negative value")
    return amount


def _observation(value, path, *, as_count=False, as_rate=False):
    row = _object(value, path, "value", "kind", "source")
    _text(row["source"], f"{path}.source")
    kind, raw = row["kind"], row["value"]
    if kind == "unknown" and raw is None:
        return None
    if kind not in ("observed", "hypothesis"):
        raise ValueError(f"{path}: expected observed/hypothesis with a value, or unknown with null")
    if as_count:
        if type(raw) is not int or raw < 0:
            raise ValueError(f"{path}.value: expected a non-negative integer")
        return Decimal(raw)
    number = _decimal(raw, f"{path}.value")
    if as_rate and number > 1:
        raise ValueError(f"{path}.value: conversion must be in [0, 1]")
    return number


def _same_currency(value, currency, path):
    if value != currency:
        raise ValueError(f"{path}: currency mismatch")


def _quotes(raw, currency):
    quotes = {}
    for key, row in _records(raw, "quotes", "amount", "commission", "unit_cost", "margin_amount",
                             "currency", "included_cost_ids", "origin").items():
        path = f"quotes[{key}]"
        _same_currency(row["currency"], currency, path)
        origin = _object(row["origin"], f"{path}.origin", "kind", "source")
        if origin["kind"] not in ("recorded_quote", "synthetic_quote"):
            raise ValueError(f"{path}.origin: expected recorded_quote or synthetic_quote")
        _text(origin["source"], f"{path}.origin.source")
        amount = _decimal(row["amount"], f"{path}.amount")
        if amount == 0:
            raise ValueError(f"{path}.amount: quote must have a positive price")
        commission = _decimal(row["commission"], f"{path}.commission")
        unit_cost = None if row["unit_cost"] is None else _decimal(row["unit_cost"], f"{path}.unit_cost")
        margin = None if row["margin_amount"] is None else _decimal(row["margin_amount"], f"{path}.margin_amount", signed=True)
        if unit_cost is not None and margin is not None:
            if Fraction(amount) - Fraction(commission) - Fraction(unit_cost) != Fraction(margin):
                raise ValueError(f"{path}.margin_amount: inconsistent with supplied quote fields")
        covered = frozenset(_ids(row["included_cost_ids"], f"{path}.included_cost_ids", nonempty=True))
        quotes[key] = Quote(key, amount, commission, unit_cost, margin, covered)
    return quotes


def _cost_profile(row, currency, path):
    costs = []
    for field in ("per_opportunity_costs", "fixed_costs"):
        group = _records(row[field], f"{path}.{field}", "currency", "amount")
        amounts = {}
        for key, item in group.items():
            location = f"{path}.{field}[{key}]"
            _same_currency(item["currency"], currency, location)
            amounts[key] = _observation(item["amount"], f"{location}.amount")
        costs.append(amounts)
    per_opportunity, fixed = costs
    if per_opportunity.keys() & fixed.keys():
        raise ValueError(f"{path}: a cost ID appears in both cost groups")
    return CostProfile(per_opportunity, fixed)


def _check_cost_overlap(quote, profile, path):
    additional_ids = profile.per_opportunity.keys() | profile.fixed.keys()
    if quote.included_cost_ids & additional_ids:
        raise ValueError(f"{path}: additional cost ID already included in quote")


def _strategy(row, quotes, currency, path):
    row = _object(row, path, "quote_id", "conversion", "per_opportunity_costs", "fixed_costs")
    key = _text(row["quote_id"], f"{path}.quote_id")
    if key not in quotes:
        raise ValueError(f"{path}.quote_id: unknown quote")
    quote = quotes[key]
    rate = _observation(row["conversion"], f"{path}.conversion", as_rate=True)
    costs = _cost_profile(row, currency, path)
    _check_cost_overlap(quote, costs, path)
    return quote, rate, costs


def _total(costs):
    return None if any(value is None for value in costs.values()) else sum(costs.values(), ZERO)


def _times(left, right):
    if left == 0 or right == 0:
        return ZERO
    return None if left is None or right is None else left * right


def _difference(left, right):
    return None if left is None or right is None else left - right


def _financials(volume, strategy):
    quote, rate, costs = strategy
    purchases = _times(volume, rate)
    contribution = _times(purchases, quote.margin)
    per_opportunity = _total(costs.per_opportunity)
    opportunity_total = _times(volume, per_opportunity)
    fixed = _total(costs.fixed)
    profit = _difference(_difference(contribution, opportunity_total), fixed)
    return {
        "quote_id": quote.id, "conversion": rate, "amount": quote.amount,
        "commission": quote.commission, "unit_cost": quote.unit_cost, "margin_amount": quote.margin,
        "expected_purchases": purchases, "expected_revenue": _times(purchases, quote.amount),
        "expected_contribution": contribution, "per_opportunity_cost": per_opportunity,
        "opportunity_cost_total": opportunity_total, "fixed_cost": fixed, "financial_result": profit,
        "unknown_result_inputs": [
            field for field, value in (("expected_contribution", contribution),
                                       ("opportunity_cost_total", opportunity_total), ("fixed_cost", fixed))
            if value is None
        ],
    }


def _ratio(value):
    # Exact fraction accompanies the decimal display of potentially repeating values.
    with localcontext() as ctx:
        ctx.prec = 34
        display = Decimal(value.numerator) / Decimal(value.denominator)
    return {"decimal": str(display), "numerator": str(value.numerator), "denominator": str(value.denominator)}


def _region(slope, boundary, *, strict):
    if slope > 0:
        if boundary > 1 or (boundary == 1 and strict):
            return {"kind": "none"}
        if boundary < 0 or (boundary == 0 and not strict):
            return {"kind": "all"}
        return {"kind": "interval", "lower": _ratio(boundary), "upper": _ratio(Fraction(1)),
                "lower_inclusive": not strict, "upper_inclusive": True}
    if boundary < 0 or (boundary == 0 and strict):
        return {"kind": "none"}
    if boundary > 1 or (boundary == 1 and not strict):
        return {"kind": "all"}
    return {"kind": "interval", "lower": _ratio(Fraction(0)), "upper": _ratio(boundary),
            "lower_inclusive": True, "upper_inclusive": not strict}


def _break_even(volume, base, alternative):
    slope = _times(volume, alternative["margin_amount"])
    intercept = _difference(
        _difference(_difference(ZERO, alternative["opportunity_cost_total"]), alternative["fixed_cost"]),
        base["financial_result"],
    )
    result = {
        "equality_conversion": None, "absolute_conversion_change": None, "relative_conversion_change": None,
        "relative_change_reason": "no_unique_threshold", "direction": None,
    }
    if slope is None or intercept is None:
        return {**result, "status": "unknown_inputs", "strictly_profitable": {"kind": "unknown"},
                "non_worse": {"kind": "unknown"}}
    if slope == 0:
        reason = "zero_volume" if volume == 0 else "zero_alternative_margin"
        return {
            **result, "status": reason, "direction": "constant", "constant_effect": intercept,
            "strictly_profitable": {"kind": "all" if intercept > 0 else "none"},
            "non_worse": {"kind": "all" if intercept >= 0 else "none"},
        }
    boundary = -Fraction(intercept) / Fraction(slope)
    q0 = base["conversion"]
    change = boundary - Fraction(q0) if q0 is not None else None
    relative = change / Fraction(q0) if change is not None and q0 else None
    return {
        "status": "reachable" if 0 <= boundary <= 1 else "outside_domain",
        "direction": "minimum_conversion" if slope > 0 else "maximum_conversion",
        "equality_conversion": _ratio(boundary),
        "absolute_conversion_change": _ratio(change) if change is not None else None,
        "relative_conversion_change": _ratio(relative) if relative is not None else None,
        "relative_change_reason": None if relative is not None else (
            "zero_base_conversion" if q0 == 0 else "unknown_base_conversion"
        ),
        "strictly_profitable": _region(slope, boundary, strict=True),
        "non_worse": _region(slope, boundary, strict=False),
    }


def _compare(volume, base, strategy):
    alternative = _financials(volume, strategy)
    delta = _difference(alternative["financial_result"], base["financial_result"])
    return {
        **alternative, "delta_profit": delta,
        "effect": "unknown" if delta is None else "gain" if delta > 0 else "loss" if delta < 0 else "equal",
        "break_even": _break_even(volume, base, alternative),
    }


def _sensitivity_inputs(document, quotes, currency):
    raw = _object(document, "sensitivity", "quote_ids", "conversion_points", "cost_profiles")
    ids = _ids(raw["quote_ids"], "sensitivity.quote_ids", quotes, nonempty=True)
    conversions = {
        key: _observation(row, f"sensitivity.conversion_points[{key}]", as_rate=True)
        for key, row in _records(raw["conversion_points"], "sensitivity.conversion_points", "kind").items()
    }
    if not conversions or any(value is None for value in conversions.values()):
        raise ValueError("sensitivity: conversion points require known values")
    profiles = {
        key: _cost_profile(row, currency, f"sensitivity.cost_profiles[{key}]")
        for key, row in _records(raw["cost_profiles"], "sensitivity.cost_profiles",
                                 "per_opportunity_costs", "fixed_costs").items()
    }
    if not profiles:
        raise ValueError("sensitivity: expected at least one cost profile")
    for key in ids:
        for profile in profiles.values():
            _check_cost_overlap(quotes[key], profile, "sensitivity")
    return ids, conversions, profiles


def _arithmetic_precision(volume, quotes, strategies, points, profiles):
    numbers = [volume, *points.values()]
    for quote in quotes.values():
        numbers.extend((quote.amount, quote.commission, quote.unit_cost, quote.margin))
    numbers.extend(rate for _, rate, _ in strategies)
    for profile in (*profiles, *(costs for _, _, costs in strategies)):
        numbers.extend(profile.per_opportunity.values())
        numbers.extend(profile.fixed.values())
    known = [number for number in numbers if number is not None]
    integer_places = max(1, *(number.adjusted() + 1 for number in known))
    fractional_places = max(0, *(-number.as_tuple().exponent for number in known))
    # Longest product has three factors; extra places cover sums of all cost items.
    return 3 * (integer_places + fractional_places) + len(str(len(known))) + 4


def _serialize(value):
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, list):
        return [_serialize(item) for item in value]
    if isinstance(value, dict):
        return {key: _serialize(item) for key, item in value.items()}
    return value


def build_economics_report(document):
    data = _object(document, "input", "synthetic", "currency", "period", "opportunity_definition", "opportunities",
                   "quotes", "baseline", "alternatives", "sensitivity")
    if type(data["synthetic"]) is not bool:
        raise ValueError("synthetic: expected a boolean")
    currency = _text(data["currency"], "currency")
    if re.fullmatch(r"[A-Z]{3}", currency) is None:
        raise ValueError("currency: expected a three-letter code")
    period = _object(data["period"], "period", "start", "end", "source")
    _text(period["source"], "period.source")
    start, end = (_text(period[key], f"period.{key}") for key in ("start", "end"))
    if date.fromisoformat(start).isoformat() != start or date.fromisoformat(end).isoformat() != end or start >= end:
        raise ValueError("period: expected ISO dates with start before end")
    _text(data["opportunity_definition"], "opportunity_definition")
    volume = _observation(data["opportunities"], "opportunities", as_count=True)
    if volume is None:
        raise ValueError("opportunities: a known scenario volume is required")
    quotes = _quotes(data["quotes"], currency)
    baseline = _strategy(data["baseline"], quotes, currency, "baseline")
    alternatives = {
        key: _strategy(row, quotes, currency, f"alternatives[{key}]")
        for key, row in _records(data["alternatives"], "alternatives").items()
    }
    if not alternatives:
        raise ValueError("alternatives: expected at least one strategy")
    ids, points, profiles = _sensitivity_inputs(data["sensitivity"], quotes, currency)
    with localcontext() as ctx:
        ctx.prec = _arithmetic_precision(volume, quotes, (baseline, *alternatives.values()), points, tuple(profiles.values()))
        base = _financials(volume, baseline)
        scenarios = [{"scenario_id": key, **_compare(volume, base, row)} for key, row in alternatives.items()]
        matrix = [
            {"cost_profile_id": cost_id, "conversion_point_id": point_id,
             **_compare(volume, base, (quotes[quote_id], rate, profile))}
            for cost_id, profile in profiles.items() for quote_id in ids for point_id, rate in points.items()
        ]
    return _serialize({
        "schema_version": "DELTA-04-v1", "synthetic": data["synthetic"], "currency": currency,
        "inputs": data, "baseline": base, "alternatives": scenarios, "sensitivity": matrix,
    })
