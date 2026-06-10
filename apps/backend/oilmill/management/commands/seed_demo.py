from django.core.management.base import BaseCommand

from oilmill.models import Customer, QueueTicket


class Command(BaseCommand):
    help = "Seed demo customers and queue tickets"

    def handle(self, *args, **options):
        for index in range(1, 6):
            customer, _ = Customer.objects.get_or_create(
                customer_number=f"C{index:04d}",
                defaults={"full_name": f"Customer {index}"},
            )
            QueueTicket.objects.get_or_create(
                queue_number=index,
                defaults={"customer": customer, "status": QueueTicket.STATUS_QUEUED},
            )

        self.stdout.write(self.style.SUCCESS("Demo data seeded"))
