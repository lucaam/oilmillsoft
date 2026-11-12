from django.core.management.base import BaseCommand

from oilmill.models import Campaign, Customer, QueueTicket


class Command(BaseCommand):
    help = "Seed demo customers and queue tickets"

    def handle(self, *args, **options):
        campaign = Campaign.current()  # ticket numbers restart every campaign
        for index in range(1, 6):
            # Create demo customers with structured name and address to satisfy serializer rules
            customer, _ = Customer.objects.get_or_create(
                customer_number=f"C{index:04d}",
                defaults={
                    "first_name": "Customer",
                    "middle_name": "",
                    "last_name": f"Demo{index}",
                    "full_name": f"Customer Demo{index}",
                    "street_type": "Via",
                    "street_name": "Demo",
                    "street_number": str(index),
                    "street_snc": False,
                    "address": f"Via Demo {index}",
                },
            )
            QueueTicket.objects.get_or_create(
                campaign=campaign,
                queue_number=index,
                defaults={"customer": customer, "status": QueueTicket.STATUS_QUEUED},
            )

        self.stdout.write(self.style.SUCCESS("Demo data seeded"))
