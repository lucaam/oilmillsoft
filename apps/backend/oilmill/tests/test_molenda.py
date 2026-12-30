"""F6 + ADM-2: the delivery of the oil and the molenda (fase-2-funzioni-competitor.md §4 F6;
amministrazione-sian-pacchetti.md §4.3, §4.6: ADM2-P01, P02, P09, P10, P13, P14).

The partita of the criteria: 275.00 kg of a non-member (milling 0.20 €/kg = 55.00 €), 41.25 L
= 37.79 kg of oil; the list's molenda at 10 % (3.78 kg) or at 9.00 €/kg (55.00 € → 6.11 kg).

The customers of these tests have their fascicolo ("present" in the current campaign): a
molenda from a producer without one also asks to confirm ADM-1's ``FASCICOLO_NO_SALE``, which
the tests of the confirmation cover on their own (``test_adm1_*``).

The F6 criteria run on T0A partite with the molenda allowed without a tank: since the domain
review (B1) the tank is required by default, which test_stock_policy.py covers."""

import json
import threading
from datetime import timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    Customer,
    CustomerCampaignProfile,
    OilCorrection,
    OilSettlement,
    PartitaCharge,
    PartitaCredit,
    PriceList,
    TankMovement,
)
from oilmill.services import compliance, credits, pricing, reconciliation, sian_hooks, stock
from oilmill.services import queue as queue_service
from oilmill.tests import stock_helpers
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    OilCorrectionFactory,
    UserFactory,
)
from oilmill.tests.stock_helpers import ROLES, D, Q, R, balance, login, post, price_list, tank

pytestmark = pytest.mark.django_db
TM = TankMovement


def producer(fascicolo=CustomerCampaignProfile.FASCICOLO_PRESENT, **fields):
    """A customer with the compliance profile of the current campaign (ADM-1)."""
    customer = CustomerFactory(**fields)
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=fascicolo)
    return customer


def milled(*, customer=None, **options):
    return stock_helpers.milled(customer=customer or producer(), **options)


def t0b(storage_tank, *, customer=None, **options):
    return stock_helpers.t0b(storage_tank, customer=customer or producer(), **options)


@pytest.fixture(autouse=True)
def molenda_without_tank_allowed():
    AdminPolicyFactory(molenda_tank_required=False)


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def listed():
    return price_list()


def _url(ticket, suffix=""):
    return f"/api/v1/queue-tickets/{ticket.id}/delivery/{suffix}"


def _deliver(client, ticket, **body):
    return post(client, _url(ticket), {"payment_mode": "oil", **body})


def _tins(ticket, listed, quantity="2"):
    item = listed.items.get(code="LAT5")
    pricing.add_line(ticket, item.id, quantity, actor=None)


# --- ADM2-P01: F6 on a T0A partita ---------------------------------------------------------------


def test_p01_percent_molenda_covers_the_milling_and_closes_the_partita(office, listed):
    ticket, _batch = milled()
    _tins(ticket, listed)  # 8.00 € in cash
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil"}).json()
    assert (preview["molenda_kg"], preview["oil_returned_kg"], preview["total"], preview["amount_due_cash"]) == (
        "3.78", "34.01", "63.00", "8.00")
    assert [(line["key"], line["covered"]) for line in preview["lines"]][0] == ("auto-0", True)
    assert preview["lines"][1]["covered"] is False and preview["molenda_available"] is True
    assert (preview["oil_kg"], preview["oil_liters"], preview["yield_percent"]) == ("37.79", "41.25", "13.74")

    response = _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    assert response.status_code == 201, response.content
    settlement = response.json()["settlement"]
    assert (settlement["molenda_kg_computed"], settlement["molenda_kg"], settlement["oil_returned_kg"]) == ("3.78", "3.78", "34.01")
    assert (settlement["amount_total"], settlement["amount_settled_in_oil"], settlement["amount_due_cash"]) == ("63.00", "55.00", "8.00")
    assert (settlement["molenda_mode"], settlement["molenda_rate"], settlement["oil_kept_in_stock_kg"]) == ("percent", "10.00", "0.00")
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COLLECTED and ticket.charges_closed_at is not None
    covered = PartitaCharge.objects.get(ticket=ticket, settled_in_oil=True)
    assert covered.amount == D("55.00") and settlement["covered_line_ids"] == [covered.id]
    assert "queue.delivered" in AuditEvent.objects.values_list("event_type", flat=True)
    assert not AuditEvent.objects.get(event_type="queue.delivered").undoable


def test_p01_value_molenda_converts_the_covered_amount(office):
    price_list(mode=PriceList.MOLENDA_VALUE)
    ticket, _batch = milled()
    body = office.get(_url(ticket, "preview/"), {"payment": "oil"}).json()
    assert (body["molenda_kg"], body["covered_amount"], body["amount_due_cash"]) == ("6.11", "55.00", "0.00")


