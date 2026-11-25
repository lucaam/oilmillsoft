"""Wave E seams (E0; docs/specs/amministrazione-sian-pacchetti.md §1.5 and §2 E0 points 5-7): every
seam is called where the packages expect it, with the arguments of its contract (checked with
spies and stubs). Since the integration of wave E the seams the packages filled answer their real
rules (the oil lock, the compliance badges, the read-only movements, the completion's stock
warnings, the pickup undone); the wave F placeholders (SIAN) stay neutral.

- queue: the compliance guard on a start (``override_reason``), the stock and SIAN hooks on a
  completion and a reopening (``destination``, ``tank_id``), the oil lock, the credit hooks on a
  pickup; ``advance-queue`` with ``skipped``;
- pricing: ``credits.on_amount_changed`` on close and reopen;
- serializers: ``compliance`` and ``customer_credit`` for the STAFF only, from maps computed once
  per page; ``customer_document`` on the weighings; the weighing's deletion snapshot;
- the ``staff`` websocket group, ``staff_alerts.publish``, the beat tasks, the view modules and
  the tanks moved to views/tanks.py with the same API."""

import json
from datetime import date
from decimal import Decimal

import pytest
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime, signals
from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, QueueTicket, TankMovement, UserProfile, Weighing
from oilmill.services import compliance, credits, pricing, sian_hooks, staff_alerts, stock
from oilmill.services import queue as queue_service
from oilmill.services import weighings as lifecycle
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    MillingBatchFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    StorageTankFactory,
    TankMovementFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
Q = QueueTicket
R = UserProfile
D = Decimal


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


@pytest.fixture
def tablet(client):
    return _login(client, R.ROLE_TABLET)


@pytest.fixture
def office(client):
    return _login(client, R.ROLE_OFFICE)


def _post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def _status(client, ticket, status, **extra):
    return _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": status, **extra})


def _capacity(value):
    config = AppConfiguration.get_current()
    config.milling_capacity = value
    config.save()


class Spy:
    """Records the calls of a seam and answers ``result`` (or raises ``error``)."""

    def __init__(self, result=None, error=None):
        self.calls, self.result, self.error = [], result, error

    def __call__(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        if self.error is not None:
            raise self.error
        return self.result


def _spy(monkeypatch, module, name, result=None, error=None):
    spy = Spy(result, error)
    monkeypatch.setattr(module, name, spy)
    return spy


# --- the start of a milling: compliance guard ---------------------------------------------------


def test_set_status_with_an_override_reason_answers_as_before(tablet, monkeypatch):
    guard = _spy(monkeypatch, compliance, "guard_milling_start", result=[])
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)

    response = _status(tablet, ticket, "milling", expect_status="queued", override_reason="Fascicolo consegnato a voce")

    assert response.status_code == 200
    event = AuditEvent.objects.get(event_type="queue.status_changed")
    assert response.json() == {"status": "milling", "ticket_id": ticket.id, "event_id": event.id, "already_applied": False,
                               "undoable": True}
    (args, kwargs), = guard.calls
    assert args[0].pk == ticket.pk and kwargs == {"actor": tablet.user, "reason": "Fascicolo consegnato a voce"}
    assert MillingBatch.objects.filter(ticket=ticket).exists()


def test_the_placeholder_guard_lets_every_start_through(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling")
    assert response.status_code == 200 and "warnings" not in response.json()
    assert compliance.guard_milling_start(ticket, actor=None, reason="x") == []


def test_a_guard_refusal_keeps_its_status_code_and_data(tablet, monkeypatch):
    refusal = compliance.ComplianceError(409, "fascicolo_required", "Fascicolo richiesto prima della molitura",
                                         reason_required=True, overridable=True, total_kg="390.00", threshold_kg="350.00")
    _spy(monkeypatch, compliance, "guard_milling_start", error=refusal)
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)

    response = _status(tablet, ticket, "milling")

    assert response.status_code == 409
    assert response.json() == {"detail": "Fascicolo richiesto prima della molitura", "code": "fascicolo_required",
                               "reason_required": True, "overridable": True, "total_kg": "390.00", "threshold_kg": "350.00"}
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED
    assert not MillingBatch.objects.filter(ticket=ticket).exists()
    assert not AuditEvent.objects.filter(event_type="queue.status_changed").exists()


