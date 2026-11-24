"""ADM-1 correction of the measured oil (docs/specs/amministrazione-sian-pacchetti.md §3.3
"Correzione dell'olio misurato", ADM1-P13…P16): the free edit stops at the lock, afterwards
the oil changes only by a correction with a reason, applied at once or after a second approval
(four eyes) above the threshold, through the batch's own density, with the audit, the stock and
SIAN hooks and the history. Time fixed in Europe/Rome; kg and litres compared as strings."""

import importlib
import json
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    MillingBatch,
    OilCorrection,
    QueueTicket,
    TankMovement,
    UserProfile,
)
from oilmill.services import compliance, reconciliation, sian_hooks, stock
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    MillingBatchFactory,
    OilSettlementFactory,
    QueueTicketFactory,
    StorageTankFactory,
    TankMovementFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
D = Decimal
Q = QueueTicket
R = UserProfile
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
REASON = "Rilettura del contatore della centrifuga"
NAME = "Anna Bianchi"


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    SEED.seed_thresholds(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)


class Spy:
    def __init__(self):
        self.calls = []

    def __call__(self, *args, **kwargs):
        self.calls.append((args, kwargs))


@pytest.fixture
def hooks(monkeypatch):
    spies = {"stock": Spy(), "sian": Spy(), "reconciliation": Spy(), "staff": Spy()}
    monkeypatch.setattr(stock, "on_oil_corrected", spies["stock"])
    monkeypatch.setattr(sian_hooks, "on_oil_corrected", spies["sian"])
    monkeypatch.setattr(reconciliation, "refresh", spies["reconciliation"])
    monkeypatch.setattr(compliance.staff_alerts, "publish", spies["staff"])
    return spies


def login(role, client=None):
    client = client or Client()
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def milling(status=Q.STATUS_COMPLETED, liters="41.25", kg="37.79", olives="275.00"):
    """A milling measured in litres: 41.25 L at 0.9160 = 37.79 kg."""
    customer = CustomerFactory(full_name=NAME, first_name="Anna", last_name="Bianchi", tax_code="BNCNNA75C41A662K")
    ticket = QueueTicketFactory(customer=customer, status=status, olives_kg=D(olives))
    return MillingBatchFactory(ticket=ticket, completed_at=NOW, oil_liters=D(liters), oil_kg=D(kg),
                               oil_density_kg_per_l=D("0.9160"), oil_measured_unit="l")


def correct(client, batch, **body):
    return post(client, f"/api/v1/milling-batches/{batch.id}/oil-corrections/", {"reason": REASON, **body})


def oil(batch):
    batch.refresh_from_db()
    return (str(batch.oil_liters), str(batch.oil_kg), batch.oil_measured_unit, str(batch.oil_density_kg_per_l))


# --- ADM1-P13 immediate correction ------------------------------------------------------------


def test_p13_a_small_correction_is_applied_at_once_with_the_batch_density(hooks):
    admin = login(R.ROLE_ADMIN)
    batch = milling()
    config = AppConfiguration.get_current()
    config.oil_density_kg_per_l = D("0.9200")  # changed after the milling: the batch keeps its own
    config.save()
    before_total = compliance.evaluate(batch.ticket.customer_id).total_kg

    response = correct(admin, batch, oil_liters="40.65")

    assert response.status_code == 201
    body = response.json()
    assert (body["applied"], body["warnings"]) == (True, [])
    correction = body["correction"]
    assert {key: correction[key] for key in ("status", "before_liters", "before_kg", "before_unit", "after_liters", "after_kg",
                                             "measured_unit", "density", "deviation_percent", "requires_second_approval",
                                             "reason", "requested_by_username", "decided_by_username")} == {
        "status": "applied", "before_liters": "41.25", "before_kg": "37.79", "before_unit": "l", "after_liters": "40.65",
        "after_kg": "37.24", "measured_unit": "l", "density": "0.9160", "deviation_percent": "1.46",
        "requires_second_approval": False, "reason": REASON, "requested_by_username": admin.user.username,
        "decided_by_username": admin.user.username,
    }
    assert oil(batch) == ("40.65", "37.24", "l", "0.9160")
    event = AuditEvent.objects.get(event_type="milling.oil_corrected")
    assert event.actor == admin.user
    assert event.payload == {"batch_id": batch.id, "ticket_id": batch.ticket_id, "correction_id": correction["id"],
                             "deviation_percent": "1.46", "reason": REASON}
    assert (event.before["oil_liters"], event.before["oil_kg"], event.after["oil_liters"], event.after["oil_kg"]) == (
        "41.25", "37.79", "40.65", "37.24")
    assert AuditEvent.objects.filter(event_type="oil_correction.requested").count() == 1
    assert NAME not in json.dumps([e.payload for e in AuditEvent.objects.all()])
    assert compliance.evaluate(batch.ticket.customer_id).total_kg == before_total - D("0.55")
    assert len(hooks["stock"].calls) == len(hooks["sian"].calls) == len(hooks["reconciliation"].calls) == 1
    (args, kwargs), = hooks["stock"].calls
    assert (args[0].pk, args[1].pk, kwargs) == (batch.pk, correction["id"], {"actor": admin.user})
    assert hooks["reconciliation"].calls[0][1]["ticket"].pk == batch.ticket_id
    # the author goes with the event (actor_id: the author's own toast and push are skipped)
    assert ("oil_correction.decided", {"actor": admin.user, "id": correction["id"], "status": "applied",
                                       "ticket_id": batch.ticket_id}) in [(args[0], kwargs) for args, kwargs in hooks["staff"].calls]


