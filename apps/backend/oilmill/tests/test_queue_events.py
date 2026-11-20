"""WP1: the queue changes that had no websocket event (found by the dev simulators): the oil of
a milling, the removal of a partita and the undo of an enqueue now publish, once committed,
ids and states only."""

import json
from decimal import Decimal

import pytest

from oilmill import realtime, signals
from oilmill.models import QueueTicket, UserProfile
from oilmill.services import queue as queue_service
from oilmill.tests.factories import (
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
ALLOWED_KEYS = {"event", "id", "queue_number", "status", "updated_at", "batch_id", "actor_id", "weighing_ids"}


@pytest.fixture
def sent(monkeypatch):
    """Every event sent to a socket group: (group, payload), from realtime and from the signals."""
    events = []

    def fake_async_to_sync(send):
        return lambda group, message: events.append((group, message["payload"]))

    monkeypatch.setattr(realtime, "async_to_sync", fake_async_to_sync)
    monkeypatch.setattr(signals, "_publish", lambda group, payload: events.append((group, payload)))
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
    return events


@pytest.fixture
def tablet(client):
    user = UserFactory(role=UserProfile.ROLE_TABLET)
    client.force_login(user)
    client.user = user
    return client


def _post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def _of(events, name):
    return [payload for _group, payload in events if payload["event"] == name]


def test_recording_the_oil_publishes_queue_updated_after_the_commit(tablet, sent, django_capture_on_commit_callbacks):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("300.00"))
    batch = MillingBatchFactory(ticket=ticket)

    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        response = tablet.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "45.00"}),
                                content_type="application/json")
    assert response.status_code == 200
    assert sent == []  # nothing before the commit
    for callback in callbacks:
        callback()

    assert sent == [("operations", {
        "event": "queue.updated", "id": ticket.id, "queue_number": ticket.queue_number, "status": "milling",
        "updated_at": sent[0][1]["updated_at"], "actor_id": tablet.user.id, "batch_id": batch.id,
    })]
    assert "Abbracciavento" not in json.dumps(sent)


def test_a_recording_that_changes_nothing_publishes_nothing(sent, django_capture_on_commit_callbacks):
    batch = MillingBatchFactory()
    with django_capture_on_commit_callbacks(execute=True):
        queue_service.record_oil(batch.id, actor=None)
    assert sent == []


def test_removing_a_partita_publishes_queue_removed(tablet, sent, django_capture_on_commit_callbacks):
    customer = CustomerFactory()
    weighings = [WeighingFactory(customer=customer) for _ in range(2)]
    ticket, _event = queue_service.enqueue_weighings(customer, weighings, actor=None)
    sent.clear()

    with django_capture_on_commit_callbacks(execute=True):
        assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 200

    removed = _of(sent, "queue.removed")
    assert removed == [{"event": "queue.removed", "id": ticket.id, "queue_number": ticket.queue_number,
                        "weighing_ids": sorted(w.id for w in weighings), "actor_id": tablet.user.id}]
    assert all(set(payload) <= ALLOWED_KEYS for _group, payload in sent)


def test_a_rest_delete_publishes_queue_removed_too(tablet, sent, django_capture_on_commit_callbacks):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        assert tablet.delete(f"/api/v1/queue-tickets/{ticket.id}/").status_code == 204
    assert [payload["id"] for payload in _of(sent, "queue.removed")] == [ticket.id]


def test_a_refused_removal_publishes_nothing(tablet, sent, django_capture_on_commit_callbacks):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_MILLING)
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 409
    assert sent == []


def test_undoing_an_enqueue_publishes_queue_removed(tablet, sent, django_capture_on_commit_callbacks):
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    enqueued = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    sent.clear()

    with django_capture_on_commit_callbacks(execute=True):
        assert _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": enqueued["event_id"]}).status_code == 200

    assert [payload["id"] for payload in _of(sent, "queue.removed")] == [enqueued["id"]]


def test_undoing_a_removal_publishes_the_restored_partita(tablet, sent, django_capture_on_commit_callbacks):
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    ticket, _event = queue_service.enqueue_weighings(customer, list(queue_service.free_weighings(customer)), actor=None)
    removed = _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").json()
    sent.clear()

    with django_capture_on_commit_callbacks(execute=True):
        assert _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": removed["event_id"]}).status_code == 200

    # the restored ticket is saved: its post_save signal publishes it (and its deliveries)
    assert [payload["id"] for payload in _of(sent, "queue.created")] == [ticket.id]
    assert _of(sent, "weighing.updated")


def test_invalidating_the_last_delivery_of_a_partita_publishes_its_removal(client, sent, django_capture_on_commit_callbacks):
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    client.force_login(office)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer)
    ticket, _event = queue_service.enqueue_weighings(customer, [weighing], actor=None)
    sent.clear()

    with django_capture_on_commit_callbacks(execute=True):
        assert _post(client, f"/api/v1/weighings/{weighing.id}/invalidate/").status_code == 200

    assert _of(sent, "queue.removed") == [{"event": "queue.removed", "id": ticket.id, "queue_number": ticket.queue_number,
                                           "weighing_ids": [weighing.id], "actor_id": office.id}]


def test_a_channel_layer_outage_never_breaks_the_recording(tablet, monkeypatch, django_capture_on_commit_callbacks):
    def down():
        raise ConnectionError("redis unreachable")

    monkeypatch.setattr(realtime, "get_channel_layer", down)
    batch = MillingBatchFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("300.00")))
    with django_capture_on_commit_callbacks(execute=True):
        response = tablet.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "45.00"}),
                                content_type="application/json")
    assert response.status_code == 200