def test_the_guard_warnings_reach_the_response(tablet, monkeypatch):
    _spy(monkeypatch, compliance, "guard_milling_start", result=[{"code": "FASCICOLO_REQUIRED"}])
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling")
    assert response.status_code == 200 and response.json()["warnings"] == [{"code": "FASCICOLO_REQUIRED"}]


def test_reopening_a_milling_is_not_a_start(tablet, monkeypatch):
    guard = _spy(monkeypatch, compliance, "guard_milling_start", result=[])
    ticket = QueueTicketFactory(status=Q.STATUS_COMPLETED)
    MillingBatchFactory(ticket=ticket, completed_at=timezone.now())
    assert _status(tablet, ticket, "milling").status_code == 200
    assert guard.calls == []


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"override_reason": 12}, "invalid_override_reason"),
        ({"override_reason": "x" * 1001}, "invalid_override_reason"),
        ({"destination": "t0c"}, "invalid_destination"),
        ({"destination": 1}, "invalid_destination"),
        ({"tank_id": "abc"}, "invalid_tank_id"),
        ({"tank_id": 0}, "invalid_tank_id"),
        ({"tank_id": True}, "invalid_tank_id"),
        ({"tank_id": 1.5}, "invalid_tank_id"),
    ],
)
def test_the_new_fields_are_validated(tablet, body, code):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", **body)
    assert (response.status_code, response.json()["code"]) == (400, code)
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED


def test_advance_queue_has_no_skipped_with_the_placeholders(tablet):
    _capacity(1)
    first = QueueTicketFactory(status=Q.STATUS_QUEUED)
    QueueTicketFactory(status=Q.STATUS_QUEUED)

    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": None})

    assert response.status_code == 200
    body = response.json()
    assert "skipped" not in body and "warnings" not in body
    assert body["started_ids"] == [first.id]


def test_advance_queue_leaves_a_refused_partita_queued_and_starts_the_next(tablet, monkeypatch):
    _capacity(1)
    refused = QueueTicketFactory(status=Q.STATUS_QUEUED)
    following = QueueTicketFactory(status=Q.STATUS_QUEUED)

    def guard(ticket, *, actor, reason=None):
        assert reason is None  # advance-queue carries no reason
        if ticket.pk == refused.pk:
            raise compliance.ComplianceError(409, "fascicolo_required", reason_required=True)
        return [{"code": "FASCICOLO_NEAR_LIMIT"}]

    monkeypatch.setattr(compliance, "guard_milling_start", guard)
    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": None})

    assert response.status_code == 200
    body = response.json()
    assert body["started_ids"] == [following.id]
    assert body["skipped"] == [{"ticket_id": refused.id, "code": "fascicolo_required"}]
    assert body["warnings"] == [{"ticket_id": following.id, "code": "FASCICOLO_NEAR_LIMIT"}]
    refused.refresh_from_db()
    assert refused.status == Q.STATUS_QUEUED and not MillingBatch.objects.filter(ticket=refused).exists()


# --- completion and reopening: stock and SIAN hooks, oil lock -------------------------------------


def test_a_completion_calls_the_stock_and_sian_hooks_with_the_destination(tablet, monkeypatch):
    on_stock = _spy(monkeypatch, stock, "on_milling_completed")
    on_sian = _spy(monkeypatch, sian_hooks, "on_milling_completed")
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=D("300.00"))
    batch = MillingBatchFactory(ticket=ticket)

    response = _status(tablet, ticket, "completed", oil_liters="41.25", destination="T0B", tank_id=7)

    assert response.status_code == 200
    (args, kwargs), = on_stock.calls
    assert args[0].pk == batch.pk and args[0].oil_liters == D("41.25")  # after the oil is saved
    assert kwargs == {"destination": "t0b", "tank_id": 7, "actor": tablet.user}
    (args, kwargs), = on_sian.calls
    assert args[0].pk == batch.pk and kwargs == {"actor": tablet.user}


def test_advance_queue_passes_the_destination_of_the_completed_milling(tablet, monkeypatch):
    on_stock = _spy(monkeypatch, stock, "on_milling_completed")
    on_sian = _spy(monkeypatch, sian_hooks, "on_milling_completed")
    milling = QueueTicketFactory(status=Q.STATUS_MILLING)
    batch = MillingBatchFactory(ticket=milling)

    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": milling.id, "oil_kg": "37.79", "destination": "t0a"})

    assert response.status_code == 200 and response.json()["completed_id"] == milling.id
    (args, kwargs), = on_stock.calls
    assert args[0].pk == batch.pk and kwargs == {"destination": "t0a", "tank_id": None, "actor": tablet.user}
    assert len(on_sian.calls) == 1