def test_a_correction_in_kg_on_a_delivered_partita_warns_the_settlement_is_unchanged(hooks):
    admin = login(R.ROLE_ADMIN)
    batch = milling(status=Q.STATUS_COLLECTED)
    OilSettlementFactory(ticket=batch.ticket)
    response = correct(admin, batch, oil_kg="37.50")
    assert response.status_code == 201
    assert response.json()["warnings"] == [{"code": "settlement_unchanged"}]
    assert oil(batch) == ("40.94", "37.50", "kg", "0.9160")


def test_a_stock_refusal_rolls_the_correction_back(monkeypatch):
    def refuse(*args, **kwargs):
        raise stock.StockError(409, "stock_negative", "Giacenza insufficiente.", tank_id=3)

    monkeypatch.setattr(stock, "on_oil_corrected", refuse)
    admin = login(R.ROLE_ADMIN)
    batch = milling()
    response = correct(admin, batch, oil_liters="40.65")
    assert (response.status_code, response.json()["code"]) == (409, "stock_negative")
    assert oil(batch)[0] == "41.25" and not OilCorrection.objects.exists()
    assert not AuditEvent.objects.filter(event_type__in=["milling.oil_corrected", "oil_correction.requested"]).exists()


# --- ADM1-P14 four eyes ----------------------------------------------------------------------------


def test_p14_a_correction_above_the_threshold_waits_for_another_user(hooks):
    first = login(R.ROLE_ADMIN)
    batch = milling(status=Q.STATUS_COLLECTED)
    OilSettlementFactory(ticket=batch.ticket)

    response = correct(first, batch, oil_liters="39.80")
    assert response.status_code == 201
    body = response.json()
    assert body["applied"] is False
    correction = body["correction"]
    assert (correction["status"], correction["after_kg"], correction["deviation_percent"], correction["requires_second_approval"]) == (
        "pending", "36.46", "3.52", True)
    assert (correction["can_approve"], correction["can_cancel"]) == (False, True)
    assert oil(batch)[0] == "41.25" and hooks["stock"].calls == []
    assert ("oil_correction.requested", {"actor": first.user, "id": correction["id"], "batch_id": batch.id,
                                         "ticket_id": batch.ticket_id}) in [(args[0], kwargs) for args, kwargs in hooks["staff"].calls]

    same = post(first, f"/api/v1/oil-corrections/{correction['id']}/approve/")
    assert (same.status_code, same.json()["code"]) == (409, "four_eyes_same_user")

    second = login(R.ROLE_SUPERUSER)
    listed = second.get("/api/v1/oil-corrections/?status=pending").json()["results"]
    assert [(item["id"], item["can_approve"], item["can_cancel"]) for item in listed] == [(correction["id"], True, True)]
    approved = post(second, f"/api/v1/oil-corrections/{correction['id']}/approve/")
    assert approved.status_code == 200
    assert approved.json()["correction"]["status"] == "applied"
    assert approved.json()["warnings"] == [{"code": "settlement_unchanged"}]
    stored = OilCorrection.objects.get(pk=correction["id"])
    assert (stored.decided_by, stored.requested_by) == (second.user, first.user)
    assert oil(batch) == ("39.80", "36.46", "l", "0.9160")
    assert AuditEvent.objects.get(event_type="oil_correction.approved").actor == second.user
    assert AuditEvent.objects.get(event_type="milling.oil_corrected").actor == second.user
    assert len(hooks["stock"].calls) == 1

    # afterwards the operator's free edit of a delivered partita is locked
    patched = login(R.ROLE_TABLET).patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "41.00"}),
                                         content_type="application/json")
    assert (patched.status_code, patched.json()["code"]) == (409, "oil_locked")
    assert post(second, f"/api/v1/oil-corrections/{correction['id']}/approve/").json()["code"] == "correction_not_pending"


