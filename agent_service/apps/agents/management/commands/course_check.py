import httpx
from django.core.management.base import BaseCommand, CommandError

from integrations.riscvcourse.client import RiscVCourseClient


class Command(BaseCommand):
    help = "Check the configured RiscVCourse Contest API without reading student data."

    def add_arguments(self, parser):
        parser.add_argument("--contest-id")
        parser.add_argument("--task-id")

    def handle(self, *args, **options):
        try:
            with RiscVCourseClient() as course:
                self.stdout.write(f"Accessible contests: {len(course.contests())}")
                if contest := options["contest_id"]:
                    course.contest(contest)
                    self.stdout.write(f"Accessible contest tasks: {len(course.contest_tasks(contest))}")
                if task := options["task_id"]:
                    course.task(task)
                    self.stdout.write("Task endpoint returned an object.")
        except (httpx.HTTPError, ValueError) as exc:
            raise CommandError(f"Contest API check failed ({type(exc).__name__})") from None
