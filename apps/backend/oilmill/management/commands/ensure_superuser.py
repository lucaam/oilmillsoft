import os

from django.core.management.base import BaseCommand, CommandError

from oilmill.models import UserProfile
from oilmill.seeding import ensure_user


class Command(BaseCommand):
    help = (
        "Create (or update) a superuser that can also log into the Django admin. "
        "Credentials come from --username/--password or OILMILL_SUPERUSER_USERNAME/"
        "OILMILL_SUPERUSER_PASSWORD. An existing user's password is changed only with --reset-password."
    )

    def add_arguments(self, parser):
        parser.add_argument("--username")
        parser.add_argument("--password")
        parser.add_argument("--email", default="")
        parser.add_argument("--reset-password", action="store_true")

    def handle(self, *args, **options):
        username = options["username"] or os.getenv("OILMILL_SUPERUSER_USERNAME", "")
        password = options["password"] or os.getenv("OILMILL_SUPERUSER_PASSWORD", "")
        if not username or not password:
            raise CommandError("Username and password are required (options or OILMILL_SUPERUSER_* env vars).")

        user = ensure_user(
            username,
            UserProfile.ROLE_SUPERUSER,
            password,
            email=options["email"] or f"{username}@example.com",
            staff=True,
            reset_password=options["reset_password"],
            first_name="",
            last_name="",
        )
        self.stdout.write(self.style.SUCCESS(f"Superuser '{user.username}' ready"))
