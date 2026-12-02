import json

from django.core.management.base import BaseCommand, CommandError

from integrations.yookassa import TOOLS, ProviderUnavailable, VerificationError, YooKassa


class Command(BaseCommand):
    help = "Read the live MCP tool schemas and optionally verify test shop ownership."

    def add_arguments(self, parser):
        parser.add_argument("--verify-test-shop", action="store_true")

    def handle(self, *args, **options):
        provider = YooKassa()
        try:
            schemas = provider.schemas()
            names = provider.tool_names(schemas)
            if options["verify_test_shop"]:
                provider.verify_test_shop()
                self.stdout.write("Test shop ownership verified.")
        except (ProviderUnavailable, VerificationError) as exc:
            raise CommandError(str(exc)) from None
        self.stdout.write(json.dumps({name: schemas[names[name]] for name in sorted(TOOLS)}, indent=2))
