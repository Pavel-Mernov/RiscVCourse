from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.agents.models import YooKassaTestProbe
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa


class Command(BaseCommand):
    help = "Prepare and verify the YooKassa test shop without enabling checkout."

    def handle(self, *args, **options):
        provider = YooKassa()
        try:
            if not settings.YOOKASSA_TEST_PROBE_PAYMENT_ID:
                provider.verify_test_catalog()
                with transaction.atomic():
                    probe, _ = YooKassaTestProbe.objects.select_for_update().get_or_create(
                        shop_id=settings.YOOKASSA_TEST_SHOP_ID,
                    )
                    if not probe.payment_id:
                        probe.payment_id = provider.create_test_probe()
                        probe.save(update_fields=["payment_id"])
            provider.verify_test_shop()
        except (ProviderUnavailable, VerificationError) as exc:
            raise CommandError(str(exc)) from None
        self.stdout.write(self.style.SUCCESS("YooKassa test shop verified. Checkout settings unchanged."))
