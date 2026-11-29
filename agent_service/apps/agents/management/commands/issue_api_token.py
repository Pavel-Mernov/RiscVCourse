from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from config.authentication import issue_token


class Command(BaseCommand):
    help = "Print an expiring bearer token for an existing active Django user."

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, *args, **options):
        if not settings.DEMO_AUTH_ENABLED:
            raise CommandError("Demo authentication is disabled.")
        user_model = get_user_model()
        try:
            user = user_model.objects.get(username=options["username"], is_active=True)
        except user_model.DoesNotExist:
            raise CommandError("Active user not found.") from None
        self.stdout.write(issue_token(user))