def test_with_threshold_zero_every_correction_needs_the_second_approval_and_none_never():
    AdminPolicyFactory(oil_correction_four_eyes_percent=D("0.00"))
    admin = login(R.ROLE_ADMIN)
    assert correct(admin, milling(), oil_liters="41.24").json()["applied"] is False
    AdminPolicyFactory(oil_correction_four_eyes_percent=None)
    assert correct(admin, milling(), oil_liters="20.00").json()["applied"] is True


def test_a_pending_correction_locks_the_free_edit_and_the_reopening(hooks):
    admin = login(R.ROLE_ADMIN)
    batch = milling()
    correct(admin, batch, oil_liters="39.80")
    tablet = login(R.ROLE_TABLET)
    patched = tablet.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "41.00"}),
                           content_type="application/json")
    assert (patched.status_code, patched.json()["code"]) == (409, "correction_pending")
    reopened = post(tablet, f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "milling"})
    assert (reopened.status_code, reopened.json()["code"]) == (409, "correction_pending")


def test_reject_and_cancel(hooks):
    requester = login(R.ROLE_ADMIN)
    batch = milling()
    pending = correct(requester, batch, oil_liters="39.80").json()["correction"]
    other = login(R.ROLE_ADMIN)
    assert post(other, f"/api/v1/oil-corrections/{pending['id']}/reject/", {"reason": "breve"}).json()["code"] == "reason_required"
    assert post(requester, f"/api/v1/oil-corrections/{pending['id']}/reject/", {"reason": REASON}).json()["code"] == "four_eyes_same_user"
    rejected = post(other, f"/api/v1/oil-corrections/{pending['id']}/reject/", {"reason": "Misura confermata dal capoturno"})
    assert rejected.status_code == 200
    stored = OilCorrection.objects.get(pk=pending["id"])
    assert (stored.status, stored.decided_by, stored.decision_note) == ("rejected", other.user, "Misura confermata dal capoturno")
    assert oil(batch)[0] == "41.25"

    again = correct(requester, batch, oil_liters="39.80").json()["correction"]
    office = login(R.ROLE_OFFICE)
    refused = post(office, f"/api/v1/oil-corrections/{again['id']}/cancel/")
    assert (refused.status_code, refused.json()["code"]) == (403, "not_requester")
    cancelled = post(requester, f"/api/v1/oil-corrections/{again['id']}/cancel/")
    assert cancelled.status_code == 200 and cancelled.json()["correction"]["status"] == "cancelled"
    stored = OilCorrection.objects.get(pk=again["id"])
    assert (stored.status, stored.decided_by) == ("cancelled", None)
    assert AuditEvent.objects.get(event_type="oil_correction.cancelled").actor == requester.user
    third = correct(requester, batch, oil_liters="39.80").json()["correction"]
    assert post(other, f"/api/v1/oil-corrections/{third['id']}/cancel/").status_code == 200  # an administrator
    assert list(OilCorrection.objects.filter(batch=batch).values_list("status", flat=True).order_by("id")) == [
        "rejected", "cancelled", "cancelled"]  # never deleted: the history stays


def test_a_stale_correction_is_not_approved(hooks):
    batch = milling()
    pending = correct(login(R.ROLE_ADMIN), batch, oil_liters="39.80").json()["correction"]
    MillingBatch.objects.filter(pk=batch.pk).update(oil_liters=D("41.00"), oil_kg=D("37.56"))
    response = post(login(R.ROLE_SUPERUSER), f"/api/v1/oil-corrections/{pending['id']}/approve/")
    assert (response.status_code, response.json()["code"]) == (409, "correction_stale")


# --- ADM1-P15 errors -------------------------------------------------------------------------------


