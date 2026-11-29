from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.agents.models import BusinessPolicy
from apps.commerce.models import Tariff


class Command(BaseCommand):
    help = "Load the local test catalog and business policy."

    @transaction.atomic
    def handle(self, *args, **options):
        BusinessPolicy.objects.get_or_create(
            name="default", defaults={"max_amount": Decimal("299.00"), "recovery_minutes": 1},
        )
        for code, name, amount, days in [
            ("lab-week", "Практикум RISC-V", "99.00", 7),
            ("lab-month", "Лаборатория RISC-V", "299.00", 30),
        ]:
            Tariff.objects.get_or_create(code=code, defaults={
                "name": name, "amount": Decimal(amount), "days": days,
            })
        self.stdout.write("Demo catalog is ready.")
