from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.commerce.models import Tariff


class Command(BaseCommand):
    help = "Add the proposed RiscVCourse product tiers as inactive catalog entries."

    @transaction.atomic
    def handle(self, *args, **options):
        products = [
            ("free", "Free", "Открытые задачи и базовый компилятор.", "0", Tariff.Segment.FREE, 1),
            ("student-pro", "Student Pro", "Практикум, ИИ-наставник и персональная аналитика.",
             "490", Tariff.Segment.STUDENT, 1),
            ("teacher", "Teacher", "Расширенные контесты, управление группами и аналитика студентов.",
             "1990", Tariff.Segment.TEACHER, 1),
            ("university", "University", "Корпоративный пакет на 25 мест и общая аналитика.",
             "15000", Tariff.Segment.UNIVERSITY, 25),
        ]
        for code, name, description, price, segment, seats in products:
            _, created = Tariff.objects.get_or_create(code=code, defaults={
                "name": name, "description": description, "amount": Decimal(price), "segment": segment,
                "seat_capacity": seats, "days": 30, "active": False,
            })
            self.stdout.write(f"{code}: {'added as inactive hypothesis' if created else 'already exists'}")