def test_a_stock_refusal_rolls_the_completion_back(tablet, monkeypatch):
    _spy(monkeypatch, stock, "on_milling_completed", error=stock.StockError(400, "tank_required", "Indica la botte."))
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=ticket)

    response = _status(tablet, ticket, "completed", oil_liters="41.25", destination="t0b")

    assert (response.status_code, response.json()) == (400, {"detail": "Indica la botte.", "code": "tank_required"})
    ticket.refresh_from_db()
    batch = MillingBatch.objects.get(ticket=ticket)
    assert ticket.status == Q.STATUS_MILLING and batch.completed_at is None and batch.oil_liters == D("0")


STOCK_WARNING = {"code": "tank_multiple_owners", "severity": "info", "tank_id": 7, "count": 2}


def test_the_stock_warnings_of_a_completion_reach_the_response(tablet, monkeypatch):
    _spy(monkeypatch, stock, "on_milling_completed", result=([], [STOCK_WARNING]))
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=ticket)

    response = _status(tablet, ticket, "completed", oil_liters="41.25", destination="t0b", tank_id=7)

    assert response.status_code == 200
    assert response.json()["warnings"] == [STOCK_WARNING]
    # a seam that answers nothing adds nothing
    _spy(monkeypatch, stock, "on_milling_completed")
    other = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=other)
    assert "warnings" not in _status(tablet, other, "completed", oil_liters="41.25").json()


def test_advance_queue_lists_the_stock_warnings_of_the_completed_milling_first(tablet, monkeypatch):
    _capacity(1)
    _spy(monkeypatch, stock, "on_milling_completed", result=([], [STOCK_WARNING]))
    monkeypatch.setattr(compliance, "guard_milling_start", lambda ticket, *, actor, reason=None: [{"code": "FASCICOLO_NEAR_LIMIT"}])
    milling = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=milling)
    queued = QueueTicketFactory(status=Q.STATUS_QUEUED)

    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": milling.id, "oil_kg": "37.79"})

    assert response.status_code == 200
    assert response.json()["warnings"] == [{"ticket_id": milling.id, **STOCK_WARNING},
                                           {"ticket_id": queued.id, "code": "FASCICOLO_NEAR_LIMIT"}]


def test_a_pickup_undone_calls_the_credits_from_the_queue_and_a_refusal_rolls_it_back(office, monkeypatch):
    undone = _spy(monkeypatch, credits, "on_pickup_undone")
    ticket = QueueTicketFactory(status=Q.STATUS_COLLECTED)

    assert _status(office, ticket, "completed").status_code == 200
    (args, kwargs), = undone.calls
    assert args[0].pk == ticket.pk and args[0].status == Q.STATUS_COMPLETED and kwargs == {"actor": office.user}

    refusal = credits.CreditError(409, "credit_has_payments", "Incassi imputati.", credit_id=3, allocated="10.00")
    _spy(monkeypatch, credits, "on_pickup_undone", error=refusal)
    again = QueueTicketFactory(status=Q.STATUS_COLLECTED)
    response = _status(office, again, "completed")
    assert (response.status_code, response.json()["code"], response.json()["allocated"]) == (409, "credit_has_payments", "10.00")
    again.refresh_from_db()
    assert again.status == Q.STATUS_COLLECTED
    assert not AuditEvent.objects.filter(event_type="queue.status_changed", target_id=str(again.pk)).exists()


def test_no_save_of_a_ticket_outside_the_queue_service_reaches_the_credits(monkeypatch):
    """The pickup undone is an explicit call of ``queue.transition``, not a side effect of
    ``QueueTicket.save``: an unrelated save (e.g. the data of a reset) never cancels a credit."""
    undone = _spy(monkeypatch, credits, "on_pickup_undone")
    ticket = QueueTicketFactory(status=Q.STATUS_COLLECTED)
    ticket.status = Q.STATUS_COMPLETED
    ticket.save()
    ticket.save(update_fields=["status"])
    assert undone.calls == []


