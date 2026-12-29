"""F6+ADM-2: the destination of a milling, T0A or T0B (amministrazione-sian-pacchetti.md §4.3,
§4.6: ADM2-P03, P04, P11), through set-status, advance-queue and PUT /milling-batches/{id}/
destination/, the reopening and the undo of a reopening (which reuses the previous
destination), and the destination on the batch of the queue's partite."""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, TankMovement
from oilmill.services import queue as queue_service
from oilmill.services import sian_hooks, stock
from oilmill.tests.factories import AdminPolicyFactory, OilCorrectionFactory, OilSettlementFactory, QueueTicketFactory
from oilmill.tests.stock_helpers import ROLES, D, Q, R, balance, login, milled, patch, post, put, t0b, tank

pytestmark = pytest.mark.django_db
TM = TankMovement


@pytest.fixture(autouse=True)
def oil_editable_until_the_delivery():
    """These criteria reopen completed millings and edit their oil: the policy ``delivery`` (since
    the domain review, A4, the default locks the oil at the completion, test_compliance_guards.py)."""
    AdminPolicyFactory(oil_edit_lock="delivery")


@pytest.fixture
def tablet(client):
    return login(client, R.ROLE_TABLET)


def _milling(olives="275.00"):
    """A partita in milling (its batch started)."""
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=D(olives))
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now())
    return ticket


def _complete(client, ticket, **body):
    return post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed", **body})


def _destination_url(batch):
    return f"/api/v1/milling-batches/{batch.id}/destination/"


# --- ADM2-P03: the T0B load at the completion ------------------------------------------------------


def test_p03_a_t0b_completion_loads_the_customers_oil_into_the_tank(tablet):
    storage = tank(sian_code="S1")
    ticket = _milling()
    response = _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=storage.id)
    assert response.status_code == 200, response.content
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (batch.sian_mode, batch.storage_tank_id) == ("t0b", storage.id)
    load = TM.objects.get(ticket=ticket)
    assert (load.kind, load.owner_id, load.kg, load.liters, load.milling_batch_id) == ("milling_load", ticket.customer_id, D("37.79"),
                                                                                       D("41.25"), batch.id)
    assert balance(storage, ticket.customer) == "37.79"
    # the queue's partita shows where its oil went, to every queue operator
    item = tablet.get(f"/api/v1/queue-tickets/{ticket.id}/").json()
    assert (item["batch"]["sian_mode"], item["batch"]["storage_tank"]) == ("t0b", {"id": storage.id, "code": storage.code, "sian_code": "S1"})


def test_a_completion_without_a_destination_follows_the_policy(tablet):
    ticket = _milling()
    assert _complete(tablet, ticket, oil_liters="41.25").status_code == 200
    assert MillingBatch.objects.get(ticket=ticket).sian_mode == "t0a" and not TM.objects.exists()
    AdminPolicyFactory(default_milling_destination="t0b")
    other = _milling()
    refused = _complete(tablet, other, oil_liters="41.25")
    assert (refused.status_code, refused.json()["code"]) == (400, "tank_required")
    other.refresh_from_db()
    assert other.status == Q.STATUS_MILLING  # rolled back


def test_a_t0b_completion_without_oil_records_the_destination_and_the_oil_recorded_later_loads_it(tablet):
    storage = tank()
    ticket = _milling()
    assert _complete(tablet, ticket, destination="t0b", tank_id=storage.id).status_code == 200
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (batch.sian_mode, batch.storage_tank_id, TM.objects.count()) == ("t0b", storage.id, 0)
    recorded = patch(tablet, f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "41.25"})
    assert recorded.status_code == 200, recorded.content
    (load,) = TM.objects.all()
    assert (load.kind, load.owner_id, load.kg, load.liters) == ("milling_load", ticket.customer_id, D("37.79"), D("41.25"))
    assert balance(storage, ticket.customer) == "37.79"
    assert AuditEvent.objects.get(event_type="milling.oil_recorded").payload["movement_ids"] == [load.id]
    # loaded: the same destination again changes nothing
    again = put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": storage.id})
    assert again.json()["movements"] == [] and TM.objects.count() == 1