def test_p01_with_the_value_molenda_the_covered_lines_can_be_chosen(office):
    listed = price_list(mode=PriceList.MOLENDA_VALUE)
    ticket, _batch = milled()
    _tins(ticket, listed)
    tin_key = next(line["key"] for line in office.get(_url(ticket, "preview/")).json()["lines"] if line["kind"] == "manual")
    body = office.get(_url(ticket, "preview/"), {"payment": "oil", "covered": tin_key}).json()
    assert (body["covered_amount"], body["amount_due_cash"], body["molenda_kg"], body["covered_selectable"]) == (
        "8.00", "55.00", "0.89", True)
    assert _deliver(office, ticket, covered_line_ids=["nope"]).json()["code"] == "invalid_covered"


@pytest.mark.parametrize("mode", [PriceList.MOLENDA_PERCENT, PriceList.MOLENDA_QUINTAL])
def test_the_percent_or_quintal_molenda_pays_the_milling_lines_and_nothing_else(office, mode):
    listed = price_list(mode=mode)
    PriceList.objects.filter(pk=listed.pk).update(molenda_kg_per_quintal=D("1.50"))
    ticket, _batch = milled()
    _tins(ticket, listed)
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil"}).json()
    keys = {line["kind"]: line["key"] for line in preview["lines"]}
    assert preview["covered_selectable"] is False
    assert [line["key"] for line in preview["lines"] if line["covered"]] == [keys["milling"]]
    for covered in ([keys["manual"]], [keys["milling"], keys["manual"]], []):
        refused = office.get(_url(ticket, "preview/"), {"payment": "oil", "covered": ",".join(covered)})
        assert (refused.status_code, refused.json()["code"], refused.json()["covered_keys"]) == (
            400, "covered_not_selectable", [keys["milling"]]), covered
    refused = _deliver(office, ticket, covered_line_ids=[keys["manual"]], acknowledge=["molenda_without_tank"])
    assert (refused.status_code, refused.json()["code"]) == (400, "covered_not_selectable")
    assert not OilSettlement.objects.filter(ticket=ticket).exists()
    same = office.get(_url(ticket, "preview/"), {"payment": "oil", "covered": keys["milling"]})
    assert same.status_code == 200 and same.json()["amount_due_cash"] == "8.00"


def test_p01_an_override_needs_a_reason_and_stays_within_the_oil(office, listed):
    ticket, _batch = milled()
    assert _deliver(office, ticket, molenda_kg="4.00").json()["code"] == "override_reason_required"
    assert _deliver(office, ticket, molenda_kg="40.00", override_reason="Arrotondamento").json()["code"] == "invalid_molenda"
    assert _deliver(office, ticket, molenda_kg="-1", override_reason="Arrotondamento").json()["code"] == "invalid_molenda"
    response = _deliver(office, ticket, molenda_kg="4.00", override_reason="Arrotondamento concordato", acknowledge=["molenda_without_tank"])
    assert response.status_code == 201
    assert (response.json()["settlement"]["molenda_kg_computed"], response.json()["settlement"]["molenda_kg"]) == ("3.78", "4.00")
    event = AuditEvent.objects.get(event_type="delivery.recorded")
    assert (event.payload["molenda_kg_computed"], event.payload["molenda_kg"], event.payload["override_reason"]) == (
        "3.78", "4.00", "Arrotondamento concordato")
    assert event.actor == office.user


def test_p01_preconditions_of_a_payment_in_oil(office):
    with_oil, _batch = milled()
    assert _deliver(office, with_oil).json()["code"] == "molenda_unavailable"  # no price list at all
    listed = price_list()
    without_oil, _batch = milled(liters=None)
    assert _deliver(office, without_oil).json()["code"] == "oil_required"
    PriceList.objects.filter(pk=listed.pk).update(molenda_mode="")
    response = _deliver(office, with_oil)
    assert (response.status_code, response.json()["code"]) == (400, "molenda_unavailable")
    cash = post(office, _url(without_oil), {"payment_mode": "cash"})
    assert cash.status_code == 201, cash.content
    assert (cash.json()["settlement"]["oil_produced_kg"], cash.json()["settlement"]["oil_returned_kg"]) == (None, None)
    assert cash.json()["settlement"]["amount_due_cash"] == "55.00"
    assert post(office, _url(with_oil), {"payment_mode": "barter"}).json()["code"] == "invalid_payment"


def test_p01_a_second_delivery_or_one_of_a_queued_partita_is_a_conflict(office, listed):
    ticket, _batch = milled()
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201
    again = post(office, _url(ticket), {"payment_mode": "cash"})
    assert (again.status_code, again.json()["code"]) == (409, "already_delivered")
    queued, _batch = milled(status=Q.STATUS_QUEUED)
    refused = post(office, _url(queued), {"payment_mode": "cash"})
    assert (refused.status_code, refused.json()["code"]) == (409, "delivery_not_allowed")


def test_p01_a_collected_partita_without_delivery_gets_one_recorded_only(office, listed):
    ticket, _batch = milled(status=Q.STATUS_COLLECTED)
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COLLECTED and OilSettlement.objects.filter(ticket=ticket).exists()


