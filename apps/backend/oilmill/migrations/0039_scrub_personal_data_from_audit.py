"""Remove personal data from audit events written before the payloads were slimmed down.

Until the realtime/audit payloads carried ids only, ``customer.created`` / ``customer.updated``
events stored the customer's full name, tax code, VAT number, phone and address, and
``customer.notification_sent`` stored SMTP/SMS error texts that can echo an address or a
phone number. Keep only the non-personal keys. Rolling back is allowed but does not bring the
data back (removed on purpose).
"""

from django.db import migrations

CUSTOMER_EVENT_KEYS = {"event", "id", "customer_number", "created_at", "actor_id"}


def scrub(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")

    customer_events = AuditEvent.objects.filter(event_type__in=["customer.created", "customer.updated"])
    for event_id, payload in customer_events.values_list("id", "payload").iterator(chunk_size=500):
        if not isinstance(payload, dict):
            continue
        cleaned = {key: value for key, value in payload.items() if key in CUSTOMER_EVENT_KEYS}
        if cleaned != payload:
            AuditEvent.objects.filter(pk=event_id).update(payload=cleaned)

    notifications = AuditEvent.objects.filter(event_type="customer.notification_sent")
    for event_id, payload in notifications.values_list("id", "payload").iterator(chunk_size=500):
        result = payload.get("result") if isinstance(payload, dict) else None
        if not isinstance(result, dict) or all(isinstance(value, bool) for value in result.values()):
            continue
        outcome = {channel: bool(value.get("ok")) if isinstance(value, dict) else bool(value) for channel, value in result.items()}
        AuditEvent.objects.filter(pk=event_id).update(payload={**payload, "result": outcome})


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0038_public_link_unlock_lockout")]

    operations = [migrations.RunPython(scrub, migrations.RunPython.noop)]