def test_advance_queue_completes_into_the_tank_given(tablet):
    storage = tank()
    ticket = _milling()
    response = post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": ticket.id, "oil_kg": "37.79",
                                                                     "destination": "t0b", "tank_id": storage.id})
    assert response.status_code == 200, response.content
    assert balance(storage, ticket.customer) == "37.79"


# --- ADM2-P04: refusals ----------------------------------------------------------------------------


def test_p04_t0b_without_a_tank_a_retired_tank_or_no_room_is_refused_and_rolled_back(tablet):
    ticket = _milling()
    assert _complete(tablet, ticket, oil_liters="41.25", destination="t0b").json()["code"] == "tank_required"
    retired = tank(retired_at=timezone.now())
    response = _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=retired.id)
    assert (response.status_code, response.json()["code"]) == (409, "tank_retired")
    small = tank(capacity_liters=D("40.00"))
    response = _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=small.id)
    assert (response.status_code, response.json()["code"], response.json()["free_liters"]) == (409, "tank_capacity_exceeded", "40.00")
    assert _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=999999).json()["code"] == "invalid_tank"
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_MILLING and not TM.objects.exists()
    assert MillingBatch.objects.get(ticket=ticket).oil_liters == D("0")


# --- ADM2-P11: change, reopening, undo -------------------------------------------------------------


def test_p11_t0a_to_t0b_loads_t0b_to_t0a_reverses_another_tank_reloads(tablet):
    first, second = tank(), tank()
    ticket, batch = milled()
    stock.on_milling_completed(batch, destination="t0a", actor=None)

    loaded = put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": first.id})
    assert loaded.status_code == 200, loaded.content
    assert (loaded.json()["sian_mode"], loaded.json()["storage_tank"]["id"]) == ("t0b", first.id)
    assert balance(first, ticket.customer) == "37.79"

    moved = put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": second.id})
    assert [movement["kind"] for movement in moved.json()["movements"]] == ["reversal", "milling_load"]
    assert (balance(first, ticket.customer), balance(second, ticket.customer)) == ("0.00", "37.79")

    back = put(tablet, _destination_url(batch), {"sian_mode": "t0a"})
    assert [movement["kind"] for movement in back.json()["movements"]] == ["reversal"]
    assert TM.objects.filter(kind="reversal").latest("id").reason == "Destinazione cambiata"
    assert (balance(first), balance(second), back.json()["storage_tank"]) == ("0.00", "0.00", None)
    event = AuditEvent.objects.filter(event_type="milling.destination_changed").latest("id")
    assert (event.before, event.after, event.actor) == ({"sian_mode": "t0b", "tank_id": second.id}, {"sian_mode": "t0a", "tank_id": None},
                                                       tablet.user)
    assert list(TM.objects.order_by("id").values_list("kind", flat=True)) == ["milling_load", "reversal", "milling_load", "reversal"]


def test_p11_the_destination_is_locked_after_the_delivery_and_outside_completed(tablet):
    storage = tank()
    ticket, batch = t0b(storage)
    OilSettlementFactory(ticket=ticket)
    response = put(tablet, _destination_url(batch), {"sian_mode": "t0a"})
    assert (response.status_code, response.json()["code"], response.json()["reason"]) == (409, "destination_locked", "delivered")
    other_ticket, other = milled(status=Q.STATUS_COLLECTED)
    assert put(tablet, _destination_url(other), {"sian_mode": "t0a"}).json()["reason"] == "not_completed"
    pending_ticket, pending = milled()
    OilCorrectionFactory(batch=pending)
    assert put(tablet, _destination_url(pending), {"sian_mode": "t0a"}).json()["reason"] == "correction_pending"
    assert balance(storage, ticket.customer) == "37.79"