def test_p15_the_errors_of_a_request(hooks):
    admin = login(R.ROLE_ADMIN)
    batch = milling()
    url = f"/api/v1/milling-batches/{batch.id}/oil-corrections/"
    assert post(admin, url, {"oil_liters": "40.00"}).json()["code"] == "reason_required"
    assert post(admin, url, {"oil_liters": "40.00", "reason": "corto"}).json()["code"] == "reason_required"
    assert post(admin, url, {"oil_liters": "40.00", "reason": "x" * 301}).status_code == 400
    assert post(admin, url, {"oil_liters": "41.25", "reason": REASON}).json()["code"] == "same_value"
    assert post(admin, url, {"oil_liters": "0", "reason": REASON}).json()["code"] == "invalid_oil"
    assert post(admin, url, {"oil_liters": "40", "oil_kg": "37", "reason": REASON}).json()["code"] == "invalid_oil"
    assert post(admin, url, {"reason": REASON}).json()["code"] == "invalid_oil"
    assert post(admin, url, {"oil_liters": "39.80", "reason": REASON}).status_code == 201
    second = post(admin, url, {"oil_liters": "39.00", "reason": REASON})
    assert (second.status_code, second.json()["code"]) == (409, "correction_pending")
    queued = MillingBatchFactory(ticket=QueueTicketFactory(status=Q.STATUS_MILLING), oil_liters=D("10.00"))
    refused = correct(admin, queued, oil_liters="9.00")
    assert (refused.status_code, refused.json()["code"]) == (409, "correction_not_allowed")
    no_oil = MillingBatchFactory(ticket=QueueTicketFactory(status=Q.STATUS_COMPLETED), completed_at=NOW)
    assert correct(admin, no_oil, oil_liters="9.00").json()["code"] == "correction_not_allowed"
    assert post(admin, "/api/v1/milling-batches/999999/oil-corrections/", {"oil_liters": "9", "reason": REASON}).status_code == 404


def test_p15_the_roles_of_the_policy(hooks):
    office = login(R.ROLE_OFFICE)
    assert correct(office, milling(), oil_liters="41.00").status_code == 403
    AdminPolicyFactory(oil_correction_roles=AdminPolicy.ROLES_STAFF)
    assert correct(office, milling(), oil_liters="41.00").status_code == 201


@pytest.mark.parametrize(("role", "expected"), [
    (R.ROLE_SUPERUSER, 201), (R.ROLE_ADMIN, 201), (R.ROLE_OFFICE, 403), (R.ROLE_TABLET, 403), (R.ROLE_FORKLIFT, 403),
    (R.ROLE_VIEWER, 403), (None, 403),
])
def test_the_role_matrix_of_a_request_and_of_the_list(role, expected, hooks):
    client = login(role) if role else Client()
    assert correct(client, milling(), oil_liters="41.00").status_code == expected
    listed = client.get("/api/v1/oil-corrections/").status_code
    assert listed == (200 if role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE) else 403)


def test_the_list_filters_and_costs_no_query_per_row(hooks):
    admin = login(R.ROLE_ADMIN)
    first = milling()
    correct(admin, first, oil_liters="41.00")

    def count(url):
        with CaptureQueriesContext(connection) as queries:
            assert admin.get(url).status_code == 200
        return len(queries)

    one = count("/api/v1/oil-corrections/")
    for _ in range(19):
        correct(admin, milling(), oil_liters="39.80")
    assert count("/api/v1/oil-corrections/") == one
    assert admin.get("/api/v1/oil-corrections/").json()["count"] == 20
    assert [item["batch_id"] for item in admin.get(f"/api/v1/oil-corrections/?batch_id={first.id}").json()["results"]] == [first.id]
    assert admin.get(f"/api/v1/oil-corrections/?ticket_id={first.ticket_id}").json()["count"] == 1
    assert admin.get("/api/v1/oil-corrections/?status=pending").json()["count"] == 19
    assert admin.get("/api/v1/oil-corrections/?status=nope").status_code == 400


# --- ADM1-P16 the oil lock -------------------------------------------------------------------------


def _patch(batch, liters="40.00"):
    return login(R.ROLE_TABLET).patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": liters}),
                                      content_type="application/json")


