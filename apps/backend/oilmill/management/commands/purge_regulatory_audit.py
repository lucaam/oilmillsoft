from django.core.management.base import BaseCommand, CommandError

from oilmill.audit_retention import (
    REGULATORY_MIN_YEARS,
    expired_regulatory_events,
    purge_regulatory_audit_events,
    regulatory_cutoff,
)


class Command(BaseCommand):
    help = ("Delete the regulatory audit events older than N whole calendar years (N at least 10); without --yes "
            "only count them. The purge is itself audited.")

    def add_arguments(self, parser):
        parser.add_argument("--older-than-years", type=int, required=True, dest="years")
        parser.add_argument("--yes", action="store_true", help="Delete them (otherwise only count them).")

    def handle(self, *args, years, yes, **options):
        if years < REGULATORY_MIN_YEARS:
            raise CommandError(f"--older-than-years must be at least {REGULATORY_MIN_YEARS}.")
        cutoff = regulatory_cutoff(years)
        if not yes:
            count = expired_regulatory_events(cutoff).count()
            self.stdout.write(f"{count} regulatory audit events before {cutoff.isoformat()}: none deleted "
                              "(add --yes to delete them).")
            return
        deleted = purge_regulatory_audit_events(years)
        self.stdout.write(self.style.SUCCESS(f"Deleted {deleted} regulatory audit events before {cutoff.isoformat()}."))
