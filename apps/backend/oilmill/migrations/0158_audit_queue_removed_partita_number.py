"""The queue events 0156 left without the partita's number, those of a partita no longer in the database: the number
(and the campaign, when known) from another event of the same partita that carries it, its removal, its moves, an
advance. Without one the event stays as it is. Only the payload changes; backwards nothing goes, the keys being those
the code writes since 0156 (whose own reverse removes them)."""

from django.db import migrations

BY_TICKET = ("queue.advanced", "queue.undo.weighings_attached", "queue.undo.removed", "queue.edited")
ADVANCE = "queue.advance"


def _known(AuditEvent) -> dict:
    """``{ticket_id: (queue_number, campaign or None)}`` from the queue events that name the partita; one with the
    campaign is preferred."""
    known = {}

    def keep(ticket_id, number, campaign=None):
        if not isinstance(ticket_id, int) or not isinstance(number, int):
            return
        if ticket_id not in known or (known[ticket_id][1] is None and isinstance(campaign, str)):
            known[ticket_id] = (number, campaign if isinstance(campaign, str) else None)

    for payload in AuditEvent.objects.filter(event_type__startswith="queue.").order_by("id").values_list("payload", flat=True):
        if not isinstance(payload, dict):
            continue
        keep(payload.get("ticket_id"), payload.get("queue_number"), payload.get("campaign"))
        keep(payload.get("completed_id"), payload.get("completed_queue_number"))
        started, numbers = payload.get("started_ids"), payload.get("started_queue_numbers")
        if isinstance(started, list) and isinstance(numbers, list) and len(started) == len(numbers):
            for ticket_id, number in zip(started, numbers):
                keep(ticket_id, number)
    return known


def forward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    known = _known(AuditEvent)
    changed = []
    for event in AuditEvent.objects.filter(event_type__in=(*BY_TICKET, ADVANCE)).only("id", "event_type", "payload").iterator():
        payload = event.payload if isinstance(event.payload, dict) else None
        if payload is None:
            continue
        if event.event_type == ADVANCE:
            found = known.get(payload.get("completed_id"))
            if found is None or "completed_queue_number" in payload:
                continue
            event.payload = {**payload, "completed_queue_number": found[0]}
        else:
            found = known.get(payload.get("ticket_id"))
            if found is None or "queue_number" in payload:
                continue
            event.payload = {**payload, "queue_number": found[0], **({"campaign": found[1]} if found[1] else {})}
        changed.append(event)
    AuditEvent.objects.bulk_update(changed, ["payload"], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0156_audit_queue_partita_number"),
    ]

    operations = [
        migrations.RunPython(forward, migrations.RunPython.noop),
    ]
