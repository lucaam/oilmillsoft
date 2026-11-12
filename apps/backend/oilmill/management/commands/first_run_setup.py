from django.core.management.base import BaseCommand

from oilmill.services.accounts import first_run_setup_code, people


class Command(BaseCommand):
    help = (
        "Run at every backend start: while no person has an account, print the setup code the "
        "login page asks for to create the first superuser. Prints nothing afterwards."
    )

    def handle(self, *args, **options):
        if people().exists():
            return
        line = "=" * 72
        self.stdout.write(self.style.WARNING(
            f"{line}\n"
            "OilMillSoft: no user account yet.\n"
            "Open the web interface and create the first superuser with this setup code:\n\n"
            f"    {first_run_setup_code()}\n\n"
            "(or from the server: python manage.py createsuperuser)\n"
            f"{line}"
        ))
