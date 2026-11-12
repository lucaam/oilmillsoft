"""Migration 0039: personal data removed from audit events written by older versions."""

from importlib import import_module

import pytest
from django.apps import apps

from oilmill.models import AuditEvent

pytestmark = pytest.mark.django_db
scrub = import_module("oilmill.migrations.0039_scrub_personal_data_from_audit").scrub


def test_old_customer_events_lose_their_personal_data():
    old = AuditEvent.objects.create(event_type="customer.created", payload={
        "event": "customer.created", "id": 3, "customer_number": "C0003", "created_at": "2026-10-01T08:00:00+00:00",
        "full_name": "Mario Rossi", "tax_code": "RSSMRA80A01H501U", "vat_number": "", "phone": "080123456", "address": "Via Roma 1",
        "actor_id": 1,
    })
    notification = AuditEvent.objects.create(event_type="customer.notification_sent", payload={
        "ticket_id": 9, "channels": ["email"],
        "result": {"email": {"ok": False, "detail": "{'mario@example.com': (550, b'unknown')}"}},
    })
    unrelated = AuditEvent.objects.create(event_type="queue.updated", payload={"event": "queue.updated", "id": 1, "status": "queued"})

    scrub(apps, None)

    old.refresh_from_db()
    notification.refresh_from_db()
    unrelated.refresh_from_db()
    assert old.payload == {"event": "customer.created", "id": 3, "customer_number": "C0003", "created_at": "2026-10-01T08:00:00+00:00", "actor_id": 1}
    assert notification.payload == {"ticket_id": 9, "channels": ["email"], "result": {"email": False}}
    assert unrelated.payload == {"event": "queue.updated", "id": 1, "status": "queued"}
