"""Product terms shared by quoting, financial validation and buyer APIs."""

import httpx
from django.conf import settings

from integrations.riscvcourse.client import RiscVCourseClient


def terms(tariff):
    return {
        **({"course_id": tariff.course_id, "name": tariff.name} if tariff.course_id else {}),
        "revision": tariff.revision,
        "product_type": tariff.product_type,
        "description": tariff.description,
        "duration_hours": tariff.duration_hours or (24 * tariff.days if tariff.days else None),
        "teacher_capacity": tariff.teacher_capacity,
        "features": tariff.features,
        "usage_limits": tariff.usage_limits,
    }


def supported_for_sale(tariff):
    advertised = set(tariff.features) | set(tariff.usage_limits)
    return advertised <= set(settings.PRICING_ENABLED_FEATURES)


def course_can_be_sold(course_id):
    try:
        with RiscVCourseClient() as platform:
            course = platform.contest(course_id)
    except (httpx.HTTPError, ValueError):
        return False
    return course.get("id") == course_id and course.get("paid_access") is True and course.get("is_active") is True