def test_p01_undo_brings_the_partita_back_and_reopens_the_charges(office, listed):
    ticket, _batch = milled()
    _tins(ticket, listed)
    _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    refused = post(office, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed"})
    assert refused.status_code == 409  # only the delivery's own undo
    response = post(office, _url(ticket, "undo/"))
    assert response.status_code == 200 and response.json()["status"] == "completed"
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and ticket.charges_closed_at is None
    assert not OilSettlement.objects.filter(ticket=ticket).exists()
    assert not PartitaCharge.objects.filter(ticket=ticket, settled_in_oil=True).exists()
    assert PartitaCharge.objects.filter(ticket=ticket, is_automatic=False).count() == 1  # the tins stay
    event = AuditEvent.objects.get(event_type="delivery.undone")
    assert event.before["molenda_kg"] == "3.78" and event.actor == office.user
    assert post(office, _url(ticket, "undo/")).json()["code"] == "no_delivery"


def test_the_undo_leaves_closed_the_charges_closed_before_the_delivery(office, listed):
    ticket, _batch = milled()
    admin = login(Client(), R.ROLE_ADMIN)
    pricing.close(ticket, admin.user)
    _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    response = post(office, _url(ticket, "undo/"))
    assert (response.status_code, response.json()["status"]) == (200, "completed")
    ticket.refresh_from_db()
    assert (ticket.status, ticket.charges_closed_by) == (Q.STATUS_COMPLETED, admin.user)
    assert not AuditEvent.objects.filter(event_type="charges.reopened").exists()
    assert not OilSettlement.objects.filter(ticket=ticket).exists()


@pytest.mark.parametrize("closed_before", [False, True])
def test_the_delivery_says_whether_its_undo_reopens_the_charges(office, listed, closed_before):
    ticket, _batch = milled()
    if closed_before:
        pricing.close(ticket, login(Client(), R.ROLE_ADMIN).user)
    _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    assert office.get(_url(ticket)).json().get("charges_closed_by_delivery") is (not closed_before)
    undone = post(office, _url(ticket, "undo/"))
    assert (undone.status_code, undone.json().get("charges_reopened")) == (200, not closed_before)


@pytest.mark.parametrize(("history", "closed"), [
    ("closed_before_the_delivery", True),  # they stay closed
    ("reopened_by_an_admin", False),  # a device may still show them closed: the delivery closes them, its undo reopens them
])
def test_the_undo_says_whether_the_charges_are_closed_after_it(office, listed, history, closed):
    ticket, _batch = milled()
    admin = login(Client(), R.ROLE_ADMIN).user
    pricing.close(ticket, admin)
    if history == "reopened_by_an_admin":
        pricing.reopen(ticket, admin)
    _deliver(office, ticket, acknowledge=["molenda_without_tank"])

    undone = post(office, _url(ticket, "undo/"))

    assert (undone.status_code, undone.json().get("charges_closed")) == (200, closed)
    ticket.refresh_from_db()
    assert (ticket.charges_closed_at is not None) is closed


def test_p01_the_molenda_into_a_tank_is_kg_over_the_batch_density_within_the_capacity(office, listed):
    storage = tank(capacity_liters=D("4.00"))
    ticket, _batch = milled()
    refused = _deliver(office, ticket, tank_id=storage.id)
    assert (refused.status_code, refused.json()["code"]) == (409, "tank_capacity_exceeded")
    assert not OilSettlement.objects.exists()
    bigger = tank()
    response = _deliver(office, ticket, tank_id=bigger.id)
    assert response.status_code == 201, response.content
    (movement,) = response.json()["movements"]
    assert (movement["kind"], movement["owner"], movement["kg"], movement["liters"]) == ("molenda_load", None, "3.78", "4.13")
    assert response.json()["settlement"]["tank_movement_id"] == movement["id"]
    assert balance(bigger, None) == "3.78"


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p01_the_delivery_is_for_the_office(client, listed, role):
    ticket, _batch = milled()
    login(client, role)
    allowed = role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)
    assert client.get(_url(ticket, "preview/")).status_code == (200 if allowed else 403)
    assert post(client, _url(ticket), {"payment_mode": "cash"}).status_code == (201 if allowed else 403)
    assert client.get(_url(ticket)).status_code == (200 if allowed else 403)
    assert post(client, _url(ticket, "undo/")).status_code == (200 if allowed else 403)