def test_a_reopening_calls_the_hooks_unless_the_oil_is_locked(tablet, monkeypatch):
    AdminPolicyFactory(oil_edit_lock="delivery")  # a completed oil reopened (A4 locks it by default)
    on_stock = _spy(monkeypatch, stock, "on_milling_reopened")
    on_sian = _spy(monkeypatch, sian_hooks, "on_milling_reopened")
    ticket = QueueTicketFactory(status=Q.STATUS_COMPLETED)
    batch = MillingBatchFactory(ticket=ticket, completed_at=timezone.now(), oil_liters=D("41.25"))

    assert _status(tablet, ticket, "milling").status_code == 200
    assert [call[0][0].pk for call in on_stock.calls] == [batch.pk] and len(on_sian.calls) == 1

    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None)
    _spy(monkeypatch, compliance, "oil_edit_allowed", result=(False, "oil_locked"))
    response = _status(tablet, ticket, "milling")
    assert response.status_code == 409
    assert (response.json()["code"], response.json()["batch_id"]) == ("oil_locked", batch.id)
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and len(on_stock.calls) == 1


def test_the_oil_lock_applies_to_the_oil_of_a_batch_not_to_its_notes(tablet, monkeypatch):
    allowed = _spy(monkeypatch, compliance, "oil_edit_allowed", result=(False, "correction_pending"))
    ticket = QueueTicketFactory(status=Q.STATUS_COMPLETED)
    batch = MillingBatchFactory(ticket=ticket, completed_at=timezone.now(), oil_liters=D("41.25"))
    url = f"/api/v1/milling-batches/{batch.id}/"

    refused = tablet.patch(url, json.dumps({"oil_liters": "39.80"}), content_type="application/json")
    assert (refused.status_code, refused.json()["code"]) == (409, "correction_pending")
    assert MillingBatch.objects.get(pk=batch.pk).oil_liters == D("41.25")
    assert len(allowed.calls) == 1 and allowed.calls[0][0][0].pk == batch.pk

    notes = tablet.patch(url, json.dumps({"notes": "Centrifuga 2"}), content_type="application/json")
    assert notes.status_code == 200 and len(allowed.calls) == 1


def test_the_oil_lock_lets_a_completed_partita_be_edited_and_stops_a_collected_one(tablet):
    """ADM-1 filled the seam: with the policy ``delivery`` (the default before the domain review,
    A4) the operator still edits the oil of a completed partita; a collected one answers 409
    ``oil_locked``."""
    AdminPolicyFactory(oil_edit_lock="delivery")
    completed = QueueTicketFactory(status=Q.STATUS_COMPLETED)
    batch = MillingBatchFactory(ticket=completed, completed_at=timezone.now(), oil_liters=D("41.25"))
    response = tablet.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "40.65"}),
                            content_type="application/json")
    assert response.status_code == 200 and response.json()["oil_liters"] == "40.65"

    collected = QueueTicketFactory(status=Q.STATUS_COLLECTED)
    locked = MillingBatchFactory(ticket=collected, completed_at=timezone.now(), oil_liters=D("41.25"))
    refused = tablet.patch(f"/api/v1/milling-batches/{locked.id}/", json.dumps({"oil_liters": "40.65"}),
                           content_type="application/json")
    assert (refused.status_code, refused.json()["code"], refused.json()["batch_id"]) == (409, "oil_locked", locked.id)
    assert MillingBatch.objects.get(pk=locked.pk).oil_liters == D("41.25")
    assert AuditEvent.objects.filter(event_type="milling.oil_recorded").count() == 1  # the completed one only


# --- pickup: credits ---------------------------------------------------------------------------


def test_a_pickup_calls_on_collected_and_adds_the_pickup_warnings(office, monkeypatch):
    collected = _spy(monkeypatch, credits, "on_collected")
    warnings = _spy(monkeypatch, credits, "pickup_warnings", result=[{"code": "open_balance", "residual": "27.00"}])
    ticket = QueueTicketFactory(status=Q.STATUS_COMPLETED)

    response = _status(office, ticket, "collected")

    assert response.status_code == 200 and response.json()["warnings"] == [{"code": "open_balance", "residual": "27.00"}]
    assert [call[0][0].pk for call in collected.calls] == [ticket.pk] and collected.calls[0][1] == {"actor": office.user}
    (args, kwargs), = warnings.calls
    assert args[0].pk == ticket.pk and args[0].status == Q.STATUS_COLLECTED and kwargs == {"user": office.user}


