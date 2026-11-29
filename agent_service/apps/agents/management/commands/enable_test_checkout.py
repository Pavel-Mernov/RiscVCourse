from django.core.management.base import BaseCommand, CommandError

from apps.agents.models import BusinessPolicy
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa


class Command(BaseCommand):
    help = "Enable checkout after verifying the credentials for the test shop."

    def handle(self, *args, **options):
        try:
            YooKassa().verify_test_shop()
        except (ProviderUnavailable, VerificationError) as exc:
            raise CommandError(str(exc)) from None
        if not BusinessPolicy.objects.filter(pk="default").update(checkout_enabled=True):
            raise CommandError("Run seed_demo first.")
        self.stdout.write("Test checkout enabled.")
