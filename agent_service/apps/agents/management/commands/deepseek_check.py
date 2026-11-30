from asgiref.sync import async_to_sync
from django.core.management.base import BaseCommand, CommandError

from integrations.deepseek import PlannerUnavailable, choose
from integrations.deepseek.client import check_model


class Command(BaseCommand):
    help = "Verify the configured model in the authenticated DeepSeek catalog."

    def add_arguments(self, parser):
        parser.add_argument("--tool-call", action="store_true", help="Send one synthetic function-calling probe")

    def handle(self, *args, **options):
        try:
            model = async_to_sync(check_model)()
            self.stdout.write(model)
            if options["tool_call"]:
                selected = choose({"diagnostic": True}, {"verify_connection": "Confirm API diagnostics."})
                if selected != "verify_connection":
                    raise PlannerUnavailable("Diagnostic function did not match")
                self.stdout.write("Function calling verified: verify_connection")
        except PlannerUnavailable as exc:
            raise CommandError(str(exc)) from None