def test_p11_reopening_a_t0b_milling_reverses_its_load_and_the_undo_reuses_the_destination(tablet):
    storage = tank()
    ticket = _milling()
    assert _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=storage.id).status_code == 200

    reopened = post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"})
    assert reopened.status_code == 200, reopened.content
    assert balance(storage, ticket.customer) == "0.00"
    assert TM.objects.get(kind="reversal").reason == "Molitura riaperta"
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (batch.sian_mode, batch.storage_tank_id) == ("t0b", storage.id)  # kept for the next completion

    undone = post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": reopened.json()["event_id"]})
    assert undone.status_code == 200, undone.content
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED
    assert balance(storage, ticket.customer) == "37.79"
    assert list(TM.objects.order_by("id").values_list("kind", flat=True)) == ["milling_load", "reversal", "milling_load"]


def test_completing_a_reopened_milling_with_another_destination_uses_that_one(tablet):
    storage = tank()
    ticket = _milling()
    _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=storage.id)
    post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"})
    assert _complete(tablet, ticket, destination="t0a").status_code == 200
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (batch.sian_mode, batch.storage_tank_id, balance(storage)) == ("t0a", None, "0.00")


def test_the_destination_hooks_reach_the_sian(tablet, monkeypatch):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_destination_changed", lambda batch, *, actor: calls.append(batch.id))
    _ticket, batch = milled()
    stock.on_milling_completed(batch, destination="t0a", actor=None)
    put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": tank().id})
    assert calls == [batch.id]


def test_the_put_validates_the_destination(tablet):
    _ticket, batch = milled()
    stock.on_milling_completed(batch, destination="t0a", actor=None)
    assert put(tablet, _destination_url(batch), {"sian_mode": "t9"}).json()["code"] == "invalid_destination"
    assert put(tablet, _destination_url(batch), {"sian_mode": "t0b"}).json()["code"] == "tank_required"
    assert put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": "x"}).json()["code"] == "invalid_tank"
    assert put(tablet, "/api/v1/milling-batches/999999/destination/", {"sian_mode": "t0a"}).status_code == 404


def test_the_get_tells_the_destination_and_whether_it_may_change(tablet):
    storage = tank(sian_code="S2")
    _ticket, batch = t0b(storage)
    body = tablet.get(_destination_url(batch)).json()
    assert body == {"batch_id": batch.id, "ticket_id": batch.ticket_id, "sian_mode": "t0b",
                    "storage_tank": {"id": storage.id, "code": storage.code, "sian_code": "S2", "name": storage.name},
                    "locked": False, "in_sync": True, "default_destination": "t0a"}


def test_oil_edited_after_a_t0b_load_keeps_the_tank_in_step(tablet):
    """queue.record_oil calls stock.on_oil_recorded (a foundations request of ADM-2): the oil of
    a completed T0B milling edited before the lock moves the tank by the delta."""
    storage = tank()
    ticket, batch = t0b(storage)  # 41.25 L = 37.79 kg loaded
    response = patch(tablet, f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "40.00"})
    assert response.status_code == 200, response.content  # 36.64 kg
    correction = TM.objects.get(kind="correction")
    assert (correction.direction, correction.kg, correction.liters, correction.owner_id, correction.ticket_id) == (
        -1, D("1.15"), D("1.25"), ticket.customer_id, ticket.id)
    assert balance(storage, ticket.customer) == "36.64"
    assert tablet.get(_destination_url(batch)).json()["in_sync"] is True
    assert AuditEvent.objects.get(event_type="milling.oil_recorded").payload["movement_ids"] == [correction.id]
    queue_service.record_oil(batch.id, actor=None, oil_liters=D("41.00"))  # up again: a correction in
    assert balance(storage, ticket.customer) == "37.56"


