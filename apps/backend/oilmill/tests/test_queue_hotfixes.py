from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, QueueTicket, UserProfile
from oilmill.tests.factories import QueueTicketFactory, UserFactory

pytestmark = pytest.mark.django_db

ADVANCE_URL = "/api/v1/queue-tickets/advance-queue/"


@pytest.fixture
def tablet_client(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    return client


def _capacity(value):
    config = AppConfiguration.get_current()
    config.milling_capacity = value
    config.save()


def _milling(queue_number, started_minutes_ago):
    ticket = QueueTicketFactory(queue_number=queue_number, status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("275.00"))
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now() - timedelta(minutes=started_minutes_ago))
    return ticket


def test_advance_records_oil_on_completion_and_starts_the_next_ticket(tablet_client):
    _capacity(1)
    running = _milling(queue_number=5, started_minutes_ago=60)
    waiting = QueueTicketFactory(queue_number=2, status=QueueTicket.STATUS_QUEUED)

    response = tablet_client.post(ADVANCE_URL, {"oil_liters": "41.25"}, content_type="application/json")

    assert response.status_code == 200
    data = response.json()
    assert data["completed_id"] == running.id
    assert data["completed_queue_number"] == 5
    assert data["started_queue_numbers"] == [2]
    assert data["started_customers"] == [waiting.customer.full_name]

    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_COMPLETED
    assert running.batch.completed_at is not None
    assert running.batch.oil_liters == Decimal("41.25")
    assert running.batch.oil_yield_l_per_kg == Decimal("0.150")

    waiting.refresh_from_db()
    assert waiting.status == QueueTicket.STATUS_MILLING
    assert waiting.batch.started_at is not None


def test_advance_completes_the_longest_running_batch_not_the_lowest_number(tablet_client):
    _capacity(2)
    recent = _milling(queue_number=1, started_minutes_ago=10)
    oldest = _milling(queue_number=2, started_minutes_ago=50)

    data = tablet_client.post(ADVANCE_URL, {}, content_type="application/json").json()

    assert data["completed_id"] == oldest.id
    recent.refresh_from_db()
    assert recent.status == QueueTicket.STATUS_MILLING


def test_advance_rejects_invalid_oil_without_touching_the_queue(tablet_client):
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    response = tablet_client.post(ADVANCE_URL, {"oil_liters": "abc"}, content_type="application/json")

    assert response.status_code == 400
    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_MILLING
    assert running.batch.completed_at is None


def test_advance_with_nothing_to_do_answers_detail(tablet_client):
    data = tablet_client.post(ADVANCE_URL, {}, content_type="application/json").json()
    assert data["completed_id"] is None
    assert data["started_ids"] == []
    assert data["detail"]


def test_reading_queue_history_never_deletes_audit_events(tablet_client):
    config = AppConfiguration.get_current()
    config.audit_history_days = 0
    config.save()
    old = AuditEvent.objects.create(event_type="queue.updated", payload={})
    AuditEvent.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=400))

    assert tablet_client.get("/api/v1/queue-tickets/history/").status_code == 200
    assert AuditEvent.objects.filter(pk=old.pk).exists()


def test_history_rejects_a_non_numeric_limit(tablet_client):
    assert tablet_client.get("/api/v1/queue-tickets/history/?limit=abc").status_code == 400


def test_requeueing_a_milling_ticket_gets_a_globally_unique_number(tablet_client):
    QueueTicketFactory(queue_number=1, status=QueueTicket.STATUS_COMPLETED)
    milling = _milling(queue_number=2, started_minutes_ago=5)

    response = tablet_client.post(
        f"/api/v1/queue-tickets/{milling.id}/set-status/", {"status": "queued"}, content_type="application/json"
    )

    assert response.status_code == 200, response.content
    milling.refresh_from_db()
    assert milling.status == QueueTicket.STATUS_QUEUED
    assert milling.queue_number == 3


@pytest.mark.parametrize(
    "role,expected",
    [
        (UserProfile.ROLE_TABLET, 200),
        (UserProfile.ROLE_ADMIN, 200),
        (UserProfile.ROLE_OFFICE, 200),
        (UserProfile.ROLE_VIEWER, 403),
        (UserProfile.ROLE_FORKLIFT, 403),
    ],
)
def test_operations_insights_roles(client, role, expected):
    client.force_login(UserFactory(role=role))
    assert client.get("/api/v1/operations/insights/").status_code == expected


def test_advance_still_commits_when_the_audit_write_fails(tablet_client, monkeypatch):
    # Review finding: without a savepoint a failed audit INSERT aborted the whole atomic block
    # while the API answered 200.
    from django.db import connection

    from oilmill.models import AuditEvent

    def broken_create(**kwargs):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1/0")  # real database error

    monkeypatch.setattr(AuditEvent.objects, "create", broken_create)
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    response = tablet_client.post(ADVANCE_URL, {"oil_liters": "40"}, content_type="application/json")

    assert response.status_code == 200
    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_COMPLETED


def test_start_milling_and_set_status_respect_the_capacity(tablet_client):
    _capacity(1)
    _milling(queue_number=1, started_minutes_ago=10)
    waiting = QueueTicketFactory(queue_number=2, status=QueueTicket.STATUS_QUEUED)

    assert tablet_client.post(f"/api/v1/queue-tickets/{waiting.id}/start-milling/").status_code == 400
    response = tablet_client.post(
        f"/api/v1/queue-tickets/{waiting.id}/set-status/", {"status": "milling"}, content_type="application/json"
    )
    assert response.status_code == 400
    waiting.refresh_from_db()
    assert waiting.status == QueueTicket.STATUS_QUEUED


def test_oil_inputs_are_quantized_and_bounded(tablet_client):
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    too_big = tablet_client.post(ADVANCE_URL, {"oil_liters": "1e9"}, content_type="application/json")
    assert too_big.status_code == 400

    assert tablet_client.post(ADVANCE_URL, {"oil_liters": "12.345"}, content_type="application/json").status_code == 200
    running.refresh_from_db()
    assert running.batch.oil_liters == Decimal("12.35")


def test_completing_a_ticket_without_batch_does_not_invent_a_start_time(tablet_client):
    _capacity(1)
    ticket = QueueTicketFactory(queue_number=1, status=QueueTicket.STATUS_MILLING)  # no batch

    assert tablet_client.post(ADVANCE_URL, {}, content_type="application/json").status_code == 200
    ticket.refresh_from_db()
    assert ticket.batch.started_at is None
    assert ticket.batch.completed_at is not None
