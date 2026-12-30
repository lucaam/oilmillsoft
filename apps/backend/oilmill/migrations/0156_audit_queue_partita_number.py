"""The queue events written with the partita's id only get its number and campaign from the partita still in the
database (``queue_number`` and ``campaign``; an advance ``completed_queue_number``), as the new ones are written:
the activity log names the partita, never its database id. Only the payload changes. Backwards the keys go."""

from django.db import migrations

BY_TICKET = ("queue.advanced", "queue.undo.weighings_attached", "queue.undo.removed", "queue.edited")
ADVANCE = "queue.advance"


def _events(AuditEvent):
    return AuditEvent.objects.filter(event_type__in=(*BY_TICKET, ADVANCE)).only("id", "event_type", "payload")


def forward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    QueueTicket = apps.get_model("oilmill", "QueueTicket")
    events = [event for event in _events(AuditEvent).iterator() if isinstance(event.payload, dict)]
    ids = {event.payload.get("completed_id" if event.event_type == ADVANCE else "ticket_id") for event in events}
    tickets = {pk: (number, label) for pk, number, label in
               QueueTicket.objects.filter(pk__in=[pk for pk in ids if isinstance(pk, int)])
               .values_list("id", "queue_number", "campaign__label")}
    changed = []
    for event in events:
        if event.event_type == ADVANCE:
            found = tickets.get(event.payload.get("completed_id"))
            if found is None or "completed_queue_number" in event.payload:
                continue
            event.payload = {**event.payload, "completed_queue_number": found[0]}
        else:
            found = tickets.get(event.payload.get("ticket_id"))
            if found is None or "queue_number" in event.payload:
                continue
            event.payload = {**event.payload, "queue_number": found[0], "campaign": found[1]}
        changed.append(event)
    AuditEvent.objects.bulk_update(changed, ["payload"], batch_size=500)


def backward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    changed = []
    for event in _events(AuditEvent).iterator():
        payload = event.payload if isinstance(event.payload, dict) else {}
        keys = ("completed_queue_number",) if event.event_type == ADVANCE else ("queue_number", "campaign")
        if any(key in payload for key in keys):
            event.payload = {key: value for key, value in payload.items() if key not in keys}
            changed.append(event)
    AuditEvent.objects.bulk_update(changed, ["payload"], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0155_sian_operation_category_analysis"),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
