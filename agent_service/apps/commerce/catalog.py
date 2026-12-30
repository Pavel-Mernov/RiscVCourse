"""Product terms shared by quoting, financial validation and buyer APIs."""

from decimal import Decimal

import httpx
from django.conf import settings

from integrations.riscvcourse.client import RiscVCourseClient

from .periods import today


def calendar_terms(tariff):
    # Omit unset fields so legacy quotes still match their snapshots.
    return {
        **({"access_months": tariff.access_months} if tariff.access_months else {}),
        **{field: value.isoformat() for field in ("access_from", "access_until", "sale_until")
           if (value := getattr(tariff, field))},
    }


def terms(tariff):
    return {
        **({"course_id": tariff.course_id, "name": tariff.name,
            **({"prerequisite_course_id": tariff.prerequisite_course_id} if tariff.prerequisite_course_id else {})} if tariff.course_id else {}),
        "revision": tariff.revision,
        "product_type": tariff.product_type,
        "description": tariff.description,
        "duration_hours": tariff.duration_hours or (24 * tariff.days if tariff.days else None),
        **calendar_terms(tariff),
        "teacher_capacity": tariff.teacher_capacity,
        "features": tariff.features,
        "usage_limits": tariff.usage_limits,
    }


def buyer_budget(data):
    amount = data.get("budget_rub")
    return Decimal(amount) if amount is not None else None


def supported_for_sale(tariff):
    if any(end and end < today() for end in (tariff.sale_until, tariff.access_until)):
        return False
    advertised = set(tariff.features) | set(tariff.usage_limits)
    return advertised <= set(settings.PRICING_ENABLED_FEATURES)


def course_can_be_sold(course_id):
    try:
        with RiscVCourseClient() as platform:
            course = platform.contest(course_id)
    except (httpx.HTTPError, ValueError):
        return False
    return course.get("id") == course_id and course.get("paid_access") is True and course.get("is_active") is True
