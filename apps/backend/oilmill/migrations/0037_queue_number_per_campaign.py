"""Queue numbers are unique per campaign (they used to be unique forever)."""

import django.db.models.deletion
from django.db import migrations, models
from django.db.models import Max


def make_numbers_globally_unique(apps, schema_editor):
    """Reverse only: the old schema wants globally unique numbers, but two campaigns can
    both have a ticket #1. The oldest ticket keeps its number, later duplicates move past
    the current maximum, so rolling back never fails on real data."""
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    seen = set()
    next_free = (QueueTicket.objects.aggregate(m=Max("queue_number"))["m"] or 0) + 1
    for ticket_id, number in QueueTicket.objects.order_by("id").values_list("id", "queue_number"):
        if number in seen:
            QueueTicket.objects.filter(pk=ticket_id).update(queue_number=next_free)
            number, next_free = next_free, next_free + 1
        seen.add(number)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0036_backfill_campaigns_counters")]

    operations = [
        migrations.AlterField(
            model_name="queueticket",
            name="campaign",
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="queue_tickets", to="oilmill.campaign"),
        ),
        migrations.AlterField(
            model_name="queueticket",
            name="position",
            field=models.PositiveBigIntegerField(db_index=True),
        ),
        migrations.RemoveConstraint(model_name="queueticket", name="uq_queue_number"),
        migrations.RunPython(migrations.RunPython.noop, make_numbers_globally_unique),
        migrations.AddConstraint(
            model_name="queueticket",
            constraint=models.UniqueConstraint(fields=("campaign", "queue_number"), name="uq_queue_number_per_campaign"),
        ),
    ]