def test_a_pickup_refused_by_the_credits_rolls_the_move_back(tablet, monkeypatch):
    _spy(monkeypatch, credits, "pickup_warnings", error=credits.CreditError(409, "open_balance", "Saldo da regolare in ufficio."))
    ticket = QueueTicketFactory(status=Q.STATUS_COMPLETED)

    response = _status(tablet, ticket, "collected")

    assert (response.status_code, response.json()["code"]) == (409, "open_balance")
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED
    assert not AuditEvent.objects.filter(event_type="queue.status_changed").exists()


def test_a_replayed_pickup_asks_no_pickup_warnings(tablet, monkeypatch):
    warnings = _spy(monkeypatch, credits, "pickup_warnings", result=[{"code": "open_balance"}])
    ticket = QueueTicketFactory(status=Q.STATUS_COLLECTED)
    response = _status(tablet, ticket, "collected", expect_status="completed")
    assert response.json() == {"status": "collected", "ticket_id": ticket.id, "event_id": None, "already_applied": True,
                               "undoable": False}
    assert warnings.calls == []


# --- pricing ----------------------------------------------------------------------------------


def test_closing_and_reopening_the_charges_call_on_amount_changed(monkeypatch):
    changed = _spy(monkeypatch, credits, "on_amount_changed")
    price_list = PriceListFactory(valid_from=timezone.localdate().replace(day=1))
    PriceListItemFactory(price_list=price_list, code="MOL")
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, net_kg=D("150.000"))
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_COMPLETED, olives_kg=D("150.00"), weighings=[weighing])
    admin = UserFactory(role=R.ROLE_ADMIN)

    pricing.close(ticket, admin)
    pricing.close(ticket, admin)  # already closed: nothing changes
    pricing.reopen(ticket, admin)

    assert [(call[0][0].pk, call[1]) for call in changed.calls] == [(ticket.pk, {"actor": admin})] * 2


# --- serializers: STAFF-only fields --------------------------------------------------------------


def _rows(response):
    body = response.json()
    return body["results"] if isinstance(body, dict) else body


PROFILE_MISSING = [{"code": "COMPLIANCE_PROFILE_MISSING", "severity": "info"}]  # ADM-1: no profile in the campaign


def test_office_sees_compliance_and_credit_on_weighings_and_the_queue(office):
    weighing = WeighingFactory()
    QueueTicketFactory(status=Q.STATUS_QUEUED, customer=weighing.customer)

    (row,) = _rows(office.get("/api/v1/weighings/"))
    assert (row["compliance"], row["customer_credit"]) == (PROFILE_MISSING, None)
    assert row["customer_document"] == {"number": "", "date": None}
    (ticket,) = _rows(office.get("/api/v1/queue-tickets/?scope=active"))
    assert (ticket["compliance"], ticket["customer_credit"]) == (PROFILE_MISSING, None)
    detail = office.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert (detail["compliance"], detail["customer_credit"]) == (PROFILE_MISSING, None)

    # with the profile collected the badge goes away; the credit is still the summary's (none)
    CustomerCampaignProfileFactory(customer=weighing.customer, fascicolo_status="present")
    (row,) = _rows(office.get("/api/v1/weighings/"))
    assert (row["compliance"], row["customer_credit"]) == ([], None)


def test_forklift_and_tablet_never_get_them(client):
    weighing = WeighingFactory()
    QueueTicketFactory(status=Q.STATUS_QUEUED, customer=weighing.customer)
    _login(client, R.ROLE_FORKLIFT)
    (row,) = _rows(client.get("/api/v1/weighings/"))
    assert "compliance" not in row and "customer_credit" not in row
    assert row["customer_document"] == {"number": "", "date": None}
    detail = client.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert "compliance" not in detail and "customer_credit" not in detail
    _login(client, R.ROLE_TABLET)
    (ticket,) = _rows(client.get("/api/v1/queue-tickets/?scope=active"))
    assert "compliance" not in ticket and "customer_credit" not in ticket


