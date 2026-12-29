import json
import os

from django.core.management.base import BaseCommand, CommandError

from oilmill_dev.seeding import DEFAULT_E2E_PASSWORD, seed_e2e
from oilmill_dev.seeding_manuale import seed_e2e_manuale


class Command(BaseCommand):
    help = (
        "DELETE all operational data (customers, weighings, queue, tanks, audit) and load the "
        "deterministic Playwright dataset. Refuses to run unless --yes-wipe-data is given or "
        "OILMILL_ALLOW_SEED_WIPE=true is set (only in the isolated E2E stack). --manuale adds the data of "
        "the user manual's screenshots and turns on the cooperative, the bookings and a second line."
    )

    def add_arguments(self, parser):
        parser.add_argument("--yes-wipe-data", action="store_true")
        parser.add_argument("--manuale", action="store_true")

    def handle(self, *args, **options):
        if not (options["yes_wipe_data"] or os.getenv("OILMILL_ALLOW_SEED_WIPE", "").lower() == "true"):
            raise CommandError("Refusing to wipe data: pass --yes-wipe-data or set OILMILL_ALLOW_SEED_WIPE=true.")
        seed = seed_e2e_manuale if options["manuale"] else seed_e2e
        summary = seed(password=os.getenv("OILMILL_E2E_PASSWORD", DEFAULT_E2E_PASSWORD))
        self.stdout.write(json.dumps(summary))