@pytest.mark.django_db(transaction=True)
def test_p01_of_two_simultaneous_deliveries_only_one_is_recorded(listed):
    ticket, _batch = milled()
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def deliver(user):
        close_old_connections()
        try:
            client = Client()
            client.force_login(user)
            barrier.wait()
            results.append(post(client, _url(ticket), {"payment_mode": "cash"}).status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=deliver, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert OilSettlement.objects.count() == 1


def test_an_idempotent_delivery_is_recorded_once_without_the_notes_stored(office, listed):
    from oilmill.models import IdempotencyKey

    ticket, _batch = milled()
    key = {"HTTP_IDEMPOTENCY_KEY": "9b2f8c1e-3a4d-4f6b-8c7d-2e1f0a9b8c7d"}
    body = {"payment_mode": "cash", "notes": "Ritira la figlia Giuseppina"}
    first, second = post(office, _url(ticket), body, **key), post(office, _url(ticket), body, **key)
    assert (first.status_code, second.status_code) == (201, 201)
    assert OilSettlement.objects.count() == 1
    assert "Giuseppina" not in json.dumps(IdempotencyKey.objects.get().response_body)


# --- ADM2-P02: the undo reverses, never deletes ---------------------------------------------------


def test_p02_undo_of_a_t0a_delivery_with_the_molenda_in_a_tank_adds_a_reversal(office, listed):
    storage = tank()
    ticket, _batch = milled()
    load = TM.objects.get(pk=_deliver(office, ticket, tank_id=storage.id).json()["movements"][0]["id"])
    assert (TM.objects.count(), balance(storage, None)) == (1, "3.78")
    assert post(office, _url(ticket, "undo/")).status_code == 200
    assert TM.objects.count() == 2
    load.refresh_from_db()
    assert (load.settlement_id, load.ticket_id) == (None, ticket.id)
    reversal = TM.objects.get(kind="reversal")
    assert (reversal.reverses_id, reversal.reason) == (load.id, "Annullamento consegna")
    assert balance(storage, None) == "0.00"
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED


def test_p02_payments_on_the_credit_keep_the_delivery(office, listed, monkeypatch):
    storage = tank()
    ticket, _batch = milled()
    _deliver(office, ticket, tank_id=storage.id)

    def refuse(ticket, *, actor):
        raise credits.CreditError(409, "credit_has_payments", "Il credito ha incassi imputati.")

    monkeypatch.setattr(credits, "on_delivery_undone", refuse)
    response = post(office, _url(ticket, "undo/"))
    assert (response.status_code, response.json()["code"]) == (409, "credit_has_payments")
    assert OilSettlement.objects.filter(ticket=ticket).exists() and TM.objects.count() == 1


def test_the_hooks_of_a_delivery_and_its_undo(office, listed, monkeypatch):
    calls = []
    monkeypatch.setattr(credits, "on_delivered", lambda settlement, *, actor: calls.append("credits.on_delivered"))
    monkeypatch.setattr(credits, "on_delivery_undone", lambda ticket, *, actor: calls.append("credits.on_delivery_undone"))
    monkeypatch.setattr(sian_hooks, "on_delivery", lambda settlement, *, actor: calls.append("sian.on_delivery"))
    monkeypatch.setattr(sian_hooks, "on_delivery_undone", lambda ticket, *, actor: calls.append("sian.on_delivery_undone"))
    monkeypatch.setattr(reconciliation, "refresh", lambda **subject: calls.append("reconciliation.refresh"))
    # the credits' hooks of pricing and of the queue (no credit exists with on_delivered mocked:
    # the real ones would open and cancel a provisional one, refreshing the reconciliation too)
    for hook in ("on_amount_changed", "on_collected", "on_pickup_undone"):
        monkeypatch.setattr(credits, hook, lambda ticket, *, actor: None)
    ticket, _batch = milled()
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201
    assert post(office, _url(ticket, "undo/")).status_code == 200
    assert calls == ["credits.on_delivered", "sian.on_delivery", "reconciliation.refresh",
                     "credits.on_delivery_undone", "sian.on_delivery_undone", "reconciliation.refresh"]


# --- ADM2-P09, P10: a T0B partita --------------------------------------------------------------------


def test_p09_a_t0b_delivery_moves_the_molenda_to_the_mill_and_keeps_the_rest_in_deposit(office, listed):
    storage = tank(sian_code="S1")
    ticket, _batch = t0b(storage)
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil", "withdraw_kg": "10.00"}).json()
    assert (preview["sian_mode"], preview["storage_tank"]["sian_code"], preview["oil_kept_in_stock_kg"]) == ("t0b", "S1", "24.01")
    assert {"code": "tank_multiple_owners", "severity": "info", "tank_id": storage.id, "count": 2} in preview["warnings"]
    assert office.get(_url(ticket, "preview/"), {"payment": "oil"}).json()["withdraw_kg"] == "34.01"

    too_much = _deliver(office, ticket, withdraw_kg="40.00")
    assert (too_much.status_code, too_much.json()["code"]) == (400, "invalid_withdrawal")
    response = _deliver(office, ticket, withdraw_kg="10.00")
    assert response.status_code == 201, response.content
    kinds = [(movement["kind"], movement["owner"]["customer_id"] if movement["owner"] else None, movement["kg"])
             for movement in response.json()["movements"]]
    assert kinds == [("molenda_unload", ticket.customer_id, "3.78"), ("return_bulk", ticket.customer_id, "10.00"), ("molenda_load", None, "3.78")]
    settlement = response.json()["settlement"]
    assert (settlement["oil_returned_kg"], settlement["oil_kept_in_stock_kg"]) == ("10.00", "24.01")
    assert (balance(storage, ticket.customer), balance(storage, None)) == ("24.01", "3.78")
    assert all(TM.objects.get(pk=movement["id"]).settlement_id == settlement["id"] for movement in response.json()["movements"])


def test_p09_the_withdrawal_takes_from_the_deposit_of_earlier_partite_too(office, listed):
    storage = tank()
    earlier, _batch = t0b(storage)
    ticket, _batch = t0b(storage, customer=earlier.customer)
    response = post(office, _url(ticket), {"payment_mode": "cash", "withdraw_kg": "37.79"})
    assert response.status_code == 201
    assert balance(storage, ticket.customer) == "37.79"  # the earlier partita's oil is still there


def test_p10_the_undo_fails_when_the_mill_already_used_its_molenda(office, listed):
    storage = tank()
    ticket, _batch = t0b(storage)
    _deliver(office, ticket, withdraw_kg="10.00")
    stock._move(kind=TM.KIND_TRANSFER_OUT, tank=storage, owner=None, kg=D("3.78"), actor=None, reason="Molenda venduta")
    response = post(office, _url(ticket, "undo/"))
    assert (response.status_code, response.json()["code"]) == (409, "stock_negative")
    assert OilSettlement.objects.filter(ticket=ticket).exists()
    assert not TM.objects.filter(kind="reversal").exists()


def test_the_undo_is_refused_while_the_withdrawal_is_in_an_issued_ddt(office, listed):
    from oilmill.tests.bottling_helpers import ddt, mill_data

    mill_data()
    storage = tank()
    ticket, _batch = t0b(storage)
    _deliver(office, ticket, withdraw_kg="10.00")
    withdrawal = TM.objects.get(kind=TM.KIND_RETURN_BULK, ticket=ticket)
    note, _warnings, _closed = ddt(ticket.customer, [withdrawal])

    response = post(office, _url(ticket, "undo/"))
    assert response.status_code == 409, response.content
    body = response.json()
    assert (body["code"], body["movement_id"], body["note_id"]) == ("movement_in_ddt", withdrawal.id, note.id)
    assert OilSettlement.objects.filter(ticket=ticket).exists()
    assert not TM.objects.filter(kind=TM.KIND_REVERSAL).exists()
    assert not AuditEvent.objects.filter(event_type="delivery.undone").exists()


def test_p10_the_undo_of_a_t0b_delivery_gives_the_customer_its_oil_back(office, listed):
    storage = tank()
    ticket, _batch = t0b(storage)
    _deliver(office, ticket, withdraw_kg="10.00")
    assert post(office, _url(ticket, "undo/")).status_code == 200
    assert (balance(storage, ticket.customer), balance(storage, None)) == ("37.79", "0.00")
    assert TM.objects.filter(kind="reversal").count() == 3


def test_with_the_block_policy_the_molenda_of_a_t0b_partita_needs_a_tank_of_its_own(office, listed):
    AdminPolicyFactory(multi_owner_tank_policy="block")
    storage = tank()
    ticket, _batch = t0b(storage)
    # the customer keeps 24.01 kg there: the mill's molenda would be a second owner
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil", "withdraw_kg": "10.00"})
    assert (preview.status_code, preview.json()["code"]) == (409, "tank_multiple_owners")
    refused = _deliver(office, ticket, withdraw_kg="10.00")
    assert (refused.status_code, refused.json()["code"]) == (409, "tank_multiple_owners")
    assert not OilSettlement.objects.exists()
    # into a tank of the mill it goes
    mill = tank()
    done = _deliver(office, ticket, withdraw_kg="10.00", tank_id=mill.id)
    assert done.status_code == 201, done.content
    assert (balance(storage, ticket.customer), balance(mill, None)) == ("24.01", "3.78")


def test_with_the_block_policy_a_customer_taking_everything_leaves_the_tank_to_the_mill(office, listed):
    AdminPolicyFactory(multi_owner_tank_policy="block")
    storage = tank()
    ticket, _batch = t0b(storage)
    response = _deliver(office, ticket)  # withdraws oil − molenda: 34.01
    assert response.status_code == 201, response.content
    assert (balance(storage, ticket.customer), balance(storage, None)) == ("0.00", "3.78")


# --- ADM2-P13, P14: blockers and warnings ---------------------------------------------------------


def test_p13_an_open_reconciliation_point_blocks_the_delivery_without_writes(office, listed, monkeypatch):
    monkeypatch.setattr(reconciliation, "delivery_blockers", lambda ticket: [{"id": 41, "code": "PAYMENT_WITHOUT_DOCUMENT"}])
    ticket, _batch = milled()
    response = post(office, _url(ticket), {"payment_mode": "cash"})
    assert (response.status_code, response.json()["code"], response.json()["item_ids"]) == (409, "reconciliation_open", [41])
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and ticket.charges_closed_at is None and not OilSettlement.objects.exists()
    assert office.get(_url(ticket, "preview/")).json()["blockers"] == [{"id": 41, "code": "PAYMENT_WITHOUT_DOCUMENT"}]


def test_p14_a_molenda_without_a_tank_needs_a_confirmation_or_by_policy_a_tank(office, listed):
    ticket, _batch = milled()
    asked = _deliver(office, ticket)
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    assert [warning["code"] for warning in asked.json()["warnings"]] == ["molenda_without_tank"]
    assert not OilSettlement.objects.exists()
    AdminPolicyFactory(molenda_tank_required=True)
    refused = _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    assert (refused.status_code, refused.json()["code"]) == (400, "molenda_tank_required")
    AdminPolicyFactory(molenda_tank_required=False)
    done = _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    # R9 (ADM-1): the transfer of oil is documented, always; informative, nothing to confirm
    assert done.status_code == 201 and [w["code"] for w in done.json()["warnings"]] == ["OIL_PAYMENT_DOCUMENT", "molenda_without_tank"]


def test_p14_the_advisories_of_an_oil_transfer_are_returned_and_confirmed(office, listed, monkeypatch):
    seen = []

    def advisories(customer, *, kind, **_options):
        seen.append(kind)
        return [{"code": "OIL_PAYMENT_DOCUMENT", "severity": "info"}, {"code": "FASCICOLO_NO_SALE", "severity": "warning"}]

    monkeypatch.setattr(compliance, "advisories_for_oil_transfer", advisories)
    storage = tank()
    ticket, _batch = milled()
    asked = _deliver(office, ticket, tank_id=storage.id)
    assert [warning["code"] for warning in asked.json()["warnings"]] == ["FASCICOLO_NO_SALE"]  # only the warnings need it
    done = _deliver(office, ticket, tank_id=storage.id, acknowledge=["FASCICOLO_NO_SALE"])
    assert done.status_code == 201
    assert [warning["code"] for warning in done.json()["warnings"]] == ["OIL_PAYMENT_DOCUMENT", "FASCICOLO_NO_SALE"]
    assert seen and set(seen) == {"molenda"}
    # a cash payment moves no oil: no advisory
    cash, _batch = milled()
    seen.clear()
    assert post(office, _url(cash), {"payment_mode": "cash"}).json()["warnings"] == []
    assert seen == []


# --- ADM-1 and ADM-2 in one confirmation (wave E integration) -------------------------------------


def _codes(warnings):
    return [warning["code"] for warning in warnings]


def test_adm1_a_molenda_of_a_producer_without_fascicolo_confirms_every_warning_at_once(office, listed):
    """The real advisories of ADM-1 (no mock): an exempt agricultural producer (R8) without a
    fascicolo in the campaign, the molenda kept without a tank (ADM-2). One 409 lists the two
    warnings to confirm (the self-invoice is an info note); acknowledging only some of them
    records nothing."""
    customer = CustomerFactory(vat_regime=Customer.VAT_REGIME_AGRI_EXEMPT, tax_code="RSSMRA70A01H501U")
    ticket, _batch = milled(customer=customer)

    preview = office.get(_url(ticket, "preview/"), {"payment": "oil"}).json()
    # SELF_INVOICE_REQUIRED is a note (info, payments §1.4 R8): listed, never confirmed (review, package D2)
    assert [(warning["code"], warning["severity"]) for warning in preview["warnings"]] == [
        ("SELF_INVOICE_REQUIRED", "info"), ("OIL_PAYMENT_DOCUMENT", "info"), ("FASCICOLO_NO_SALE", "warning"),
        ("molenda_without_tank", "warning"),
    ]
    assert {warning.get("kind") for warning in preview["warnings"][:3]} == {"molenda"}

    asked = _deliver(office, ticket)
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    assert _codes(asked.json()["warnings"]) == ["FASCICOLO_NO_SALE", "molenda_without_tank"]
    only_stock = _deliver(office, ticket, acknowledge=["molenda_without_tank"])
    assert (only_stock.status_code, _codes(only_stock.json()["warnings"])) == (
        409, ["FASCICOLO_NO_SALE", "molenda_without_tank"])
    only_compliance = _deliver(office, ticket, acknowledge=["SELF_INVOICE_REQUIRED", "FASCICOLO_NO_SALE"])
    assert only_compliance.status_code == 409
    # A1: with the default policy (confirm) FASCICOLO_NO_SALE is confirmed only with a reason
    every_code = _deliver(office, ticket, acknowledge=["FASCICOLO_NO_SALE", "molenda_without_tank"])
    assert (every_code.status_code, _codes(every_code.json()["warnings"])) == (
        409, ["FASCICOLO_NO_SALE", "molenda_without_tank"])
    assert every_code.json()["warnings"][0]["reason_codes"] == ["caa_pending", "sian_verified", "other"]
    assert not OilSettlement.objects.exists() and not AuditEvent.objects.filter(event_type="delivery.recorded").exists()

    done = _deliver(office, ticket, acknowledge=["FASCICOLO_NO_SALE", "molenda_without_tank"],
                    confirmations=[{"code": "FASCICOLO_NO_SALE", "reason_code": "sian_verified"}])
    assert done.status_code == 201, done.content
    assert _codes(done.json()["warnings"]) == ["SELF_INVOICE_REQUIRED", "OIL_PAYMENT_DOCUMENT", "FASCICOLO_NO_SALE",
                                                "molenda_without_tank"]
    event = AuditEvent.objects.get(event_type="delivery.recorded")
    assert event.actor == office.user
    assert event.payload["acknowledged"] == ["FASCICOLO_NO_SALE", "molenda_without_tank"]
    assert event.payload["warnings"] == ["FASCICOLO_NO_SALE", "OIL_PAYMENT_DOCUMENT", "SELF_INVOICE_REQUIRED", "molenda_without_tank"]
    dump = json.dumps([event.payload, event.before, event.after])
    assert customer.full_name not in dump and customer.tax_code not in dump


@pytest.mark.parametrize(("fascicolo", "asks"), [
    (CustomerCampaignProfile.FASCICOLO_PRESENT, False),
    (CustomerCampaignProfile.FASCICOLO_VERIFIED, False),
    (CustomerCampaignProfile.FASCICOLO_EXEMPT_DECLARED, True),  # counts as no fascicolo (§3.2)
    (CustomerCampaignProfile.FASCICOLO_ABSENT, True),
])
def test_adm1_the_fascicolo_of_the_campaign_decides_the_confirmation(office, listed, fascicolo, asks):
    storage = tank()
    ticket, _batch = milled(customer=producer(fascicolo))
    response = _deliver(office, ticket, tank_id=storage.id)
    if asks:
        assert (response.status_code, _codes(response.json()["warnings"])) == (409, ["FASCICOLO_NO_SALE"])
        response = _deliver(office, ticket, tank_id=storage.id, acknowledge=["FASCICOLO_NO_SALE"],
                            confirmations=[{"code": "FASCICOLO_NO_SALE", "reason_code": "caa_pending",
                                            "reason_date": (timezone.localdate() - timedelta(days=5)).isoformat()}])
    assert response.status_code == 201, response.content
    assert "OIL_PAYMENT_DOCUMENT" in _codes(response.json()["warnings"])


def test_adm1_no_molenda_no_advisory(office, listed):
    ticket, _batch = milled(customer=CustomerFactory(vat_regime=Customer.VAT_REGIME_AGRI_EXEMPT))
    response = post(office, _url(ticket), {"payment_mode": "cash"})
    assert (response.status_code, response.json()["warnings"]) == (201, [])


def test_a_warning_that_requires_a_reason_is_confirmed_only_with_one(office, listed, monkeypatch):
    """The confirmation is open to any code and carries a reason per warning: a warning with
    ``reason_required`` (e.g. a policy of a later package) needs ``confirmations: [{code,
    reason}]`` with 10-200 characters; the reasons go to the audit."""

    def advisories(customer, *, kind, **_options):
        return [{"code": "FASCICOLO_NO_SALE", "severity": "warning", "kind": kind, "reason_required": True},
                {"code": "NEW_RULE_OF_TOMORROW", "severity": "warning"}]

    monkeypatch.setattr(compliance, "advisories_for_oil_transfer", advisories)
    storage = tank()
    ticket, _batch = milled()
    every = ["FASCICOLO_NO_SALE", "NEW_RULE_OF_TOMORROW"]

    acknowledged_only = _deliver(office, ticket, tank_id=storage.id, acknowledge=every)
    assert (acknowledged_only.status_code, _codes(acknowledged_only.json()["warnings"])) == (409, every)
    assert acknowledged_only.json()["warnings"][0]["reason_required"] is True
    too_short = _deliver(office, ticket, tank_id=storage.id, acknowledge=["NEW_RULE_OF_TOMORROW"],
                         confirmations=[{"code": "FASCICOLO_NO_SALE", "reason": "breve"}])
    assert too_short.status_code == 409 and too_short.json()["warnings"][0]["reason_invalid"] is True
    for malformed in ("FASCICOLO_NO_SALE", [{"reason": "Senza codice dell'avviso"}], [{"code": "FASCICOLO_NO_SALE", "reason": "x" * 201}]):
        refused = _deliver(office, ticket, tank_id=storage.id, confirmations=malformed)
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_confirmations")
    assert not OilSettlement.objects.exists()

    done = _deliver(office, ticket, tank_id=storage.id, acknowledge=["NEW_RULE_OF_TOMORROW"],
                    confirmations=[{"code": "FASCICOLO_NO_SALE", "reason": "  Fascicolo in corso di apertura al CAA  "}])
    assert done.status_code == 201, done.content
    event = AuditEvent.objects.get(event_type="delivery.recorded")
    assert event.payload["acknowledged"] == every
    assert event.payload["confirmation_reasons"] == {"FASCICOLO_NO_SALE": "Fascicolo in corso di apertura al CAA"}


def test_adm1_a_refusal_of_the_compliance_blocks_whatever_is_acknowledged(office, listed, monkeypatch):
    """A block of ADM-1 (a ComplianceError from its seam) is not a warning: its status and
    code, nothing written, the preview refused too."""

    def block(customer, *, kind, **_options):
        raise compliance.ComplianceError(409, "fascicolo_required", "Fascicolo richiesto.", overridable=False)

    monkeypatch.setattr(compliance, "advisories_for_oil_transfer", block)
    storage = tank()
    ticket, _batch = milled()
    refused = _deliver(office, ticket, tank_id=storage.id, acknowledge=["fascicolo_required", "FASCICOLO_NO_SALE"])
    assert (refused.status_code, refused.json()["code"], refused.json()["overridable"]) == (409, "fascicolo_required", False)
    assert not OilSettlement.objects.exists() and not TM.objects.exists()
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and ticket.charges_closed_at is None
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil", "tank_id": storage.id})
    assert (preview.status_code, preview.json()["code"]) == (409, "fascicolo_required")


# --- wave E integration: the backend review --------------------------------------------------------


def test_a_partita_with_a_pending_oil_correction_is_not_delivered(office, listed):
    """The oil may still change: a delivery now would split it on a value the second approval
    could no longer apply. 409 correction_pending, in the preview too; nothing written."""
    ticket, batch = milled()
    correction = OilCorrectionFactory(batch=batch)
    preview = office.get(_url(ticket, "preview/"), {"payment": "cash"})
    assert (preview.status_code, preview.json()["code"], preview.json()["correction_id"]) == (409, "correction_pending", correction.id)
    refused = post(office, _url(ticket), {"payment_mode": "cash"})
    assert (refused.status_code, refused.json()["code"]) == (409, "correction_pending")
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and not OilSettlement.objects.exists() and ticket.charges_closed_at is None
    OilCorrection.objects.filter(pk=correction.pk).update(status=OilCorrection.STATUS_CANCELLED)
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201


def test_the_undo_of_a_delivery_of_a_partita_collected_before_leaves_it_collected(office, listed):
    """Picked up without a delivery, then delivered: the undo goes back to that state, collected
    with the provisional credit of the pickup (not to completed)."""
    ticket, _batch = milled()
    assert post(office, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "collected"}).status_code == 200
    provisional = PartitaCredit.objects.get(ticket=ticket)
    assert (provisional.is_provisional, str(provisional.amount_due)) == (True, "55.00")
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201
    assert OilSettlement.objects.get(ticket=ticket).collected_before is True
    # what the undo's confirmation tells: the partita stays collected
    settlement = office.get(f"/api/v1/queue-tickets/{ticket.id}/").json()["settlement"]
    assert settlement["status_after_undo"] == "collected"

    undone = post(office, _url(ticket, "undo/"))
    assert (undone.status_code, undone.json()["status"]) == (200, "collected")
    ticket.refresh_from_db()
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert ticket.status == Q.STATUS_COLLECTED and not OilSettlement.objects.exists()
    assert (credit.status, credit.is_provisional, str(credit.amount_due)) == ("open", True, "55.00")
    assert AuditEvent.objects.get(event_type="delivery.undone").payload["status"] == "collected"
    assert not AuditEvent.objects.filter(event_type="queue.delivery_undone").exists()
    # a partita delivered from completed still goes back to completed
    other, _batch = milled()
    post(office, _url(other), {"payment_mode": "cash"})
    assert office.get(f"/api/v1/queue-tickets/{other.id}/").json()["settlement"]["status_after_undo"] == "completed"
    assert post(office, _url(other, "undo/")).json()["status"] == "completed"