def test_the_maps_are_computed_once_per_page_for_the_staff_only(client, monkeypatch):
    first, second = CustomerFactory(), CustomerFactory()
    for customer in (first, second, first):
        WeighingFactory(customer=customer)
    badges = _spy(monkeypatch, compliance, "badges", result={first.id: [{"code": "FASCICOLO_NEAR_LIMIT", "severity": "warning"}]})
    summaries = _spy(monkeypatch, credits, "summaries",
                     result={second.id: {"state": "overdue", "residual": "27.00", "overdue_days": 3}})

    _login(client, R.ROLE_OFFICE)
    rows = _rows(client.get("/api/v1/weighings/"))

    assert [call[0][0] for call in badges.calls] == [sorted([first.id, second.id])]
    assert [call[0][0] for call in summaries.calls] == [sorted([first.id, second.id])]
    by_customer = {row["customer"]["id"]: row for row in rows}
    assert by_customer[first.id]["compliance"] == [{"code": "FASCICOLO_NEAR_LIMIT", "severity": "warning"}]
    assert by_customer[first.id]["customer_credit"] is None
    assert by_customer[second.id]["customer_credit"] == {"state": "overdue", "residual": "27.00", "overdue_days": 3}

    _login(client, R.ROLE_FORKLIFT)
    client.get("/api/v1/weighings/")
    assert len(badges.calls) == len(summaries.calls) == 1  # never computed for the forklift


def test_an_action_on_a_weighing_answers_with_the_staff_fields(office):
    weighing = WeighingFactory(is_validated=False, source="manual")
    response = _post(office, f"/api/v1/weighings/{weighing.id}/validate/")
    assert response.status_code == 200
    body = response.json()
    assert (body["compliance"], body["customer_credit"], body["is_validated"]) == (PROFILE_MISSING, None, True)


@pytest.mark.parametrize("url", ["/api/v1/weighings/", "/api/v1/queue-tickets/?scope=active"])
def test_the_staff_fields_cost_no_query_per_row(office, url):
    def count():
        with CaptureQueriesContext(connection) as queries:
            assert office.get(url).status_code == 200
        return len(queries)

    def row():
        weighing = WeighingFactory()
        QueueTicketFactory(status=Q.STATUS_QUEUED, customer=weighing.customer, weighings=[weighing])

    row()
    one = count()
    for _ in range(19):
        row()
    assert count() == one


def test_the_customer_document_is_on_the_weighing_and_in_its_deletion_snapshot(client):
    admin = _login(client, R.ROLE_ADMIN)
    weighing = WeighingFactory(is_validated=False)
    Weighing.objects.filter(pk=weighing.pk).update(customer_document_number="DDT 12/2026", customer_document_date=date(2026, 11, 14))

    body = client.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert body["customer_document"] == {"number": "DDT 12/2026", "date": "2026-11-14"}

    lifecycle.delete(weighing.pk, actor=admin.user)
    event = AuditEvent.objects.get(event_type="weighing.deleted")
    assert (event.payload["customer_document_number"], event.payload["customer_document_date"]) == ("DDT 12/2026", "2026-11-14")


# --- the staff group --------------------------------------------------------------------------


@pytest.fixture
def sent(monkeypatch):
    """Every event sent to a socket group, from realtime and from the signals: (group, payload)."""
    events = []

    def fake_async_to_sync(send):
        return lambda group, message: events.append((group, message["payload"]))

    monkeypatch.setattr(realtime, "async_to_sync", fake_async_to_sync)
    monkeypatch.setattr(signals, "_publish", lambda group, payload: events.append((group, payload)))
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
    return events


def test_queue_operations_publish_nothing_to_the_staff_group(tablet, sent, django_capture_on_commit_callbacks):
    _capacity(2)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer)
    with django_capture_on_commit_callbacks(execute=True):
        created = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})
        ticket_id = created.json()["id"]
        ticket = QueueTicket.objects.get(pk=ticket_id)
        assert _status(tablet, ticket, "milling").status_code == 200
        assert _status(tablet, ticket, "completed", oil_liters="41.25").status_code == 200
        assert _status(tablet, ticket, "collected").status_code == 200
    assert weighing.id in QueueTicket.objects.get(pk=ticket_id).weighings.values_list("id", flat=True)
    assert sent, "the queue still publishes on its own groups"
    # wave F (ADM-4): the completion's SIAN draft is announced to the office, ids only
    staff = [payload for group, payload in sent if group == "staff"]
    assert all(payload["event"] == "sian.updated" and set(payload) <= {"event", "operation_ids", "actor_id"} for payload in staff)
    assert {group for group, _payload in sent if group != "staff"} <= {"operations", "customers"}