def test_an_oil_edit_the_tank_cannot_follow_is_refused_and_rolled_back(tablet):
    storage = tank()
    ticket, batch = t0b(storage)  # 37.79 kg
    stock.withdraw(customer=ticket.customer, tank=storage, kg=D("37.00"), actor=None)  # 0.79 kg left
    response = patch(tablet, f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "40.00"})  # −1.15 kg
    assert (response.status_code, response.json()["code"]) == (409, "stock_negative")
    assert MillingBatch.objects.get(pk=batch.pk).oil_liters == D("41.25")
    assert not TM.objects.filter(kind="correction").exists()


def test_the_oil_of_a_reopened_t0b_milling_is_loaded_by_the_completion_only(tablet):
    storage = tank()
    ticket, batch = t0b(storage)
    assert post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}).status_code == 200
    assert balance(storage, ticket.customer) == "0.00"  # the load reversed, the destination kept
    queue_service.record_oil(batch.id, actor=None, oil_liters=D("40.00"))
    assert balance(storage, ticket.customer) == "0.00"  # still milling: nothing loaded
    assert _complete(tablet, ticket).status_code == 200
    assert balance(storage, ticket.customer) == "36.64"  # one load, of the oil recorded


def test_a_completion_into_a_tank_with_another_owner_answers_its_warning(tablet):
    """The warnings of the completion (stock.on_milling_completed) reach set-status and
    advance-queue."""
    storage = tank()
    t0b(storage)  # another customer's oil
    ticket = _milling()
    response = _complete(tablet, ticket, oil_liters="41.25", destination="t0b", tank_id=storage.id)
    assert response.status_code == 200, response.content
    assert response.json()["warnings"] == [{"code": "tank_multiple_owners", "severity": "info", "tank_id": storage.id, "count": 2}]
    advanced = _milling()
    body = post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": advanced.id, "oil_kg": "10.00",
                                                                 "destination": "t0b", "tank_id": storage.id}).json()
    # 10 kg from 275 kg of olives (3.64 %) is also below the usual yield
    assert body["warnings"] == [{"ticket_id": advanced.id, "code": "tank_multiple_owners", "severity": "info",
                                 "tank_id": storage.id, "count": 3},
                                {"ticket_id": advanced.id, "code": "yield_out_of_range", "yield_percent": "3.64",
                                 "min_percent": "8.00", "max_percent": "30.00"}]


def test_a_stale_tank_is_brought_back_by_saving_the_same_destination(tablet):
    """Oil that changed outside the API (data of before wave E): the PUT of the same destination
    repairs the tank."""
    storage = tank()
    ticket, batch = t0b(storage)  # 41.25 L = 37.79 kg loaded
    MillingBatch.objects.filter(pk=batch.pk).update(oil_liters=D("40.00"), oil_kg=D("36.64"))
    body = tablet.get(_destination_url(batch)).json()
    assert body["in_sync"] is False
    response = put(tablet, _destination_url(batch), {"sian_mode": "t0b", "tank_id": storage.id})
    (correction,) = response.json()["movements"]
    assert (correction["kind"], correction["direction"], correction["kg"], correction["liters"]) == ("correction", -1, "1.15", "1.25")
    assert balance(storage, ticket.customer) == "36.64"
    assert tablet.get(_destination_url(batch)).json()["in_sync"] is True


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_destination_endpoint_by_role(client, role):
    _ticket, batch = milled()
    stock.on_milling_completed(batch, destination="t0a", actor=None)
    login(client, role)
    allowed = role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET)
    assert client.get(_destination_url(batch)).status_code == (200 if allowed else 403)
    assert put(client, _destination_url(batch), {"sian_mode": "t0a"}).status_code == (200 if allowed else 403)


def test_the_queue_list_shows_the_destination_without_a_query_per_partita(tablet):
    config = AppConfiguration.get_current()
    config.milling_capacity = 30
    config.save()
    storage = tank()

    def count():
        with CaptureQueriesContext(connection) as queries:
            assert tablet.get("/api/v1/queue-tickets/", {"page_size": 50}).status_code == 200
        return len(queries)

    t0b(storage)
    one = count()
    for _ in range(19):
        t0b(storage)
    assert count() == one
