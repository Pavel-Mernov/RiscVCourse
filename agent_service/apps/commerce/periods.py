"""Course dates are inclusive in Moscow. License timestamps use an exclusive end."""

from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone

from django.utils import timezone as clock

MOSCOW = timezone(timedelta(hours=3))


def today():
    return clock.localdate(timezone=MOSCOW)


def midnight(day):
    return datetime.combine(day, time.min, tzinfo=MOSCOW)


def sales_end(tariff):
    last_day = tariff.sale_until or tariff.access_until
    return midnight(last_day + timedelta(days=1)) if last_day else None


def offer_deadline(tariff, deadline):
    return min(deadline, sales_end(tariff) or deadline)


def calendar_label(tariff):
    if tariff.access_months:
        return f"на {tariff.access_months} мес. с оплаты"
    if tariff.access_until:
        start = f"с {tariff.access_from:%d.%m.%Y} " if tariff.access_from else ""
        return f"{start}по {tariff.access_until:%d.%m.%Y} включительно (МСК)"
    return ""


def license_period(offer, paid_at):
    # Only use the terms agreed to at checkout, even if the teacher has edited the tariff.
    terms = offer.catalog_snapshot
    if end := terms.get("access_until"):
        start = terms.get("access_from")
        starts_at = max(paid_at, midnight(date.fromisoformat(start))) if start else paid_at
        return starts_at, midnight(date.fromisoformat(end) + timedelta(days=1))
    if months := terms.get("access_months"):
        local = paid_at.astimezone(MOSCOW)
        year, month = divmod(local.year * 12 + local.month - 1 + months, 12)
        day = min(local.day, monthrange(year, month + 1)[1])
        return paid_at, local.replace(year=year, month=month + 1, day=day)
    hours = terms.get("duration_hours") or offer.days * 24
    return paid_at, paid_at + timedelta(hours=hours) if hours else None
