from decimal import Decimal, InvalidOperation
from hashlib import sha256

import httpx
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.agents.models import BusinessPolicy
from apps.commerce.models import Tariff
from integrations.riscvcourse.client import RiscVCourseClient, route_id


class Command(BaseCommand):
    help = "Import draft paid courses from RiscVCourse without altering existing catalog entries."

    def add_arguments(self, parser):
        parser.add_argument("--initialize-policy", metavar="MAX_PAYMENT_RUB",
                            help="Create the demo policy on a fresh database with an explicit payment limit")

    @transaction.atomic
    def handle(self, *args, **options):
        if maximum := options["initialize_policy"]:
            try:
                limit = Decimal(maximum)
                if not limit.is_finite() or not 0 < limit < Decimal("100000000") or limit.quantize(Decimal(".01")) != limit:
                    raise InvalidOperation
            except InvalidOperation as exc:
                raise CommandError("Enter a positive RUB limit with at most two decimals") from exc
            BusinessPolicy.objects.get_or_create(name="default", defaults={
                "max_amount": limit, "max_discount_percent": 15, "min_margin_percent": 50,
                "refusal_cooldown_hours": 168, "offer_minutes": 1440, "reminder_limit": 1,
                "reminder_cooldown_hours": 24, "max_offers_per_buyer_24h": 1, "allow_recovery_discount": True,
            })

        try:
            with RiscVCourseClient() as platform:
                courses = platform.contests()
        except (httpx.HTTPError, ValueError) as exc:
            raise CommandError("Could not load the RiscVCourse catalog") from exc

        for course in courses:
            if not isinstance(course, dict) or course.get("is_active") is not True or course.get("paid_access") is not True:
                continue
            course_id, title = course.get("id"), course.get("title")
            if not isinstance(course_id, str) or not isinstance(title, str) or not title.strip():
                continue
            try:
                route_id(course_id)
            except ValueError:
                continue
            code = "course-" + sha256(course_id.encode()).hexdigest()[:26]
            description = course.get("description")
            _, created = Tariff.objects.get_or_create(course_id=course_id, defaults={
                "code": code, "name": title.strip()[:100],
                "description": description[:240] if isinstance(description, str) else "",
                "amount": 0, "days": 0, "active": False,
            })
            self.stdout.write(f"{course_id}: {'draft created' if created else 'already exists'}")