def test_the_preview_predicts_the_stock_the_withdrawal_would_miss(office, listed):
    """The deposit already partly withdrawn (T6): the default withdrawal (oil − molenda) exceeds
    the customer's stock; the preview answers the record's 409 stock_negative."""
    storage = tank()
    ticket, _batch = t0b(storage)  # 37.79 kg
    stock.withdraw(customer=ticket.customer, tank=storage, kg=D("20.00"), actor=None)  # 17.79 left
    preview = office.get(_url(ticket, "preview/"), {"payment": "oil", "tank_id": tank().id})
    assert (preview.status_code, preview.json()["code"], preview.json()["available_kg"]) == (409, "stock_negative", "17.79")
    refused = _deliver(office, ticket)
    assert (refused.status_code, refused.json()["code"], refused.json()["available_kg"]) == (409, "stock_negative", "17.79")
    within = office.get(_url(ticket, "preview/"), {"payment": "oil", "withdraw_kg": "14.01"})  # 3.78 + 14.01 = 17.79
    assert within.status_code == 200 and within.json()["oil_kept_in_stock_kg"] == "20.00"


def test_a_queue_completion_and_delivery_journey_keeps_a_single_settlement(office, listed):
    AdminPolicyFactory(oil_edit_lock="delivery")  # the reopening of a completed milling with its oil
    customer = CustomerFactory()
    ticket, _batch = milled(customer=customer)
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=None)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None)
    assert post(office, _url(ticket), {"payment_mode": "cash"}).status_code == 201
    assert OilSettlement.objects.filter(ticket=ticket).count() == 1
