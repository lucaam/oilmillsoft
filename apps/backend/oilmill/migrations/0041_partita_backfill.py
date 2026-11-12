"""Copy every ticket's single weighing into the new partita relation (and back on rollback).

``olives_kg`` is left untouched: one weighing per ticket gives the same total, and a
completed ticket's kilos must not change (its oil yield is historical)."""

from django.db import migrations


def forwards(apps, schema_editor):
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    Weighing = apps.get_model("oilmill", "Weighing")
    mismatched = []
    rows = QueueTicket.objects.filter(weighing__isnull=False).values_list("id", "weighing_id", "customer_id", "weighing__customer_id")
    for ticket_id, weighing_id, ticket_customer, weighing_customer in rows:
        Weighing.objects.filter(pk=weighing_id).update(queue_ticket_id=ticket_id)
        if weighing_customer != ticket_customer:
            mismatched.append(ticket_id)
    if mismatched:
        # the old API let clients write weighing_id and customer_id independently: copied as
        # they are (history), reported for the office
        print(f"\n  0041: {len(mismatched)} ticket(s) linked to another customer's weighing: {mismatched[:20]}")


def backwards(apps, schema_editor):
    """The old schema holds one weighing per ticket: keep the first delivery (by time, as
    services.partita.first_weighing)."""
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    Weighing = apps.get_model("oilmill", "Weighing")
    first_by_ticket = {}
    deliveries = Weighing.objects.filter(queue_ticket__isnull=False).order_by("occurred_at", "id")
    for ticket_id, weighing_id in deliveries.values_list("queue_ticket_id", "id"):
        first_by_ticket.setdefault(ticket_id, weighing_id)
    QueueTicket.objects.update(weighing=None)
    for ticket_id, weighing_id in first_by_ticket.items():
        QueueTicket.objects.filter(pk=ticket_id).update(weighing_id=weighing_id)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0040_partita_weighings_fk")]

    operations = [migrations.RunPython(forwards, backwards)]