def test_staff_alerts_publish_after_the_commit_ids_and_counts_only(sent, django_capture_on_commit_callbacks, monkeypatch):
    def no_push(payload):
        raise AssertionError("the staff events are not pushed")

    monkeypatch.setattr("oilmill.push_notifications.send_push_event", no_push)
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        staff_alerts.publish("credit.overdue", count=3, full_name="Mario Rossi", residual="27.00")
        staff_alerts.publish("oil_correction.requested", id=5, batch_id=8, ticket_id=13)
        assert sent == []  # not before the commit
    assert len(callbacks) == 2
    assert sent == [
        ("staff", {"event": "credit.overdue", "count": 3}),
        ("staff", {"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13}),
    ]


def test_a_redis_outage_never_reaches_the_caller(django_capture_on_commit_callbacks, monkeypatch):
    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish("payment.recorded", id=1, customer_id=2)


ORIGIN = (b"origin", b"http://localhost:5176")


def _session_header(user):
    client = Client()
    client.force_login(user)
    return (b"cookie", f"sessionid={client.cookies['sessionid'].value}".encode())


def _application():
    from config.asgi import application

    return application


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("role", [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE])
def test_the_staff_socket_receives_the_staff_events(role):
    cookie = _session_header(UserFactory(role=role))

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/staff/", headers=[ORIGIN, cookie])
        connected, _ = await communicator.connect()
        assert connected
        assert await communicator.receive_nothing(timeout=0.2)  # still open
        await get_channel_layer().group_send("staff", {"type": "event_message", "payload": {"event": "credit.overdue", "count": 2}})
        assert await communicator.receive_json_from() == {"event": "credit.overdue", "count": 2}
        await communicator.disconnect()

    async_to_sync(scenario)()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None])
def test_the_staff_socket_refuses_everyone_else(role):
    headers = [ORIGIN] if role is None else [ORIGIN, _session_header(UserFactory(role=role))]

    async def scenario():
        communicator = WebsocketCommunicator(_application(), "/ws/staff/", headers=headers)
        await communicator.connect()
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4401 if role is None else 4403}

    async_to_sync(scenario)()


def test_count_is_an_event_key():
    assert "count" in realtime.EVENT_KEYS
    assert realtime.slim_event({"event": "x", "count": 4, "name": "Rossi"}) == {"event": "x", "count": 4}


# --- tasks, view modules, tanks -------------------------------------------------------------------


def test_the_beat_runs_the_scan_and_the_digest_in_the_morning():
    from config import settings as base_settings
    from oilmill import tasks

    schedule = base_settings.CELERY_BEAT_SCHEDULE
    scan, digest = schedule["reconciliation-nightly-scan"], schedule["staff-daily-digest"]
    assert scan["task"] == tasks.nightly_scan.name == "oilmill.services.reconciliation.nightly_scan"
    assert digest["task"] == tasks.daily_digest.name == "oilmill.services.staff_alerts.daily_digest"
    assert (scan["schedule"].hour, scan["schedule"].minute) == ({6}, {45})
    assert (digest["schedule"].hour, digest["schedule"].minute) == ({7}, {30})
    assert base_settings.CELERY_TIMEZONE == "Europe/Rome"
    # placeholders: they run and do nothing
    assert tasks.nightly_scan.apply().get() is None
    assert tasks.daily_digest.apply().get() is None


def test_the_wave_e_view_modules_are_mounted():
    import importlib

    from config import urls

    for module in ("compliance", "stock", "credits", "reconciliation", "reminders", "tanks"):
        assert module in urls.FEATURE_URL_MODULES
        # the owner packages fill them (wave E): a list of routes relative to /api/v1/, tested in
        # each package's own tests
        assert isinstance(importlib.import_module(f"oilmill.views.{module}").urlpatterns, list)
    from oilmill.views import tanks

    registered = {prefix: viewset for prefix, viewset, _basename in urls.router.registry}
    assert registered["storage-tanks"] is tanks.StorageTankViewSet
    assert registered["tank-movements"] is tanks.TankMovementViewSet


