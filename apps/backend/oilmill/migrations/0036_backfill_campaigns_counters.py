"""Assign every existing queue ticket to the campaign of its creation date, give it a
queue position (= its old global number, so the current order is kept) and initialise
the counters from the current maxima."""

import re
from datetime import date

from django.db import migrations
from django.db.models import Max
from django.utils import timezone


def _bounds(day):
    start_year = day.year if day.month >= 7 else day.year - 1
    return f"{start_year}/{(start_year + 1) % 100:02d}", date(start_year, 7, 1), date(start_year + 1, 6, 30)


def _campaign(Campaign, cache, day):
    label, start, end = _bounds(day)
    if label not in cache:
        cache[label], _ = Campaign.objects.get_or_create(label=label, defaults={"start_date": start, "end_date": end})
    return cache[label]


def forwards(apps, schema_editor):
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    Campaign = apps.get_model("oilmill", "Campaign")
    Counter = apps.get_model("oilmill", "Counter")
    Customer = apps.get_model("oilmill", "Customer")
    cache = {}

    for ticket in QueueTicket.objects.order_by("queue_number", "id").only("id", "queue_number", "created_at"):
        campaign = _campaign(Campaign, cache, timezone.localtime(ticket.created_at).date())
        QueueTicket.objects.filter(pk=ticket.pk).update(campaign=campaign, position=ticket.queue_number)

    current = _campaign(Campaign, cache, timezone.localdate())
    Campaign.objects.exclude(pk=current.pk).update(is_current=False)
    Campaign.objects.filter(pk=current.pk).update(is_current=True)

    for campaign in Campaign.objects.all():
        highest = QueueTicket.objects.filter(campaign=campaign).aggregate(m=Max("queue_number"))["m"] or 0
        Counter.objects.update_or_create(key=f"queue:{campaign.label}", defaults={"value": highest})
    Counter.objects.update_or_create(
        key="queue-position", defaults={"value": QueueTicket.objects.aggregate(m=Max("position"))["m"] or 0}
    )
    # Same rule as services.numbering: digit runs of 16+ digits are not sequence numbers.
    numbers = [int(m.group(1)) for m in (re.search(r"(\d+)", n or "") for n in Customer.objects.values_list("customer_number", flat=True)) if m]
    numbers = [n for n in numbers if n < 10**15]
    Counter.objects.update_or_create(key="customer", defaults={"value": max(numbers, default=0)})


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0035_campaign_counter_audit_fields")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
