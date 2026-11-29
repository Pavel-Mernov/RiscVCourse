from asgiref.sync import async_to_sync
from django.core.management.base import BaseCommand, CommandError

from integrations.deepseek import PlannerUnavailable
from integrations.deepseek.client import check_model


class Command(BaseCommand):
    help = "Verify the configured model in the authenticated DeepSeek catalog."

    def handle(self, *args, **options):
        try:
            self.stdout.write(async_to_sync(check_model)())
        except PlannerUnavailable as exc:
            raise CommandError(str(exc)) from None