def test_the_wave_f_seams_are_neutral_without_data():
    """The SIAN side, a placeholder after wave E, filled by ADM-4 in wave F: on a partita not
    completed there is nothing to detect, register or count."""
    from oilmill.models import SianOperation
    from oilmill.services import reconciliation_sian

    ticket = QueueTicketFactory()
    assert (reconciliation_sian.AVAILABLE, reconciliation_sian.detect([ticket]), reconciliation_sian.oil_registered([ticket.id])) == (
        True, [], {})
    assert (sian_hooks.AVAILABLE, sian_hooks.due_counts(date(2026, 11, 18))) == (True, {"due_soon": 0, "overdue": 0})
    assert sian_hooks.on_milling_completed(MillingBatchFactory(ticket=ticket), actor=None) is None
    assert not SianOperation.objects.exists()  # no oil, no draft


def test_the_filled_seams_answer_neutral_values_without_data():
    """The seams the wave E packages filled keep their contract on an empty case: nothing to
    block, badge, warn or count (reconciliation, compliance, credits, stock)."""
    from oilmill.services import reconciliation

    ticket = QueueTicketFactory()
    assert reconciliation.refresh(ticket=ticket) is None
    assert reconciliation.delivery_blockers(ticket) == []  # no block_delivery policy
    assert reconciliation.count_open(older_than_days=3) == 0
    assert compliance.oil_edit_allowed(None) == (True, "")
    assert compliance.badges([]) == {} and credits.summaries([]) == {}
    assert credits.summaries([ticket.customer_id]) == {}  # no credit, no residual
    assert compliance.advisories_for_oil_transfer(None, kind="molenda") == []
    with pytest.raises(ValueError):
        compliance.advisories_for_oil_transfer(None, kind="gift")
    assert credits.pickup_warnings(ticket, user=None) == []
    assert stock.balance() == D("0.00")
    with pytest.raises(stock.StockError) as refused:  # move() is real: a tank is required
        stock.move(kind="loss", tank=None, owner=None, kg=D("1.00"), actor=None)
    assert (refused.value.status, refused.value.code) == (400, "invalid_tank")


def test_the_tanks_api_reads_a_legacy_movement_with_its_signed_liters_and_never_edits_it(office):
    """The generic movements API is read-only since ADM-2 (405 ``movement_immutable``): an old
    adjustment, as migration 0064 left it (direction −1, litres and kg ≥ 0), reads with its sign."""
    tank = StorageTankFactory(capacity_liters=D("500.00"))
    movement = TankMovementFactory(storage_tank=tank, movement_type="adjustment", liters=D("5.00"), direction=-1, kg=D("4.58"))
    assert office.get(f"/api/v1/storage-tanks/{tank.id}/").json()["current_liters"] == "-5.00"
    body = office.get(f"/api/v1/tank-movements/{movement.id}/").json()
    assert (body["kind"], body["liters"], body["signed_liters"], body["signed_kg"]) == ("legacy", "5.00", "-5.00", "-4.58")

    changed = office.patch(f"/api/v1/tank-movements/{movement.id}/", json.dumps({"liters": "3.00"}), content_type="application/json")
    assert (changed.status_code, changed.json()["code"]) == (405, "movement_immutable")
    movement.refresh_from_db()
    assert (movement.direction, movement.liters, movement.kg) == (-1, D("5.00"), D("4.58"))
    assert not AuditEvent.objects.filter(event_type="tank_movement.updated").exists()


def test_a_movement_of_a_milling_gets_its_owner_partita_and_the_batch_density(tablet):
    """The T0B load of a completion (services.stock, the only writer): the customer owns it, it
    names the partita, and kg and density are the batch's (0.9200, not the configured one)."""
    tank = StorageTankFactory(capacity_liters=D("500.00"))
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=ticket, oil_density_kg_per_l=D("0.9200"))
    with_batch_density = MillingBatch.objects.filter(ticket=ticket)
    with_batch_density.update(oil_liters=D("41.25"), oil_kg=None, oil_measured_unit="l")

    response = _status(tablet, ticket, "completed", destination="t0b", tank_id=tank.id)

    assert response.status_code == 200, response.content
    movement = TankMovement.objects.get(ticket=ticket)
    assert (movement.kind, movement.owner_id, movement.ticket_id, movement.milling_batch_id) == (
        "milling_load", ticket.customer_id, ticket.id, with_batch_density.get().id)
    assert (movement.kg, movement.liters, movement.density_kg_per_l) == (D("37.95"), D("41.25"), D("0.9200"))
