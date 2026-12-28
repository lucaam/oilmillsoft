from django.core.management.base import BaseCommand

from oilmill.audit_retention import purge_expired_audit_events, retention_cutoff


class Command(BaseCommand):
    help = "Delete the technical audit events older than AppConfiguration.audit_history_days (0 = keep everything)."

    def handle(self, *args, **options):
        cutoff = retention_cutoff()
        if cutoff is None:
            self.stdout.write("Retention unlimited (audit_history_days=0): nothing purged.")
            return
        deleted = purge_expired_audit_events()
        self.stdout.write(self.style.SUCCESS(f"Purged {deleted} technical audit events older than {cutoff.isoformat()}"))
