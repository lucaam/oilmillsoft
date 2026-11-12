"""Copy every ticket's single weighing into the new partita relation (and back on rollback).

``olives_kg`` is left untouched: one weighing per ticket gives the same total, and a
completed ticket's kilos must not change (its oil yield is historical)."""

from django.db import migrations


def forwards(apps, schema_editor):
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    Weighing = apps.get_model("oilmill", "Weighing")
    for ticket_id, weighing_id in QueueTicket.objects.filter(weighing__isnull=False).values_list("id", "weighing_id"):
        Weighing.objects.filter(pk=weighing_id).update(queue_ticket_id=ticket_id)


def backwards(apps, schema_editor):
    """The old schema holds one weighing per ticket: keep the first delivery."""
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    Weighing = apps.get_model("oilmill", "Weighing")
    first_by_ticket = {}
    for ticket_id, weighing_id in Weighing.objects.filter(queue_ticket__isnull=False).order_by("id").values_list("queue_ticket_id", "id"):
        first_by_ticket.setdefault(ticket_id, weighing_id)
    QueueTicket.objects.update(weighing=None)
    for ticket_id, weighing_id in first_by_ticket.items():
        QueueTicket.objects.filter(pk=ticket_id).update(weighing_id=weighing_id)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0040_partita_weighings_fk")]

    operations = [migrations.RunPython(forwards, backwards)]