def test_p16_with_delivery_the_oil_is_editable_until_the_delivery():
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    batch = milling()
    assert _patch(batch).status_code == 200
    OilSettlementFactory(ticket=QueueTicketFactory(status=Q.STATUS_COLLECTED))  # another partita: no effect
    assert _patch(batch, "40.50").status_code == 200
    QueueTicket.objects.filter(pk=batch.ticket_id).update(status=Q.STATUS_COLLECTED)
    OilSettlementFactory(ticket=batch.ticket)
    response = _patch(batch, "39.00")
    assert (response.status_code, response.json()["code"]) == (409, "oil_locked")


def test_p16_a_collected_partita_without_a_delivery_is_locked_too():
    batch = milling(status=Q.STATUS_COLLECTED)
    response = _patch(batch)
    assert (response.status_code, response.json()["code"]) == (409, "oil_locked")
    assert correct(login(R.ROLE_ADMIN), batch, oil_liters="40.00").status_code == 201  # the formal way stays open


def test_p16_with_completion_the_oil_is_locked_at_the_completion():
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_COMPLETION)
    batch = milling()
    response = _patch(batch)
    assert (response.status_code, response.json()["code"]) == (409, "oil_locked")
    reopened = post(login(R.ROLE_TABLET), f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "milling"})
    assert (reopened.status_code, reopened.json()["code"]) == (409, "oil_locked")
    assert QueueTicket.objects.get(pk=batch.ticket_id).status == Q.STATUS_COMPLETED
    in_milling = milling(status=Q.STATUS_MILLING)
    assert _patch(in_milling).status_code == 200  # before the completion the operator still records it


def test_p16_the_reopening_of_a_locked_partita_is_refused():
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    config = AppConfiguration.get_current()
    config.milling_capacity = 5
    config.save()
    batch = milling()
    OilSettlementFactory(ticket=QueueTicketFactory(status=Q.STATUS_COLLECTED))
    reopened = post(login(R.ROLE_TABLET), f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "milling"})
    assert reopened.status_code == 200  # completed, no delivery of its own: reopened as before
    other = milling()
    TankMovementFactory(milling_batch=other, kind=TankMovement.KIND_MOLENDA_UNLOAD, direction=-1, kg=D("5.00"),
                        liters=D("5.46"), storage_tank=StorageTankFactory())
    refused = post(login(R.ROLE_TABLET), f"/api/v1/queue-tickets/{other.ticket_id}/set-status/", {"status": "milling"})
    assert (refused.status_code, refused.json()["code"]) == (409, "oil_locked")


def test_the_milling_own_load_and_its_corrections_never_lock_the_oil():
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    batch = milling()
    tank = StorageTankFactory()
    load = TankMovementFactory(milling_batch=batch, storage_tank=tank, kind=TankMovement.KIND_MILLING_LOAD, kg=D("37.79"),
                               liters=D("41.25"), owner=batch.ticket.customer, ticket=batch.ticket)
    TankMovementFactory(milling_batch=batch, storage_tank=tank, kind=TankMovement.KIND_CORRECTION, kg=D("0.55"),
                        liters=D("0.60"), direction=-1)
    assert compliance.oil_edit_allowed(batch) == (True, "")
    moved = TankMovementFactory(milling_batch=batch, storage_tank=tank, kind=TankMovement.KIND_RETURN_BULK, kg=D("10.00"),
                                liters=D("10.92"), direction=-1)
    assert compliance.oil_edit_allowed(batch) == (False, "oil_locked")
    TankMovementFactory(milling_batch=batch, storage_tank=tank, kind=TankMovement.KIND_REVERSAL, kg=D("10.00"),
                        liters=D("10.92"), reverses=moved)
    assert compliance.oil_edit_allowed(batch) == (True, "")  # reversed: the oil is back in the load
    assert load.pk and compliance.oil_edit_allowed(None) == (True, "")


def test_an_older_batch_without_density_is_not_stale_when_the_configuration_changes(hooks):
    batch = milling()
    MillingBatch.objects.filter(pk=batch.pk).update(oil_kg=None, oil_density_kg_per_l=None)  # an older batch: litres only
    pending = correct(login(R.ROLE_ADMIN), batch, oil_liters="39.80").json()["correction"]
    assert (pending["before_kg"], pending["density"]) == ("37.79", "0.9160")
    config = AppConfiguration.get_current()
    config.oil_density_kg_per_l = D("0.9200")
    config.save()
    approved = post(login(R.ROLE_SUPERUSER), f"/api/v1/oil-corrections/{pending['id']}/approve/")
    assert approved.status_code == 200, approved.content
    assert oil(batch) == ("39.80", "36.46", "l", "0.9160")
