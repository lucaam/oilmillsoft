from django.core.management.base import BaseCommand

from oilmill.throttling import unlock_username


class Command(BaseCommand):
    help = (
        "Clear the any-IP failure counter of a username (OILMILL_LOGIN_MAX_FAILURES_TOTAL), e.g. "
        "when someone keeps an account locked with wrong passwords. Per-IP counters only lock "
        "the IP that guessed and expire after 15 minutes."
    )

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, *args, **options):
        unlock_username(options["username"])
        self.stdout.write(self.style.SUCCESS(f"Login unlocked for {options['username']!r}"))
