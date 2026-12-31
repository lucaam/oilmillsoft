"""F6+ADM-2: stock per tank and owner, movements, reversals, withdrawals, transfers, losses,
opening balances and the deposit statement (amministrazione-sian-pacchetti.md §4.3, §4.6:
ADM2-P05, P06, P08, P12, P15, P16; the late withdrawal of the coordinator's decision)."""

import json
import threading
from datetime import datetime, timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, Campaign, TankMovement
from oilmill.services import sian_hooks, stock
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    OilCorrectionFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.stock_helpers import ROLES, D, R, balance, login, milled, post, t0b, tank

pytestmark = pytest.mark.django_db
TM = TankMovement
WITHDRAWALS = "/api/v1/stock/withdrawals/"


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


def _opening(storage_tank, owner, kg, actor=None):
    movement, _warnings = stock.opening_balance(tank=storage_tank, owner=owner, kg=D(kg), reason="Giacenza di avvio del registro",
                                                actor=actor)
    return movement


# --- move and balance ------------------------------------------------------------------------------


def test_a_movement_has_kg_litres_from_the_density_an_owner_and_an_audit_with_the_actor():
    actor = UserFactory(role=R.ROLE_ADMIN)
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    storage = tank()
    movement = _opening(storage, customer, "91.60", actor)
    assert (movement.kind, movement.direction, movement.movement_type) == ("opening_balance", 1, "load")
    assert (movement.kg, movement.liters, movement.density_kg_per_l) == (D("91.60"), D("100.00"), D("0.9160"))
    assert movement.owner == customer and movement.created_by == actor
    event = AuditEvent.objects.get(event_type="stock.movement_recorded")
    assert event.actor == actor and event.payload["kg"] == "91.60" and event.payload["customer_number"] == customer.customer_number
    assert "Abbracciavento" not in json.dumps([event.payload, event.before, event.after])
    assert balance(storage, customer) == "91.60" and balance(storage, None) == "0.00" and balance(storage) == "91.60"


def test_the_balance_is_per_tank_and_owner_and_up_to_a_local_day():
    customer, other = CustomerFactory(), CustomerFactory()
    first, second = tank(), tank()
    _opening(first, customer, "10.00")
    _opening(second, customer, "5.00")
    _opening(first, other, "7.00")
    _opening(first, None, "2.00")
    assert str(stock.balance(owner=customer)) == "15.00"
    assert str(stock.balance(first)) == "19.00" and balance(first, None) == "2.00"
    yesterday = timezone.localdate() - timedelta(days=1)
    assert str(stock.balance(first, on=yesterday)) == "0.00"
    assert str(stock.balance(first, on=timezone.localdate())) == "19.00"


def test_a_retired_tank_takes_no_load():
    storage = tank(retired_at=timezone.now())
    with pytest.raises(stock.StockError) as refused:
        _opening(storage, CustomerFactory(), "1.00")
    assert (refused.value.status, refused.value.code) == (409, "tank_retired")


def test_the_capacity_is_checked_in_litres_with_the_free_litres():
    storage = tank(capacity_liters=D("100.00"))
    _opening(storage, CustomerFactory(), "45.80")  # 50.00 L
    with pytest.raises(stock.StockError) as refused:
        _opening(storage, CustomerFactory(), "46.72")  # 51.00 L
    assert (refused.value.code, refused.value.extra) == ("tank_capacity_exceeded", {"tank_id": storage.id, "free_liters": "50.00"})


def test_the_sian_hooks_receive_every_movement_and_reversal(monkeypatch):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_tank_movement", lambda movement, *, actor: calls.append(("movement", movement.kind)))
    monkeypatch.setattr(sian_hooks, "on_movement_reversed", lambda movement, reversal, *, actor: calls.append(("reversed", movement.kind)))
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "20.00")
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("5.00"), actor=None)
    stock.reverse(withdrawal, reason="Ritiro registrato due volte", actor=None)
    assert calls == [("movement", "opening_balance"), ("movement", "return_bulk"), ("reversed", "return_bulk")]


# --- ADM2-P05: never negative ------------------------------------------------------------------------


def test_p05_a_withdrawal_above_the_stock_is_refused_and_the_exact_stock_goes_to_zero(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "500.00")
    refused = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "501.00"})
    assert refused.status_code == 409
    assert (refused.json()["code"], refused.json()["available_kg"], refused.json()["tank_id"]) == ("stock_negative", "500.00", storage.id)
    done = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "500.00", "document_ref": "DDT 12"})
    assert done.status_code == 201, done.content
    body = done.json()
    assert (body["balance_kg"], body["movement"]["kind"], body["movement"]["signed_kg"]) == ("0.00", "return_bulk", "-500.00")
    assert body["movement"]["owner"] == {"customer_id": customer.id, "customer_number": customer.customer_number}
    assert balance(storage, customer) == "0.00"


def test_p05_the_stock_of_another_owner_does_not_count(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, CustomerFactory(), "300.00")
    _opening(storage, None, "50.00")
    response = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00"})
    assert response.status_code == 409 and response.json()["available_kg"] == "0.00"


def test_a_withdrawal_in_litres_uses_the_configured_density(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    body = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "liters": "10.00"}).json()
    assert (body["movement"]["kg"], body["movement"]["liters"], body["balance_kg"]) == ("9.16", "10.00", "90.84")


@pytest.mark.parametrize(("body", "code"), [
    ({"kg": "1.00", "liters": "1.00"}, "invalid_quantity"),
    ({}, "invalid_quantity"),
    ({"kg": "-1"}, "invalid_quantity"),
    ({"kg": "1.005"}, "invalid_decimal"),
    ({"kg": "abc"}, "invalid_quantity"),
])
def test_a_withdrawal_needs_one_positive_quantity(office, body, code):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    response = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, **body})
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not TM.objects.filter(kind="return_bulk").exists()


def test_a_withdrawal_names_an_existing_customer_and_tank(office):
    storage, customer = tank(), CustomerFactory()
    assert post(office, WITHDRAWALS, {"customer_id": 999999, "tank_id": storage.id, "kg": "1"}).json()["code"] == "invalid_customer"
    assert post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": 999999, "kg": "1"}).json()["code"] == "invalid_tank"
    assert post(office, WITHDRAWALS, {"tank_id": storage.id, "kg": "1"}).json()["code"] == "invalid_customer"


# --- the date of a withdrawal: the real one, a late one with a reason ----------------------------------


def test_a_withdrawal_dated_within_six_days_keeps_its_local_day(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    day = timezone.localdate() - timedelta(days=6)
    TM.objects.filter(owner=customer).update(moved_at=timezone.now() - timedelta(days=30))
    body = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00",
                                      "occurred_at": day.isoformat()}).json()
    assert body["warnings"] == []
    movement = TM.objects.get(pk=body["movement"]["id"])
    assert timezone.localtime(movement.moved_at).date() == day


def test_a_late_withdrawal_keeps_the_real_date_with_a_reason_and_a_warning(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    TM.objects.filter(owner=customer).update(moved_at=timezone.now() - timedelta(days=30))
    day = timezone.localdate() - timedelta(days=9)
    base = {"customer_id": customer.id, "tank_id": storage.id, "kg": "2.00", "occurred_at": day.isoformat()}
    refused = post(office, WITHDRAWALS, base)
    assert (refused.status_code, refused.json()["code"]) == (400, "late_reason_required")
    done = post(office, WITHDRAWALS, {**base, "reason": "Registrato in ritardo dall'ufficio"})
    assert done.status_code == 201
    assert done.json()["warnings"] == [{"code": "late_registration", "severity": "info", "days": 9, "term_days": 6}]
    movement = TM.objects.get(pk=done.json()["movement"]["id"])
    assert timezone.localtime(movement.moved_at).date() == day and movement.reason == "Registrato in ritardo dall'ufficio"


def test_the_refusal_of_a_late_withdrawal_names_the_term_in_force(office):
    AdminPolicyFactory(sian_no_broadband=True)  # 7 days
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    TM.objects.filter(owner=customer).update(moved_at=timezone.now() - timedelta(days=30))
    day = timezone.localdate() - timedelta(days=9)
    refused = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "2.00", "occurred_at": day.isoformat()})
    assert (refused.status_code, refused.json()["code"], refused.json().get("term_days"), refused.json().get("days")) == (
        400, "late_reason_required", 7, 9)


@pytest.mark.parametrize(("days", "code"), [(-1, "date_in_future"), (366, "invalid_date")])
def test_a_withdrawal_is_never_in_the_future_nor_older_than_a_year(office, days, code):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    day = timezone.localdate() - timedelta(days=days)
    response = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00",
                                          "occurred_at": day.isoformat(), "reason": "Data fuori dai limiti ammessi"})
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, code, "occurred_on")


def test_a_withdrawal_dated_before_the_oil_was_there_is_refused(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")  # loaded now
    day = timezone.localdate() - timedelta(days=3)
    response = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00", "occurred_at": day.isoformat()})
    assert (response.status_code, response.json()["code"], response.json()["available_kg"]) == (409, "stock_negative", "0.00")
    # and one that a later withdrawal would leave negative on the way
    TM.objects.filter(owner=customer).update(moved_at=timezone.now() - timedelta(days=10))
    stock.withdraw(customer=customer, tank=storage, kg=D("90.00"), actor=None)
    late = post(office, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "20.00", "occurred_at": day.isoformat()})
    assert (late.status_code, late.json()["available_kg"]) == (409, "10.00")


# --- ADM2-P06: reversals ---------------------------------------------------------------------------


def _reverse_url(movement):
    return f"/api/v1/tank-movements/{movement.id}/reverse/"


def test_p06_a_reversed_withdrawal_restores_the_stock_once(admin):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "500.00")
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=None)
    assert balance(storage, customer) == "490.00"

    response = post(admin, _reverse_url(withdrawal), {"reason": "Ritiro registrato per errore"})
    assert response.status_code == 201, response.content
    reversal = response.json()["reversal"]
    assert (reversal["kind"], reversal["direction"], reversal["kg"], reversal["reverses_id"]) == ("reversal", 1, "10.00", withdrawal.id)
    assert balance(storage, customer) == "500.00"
    event = AuditEvent.objects.filter(event_type="stock.movement_recorded").latest("id")
    assert event.actor == admin.user and event.payload["reverses_id"] == withdrawal.id
    assert event.payload["reason"] == "Ritiro registrato per errore"

    again = post(admin, _reverse_url(withdrawal), {"reason": "Ritiro registrato per errore"})
    assert (again.status_code, again.json()["code"]) == (409, "already_reversed")
    of_reversal = post(admin, f"/api/v1/tank-movements/{reversal['id']}/reverse/", {"reason": "Storno dello storno sbagliato"})
    assert (of_reversal.status_code, of_reversal.json()["code"]) == (409, "not_reversible")
    assert balance(storage, customer) == "500.00"


def test_p06_a_milling_load_is_reversed_through_its_source_action(admin):
    storage = tank()
    ticket, _batch = t0b(storage)
    load = TM.objects.get(kind="milling_load", ticket=ticket)
    response = post(admin, _reverse_url(load), {"reason": "Carico registrato nella botte sbagliata"})
    assert response.status_code == 409
    assert (response.json()["code"], response.json()["action"]) == ("use_source_action", "change_destination")
    listed = admin.get(f"/api/v1/tank-movements/{load.id}/").json()
    assert (listed["reversible"], listed["source_action"]) == (False, "change_destination")


def test_p06_a_reversal_needs_a_reason_of_ten_characters(admin):
    storage, customer = tank(), CustomerFactory()
    movement = _opening(storage, customer, "10.00")
    response = post(admin, _reverse_url(movement), {"reason": " corto "})
    assert (response.status_code, response.json()["code"]) == (400, "reason_required")
    assert not TM.objects.filter(kind="reversal").exists()


def test_p06_the_reversal_of_a_load_already_withdrawn_would_go_negative(admin):
    storage, customer = tank(), CustomerFactory()
    movement = _opening(storage, customer, "10.00")
    stock.withdraw(customer=customer, tank=storage, kg=D("4.00"), actor=None)
    response = post(admin, _reverse_url(movement), {"reason": "Giacenza iniziale sbagliata"})
    assert (response.status_code, response.json()["code"], response.json()["available_kg"]) == (409, "stock_negative", "6.00")


@pytest.mark.parametrize(("roles", "role", "allowed"), [
    ("admins", R.ROLE_OFFICE, False),
    ("admins", R.ROLE_ADMIN, True),
    ("staff", R.ROLE_OFFICE, True),
    ("staff", R.ROLE_TABLET, False),
])
def test_p06_the_reversal_follows_the_policy_roles(client, roles, role, allowed):
    AdminPolicyFactory(stock_adjustment_roles=roles)
    storage, customer = tank(), CustomerFactory()
    movement = _opening(storage, customer, "10.00")
    login(client, role)
    response = post(client, _reverse_url(movement), {"reason": "Giacenza iniziale sbagliata"})
    assert response.status_code == (201 if allowed else 403)


def test_a_legacy_movement_is_reversible():
    storage = tank()
    legacy = TM.objects.create(storage_tank=storage, movement_type=TM.TYPE_LOAD, liters=D("12.50"), kg=D("11.45"))
    reversal, _w = stock.reverse(legacy, reason="Carico manuale della fase 1 errato", actor=None)
    assert (reversal.direction, reversal.kg, reversal.liters, reversal.owner_id) == (-1, D("11.45"), D("12.50"), None)
    assert balance(storage) == "0.00" and stock.tank_liters(storage) == D("0.00")


# --- ADM2-P08: several owners, mixed origin ----------------------------------------------------------


def test_p08_a_second_owner_in_a_tank_is_a_warning_and_with_block_a_conflict():
    storage = tank()
    _opening(storage, CustomerFactory(), "10.00")
    _movement, warnings = stock.opening_balance(tank=storage, owner=CustomerFactory(), kg=D("5.00"), reason="Giacenza di avvio del registro",
                                                actor=None)
    assert warnings == [{"code": "tank_multiple_owners", "severity": "info", "tank_id": storage.id, "count": 2}]
    AdminPolicyFactory(multi_owner_tank_policy="block")
    with pytest.raises(stock.StockError) as refused:
        stock.opening_balance(tank=storage, owner=CustomerFactory(), kg=D("5.00"), reason="Giacenza di avvio del registro", actor=None)
    assert (refused.value.code, refused.value.extra["count"]) == ("tank_multiple_owners", 3)
    # an owner already in the tank may load again: it brings in nobody new
    owner = TM.objects.filter(kind="opening_balance").order_by("id").first().owner
    _movement, warnings = stock.opening_balance(tank=storage, owner=owner, kg=D("1.00"), reason="Giacenza di avvio del registro", actor=None)
    assert [(warning["code"], warning["count"]) for warning in warnings] == [("tank_multiple_owners", 2)]
    # alone in a tank, no warning at all
    _movement, warnings = stock.opening_balance(tank=tank(), owner=owner, kg=D("1.00"), reason="Giacenza di avvio del registro", actor=None)
    assert warnings == []


def test_p08_organic_oil_into_a_tank_with_conventional_oil_needs_a_confirmation():
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(is_organic=False)])
    organic_ticket, organic_batch = milled(weighings=[WeighingFactory(is_organic=True)])
    # the completion has no confirmation: refused, the operator picks another tank
    with pytest.raises(stock.StockError) as refused:
        stock.on_milling_completed(organic_batch, destination="t0b", tank_id=storage.id, actor=None)
    assert refused.value.code == "tank_mixed_origin"
    # where the API takes it, the confirmation goes through, with the warning
    with pytest.raises(stock.StockError) as asked:
        stock.change_destination(organic_batch.id, sian_mode="t0b", tank_id=storage.id, actor=None, acknowledge=[])
    assert (asked.value.code, asked.value.extra["warnings"][0]["code"]) == ("confirmation_required", "tank_mixed_origin")
    _batch, movements, warnings = stock.change_destination(organic_batch.id, sian_mode="t0b", tank_id=storage.id, actor=None,
                                                           acknowledge=["tank_mixed_origin"])
    assert [movement.kind for movement in movements] == ["milling_load"]
    conventional = {"is_organic": False, "certification": "", "certification_name": ""}  # B5: what the mix keeps
    assert {"code": "tank_mixed_origin", "severity": "warning", "tank_id": storage.id, "qualification": conventional} in warnings


def test_p08_oil_of_the_same_origin_does_not_warn_and_the_origins_of_a_tank_are_listed():
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(certification="dop", certification_name="Terra di Bari")])
    _ticket, batch = milled(weighings=[WeighingFactory(certification="dop", certification_name="Terra di Bari")])
    movements, warnings = stock.on_milling_completed(batch, destination="t0b", tank_id=storage.id, actor=None)
    assert len(movements) == 1 and [w["code"] for w in warnings] == ["tank_multiple_owners"]
    assert stock.tank_origins([storage.id])[storage.id] == [{"is_organic": False, "certification": "dop", "certification_name": "Terra di Bari"}]


def test_p08_with_the_warn_policy_mixing_is_only_a_warning():
    AdminPolicyFactory(mixed_origin_tank_policy="warn")  # the stock section of the policy (0068)
    storage = tank()
    t0b(storage, weighings=[WeighingFactory(is_organic=False)])
    _ticket, batch = milled(weighings=[WeighingFactory(is_organic=True)])
    _movements, warnings = stock.on_milling_completed(batch, destination="t0b", tank_id=storage.id, actor=None)
    conventional = {"is_organic": False, "certification": "", "certification_name": ""}
    assert {"code": "tank_mixed_origin", "severity": "info", "tank_id": storage.id, "qualification": conventional} in warnings


def test_the_mixed_origin_policy_defaults_to_a_confirmation():
    policy = AdminPolicy.get_current()
    assert policy.mixed_origin_tank_policy == "confirm"
    assert stock.mixed_origin_policy(policy) == stock.MIXED_ORIGIN_CONFIRM
    AdminPolicy.objects.filter(pk=policy.pk).update(mixed_origin_tank_policy="warn")
    assert stock.mixed_origin_policy() == stock.MIXED_ORIGIN_WARN


# --- ADM2-P12: the correction of a T0B oil -----------------------------------------------------------


def test_p12_a_correction_of_a_t0b_milling_records_the_delta_linked_to_it():
    storage = tank()
    ticket, batch = t0b(storage)
    correction = OilCorrectionFactory(batch=batch, status="applied", requires_second_approval=False,
                                      before_kg=D("37.79"), after_kg=D("36.46"), before_liters=D("41.25"), after_liters=D("39.80"))
    movement = stock.on_oil_corrected(batch, correction, actor=None)
    assert (movement.kind, movement.direction, movement.kg, movement.liters) == ("correction", -1, D("1.33"), D("1.45"))
    assert (movement.correction_id, movement.ticket_id, movement.owner_id) == (correction.id, ticket.id, ticket.customer_id)
    assert balance(storage, ticket.customer) == "36.46"


def test_p12_a_correction_of_a_t0a_milling_moves_nothing():
    _ticket, batch = milled()
    stock.on_milling_completed(batch, destination="t0a", actor=None)
    correction = OilCorrectionFactory(batch=batch, status="applied", requires_second_approval=False)
    assert stock.on_oil_corrected(batch, correction, actor=None) is None
    assert not TM.objects.exists()


def test_p12_a_correction_below_what_was_withdrawn_is_refused():
    storage = tank()
    ticket, batch = t0b(storage)
    stock.withdraw(customer=ticket.customer, tank=storage, kg=D("37.00"), actor=None)
    correction = OilCorrectionFactory(batch=batch, status="applied", requires_second_approval=False)  # -1.33 kg
    with pytest.raises(stock.StockError) as refused:
        stock.on_oil_corrected(batch, correction, actor=None)
    assert (refused.value.code, refused.value.extra["available_kg"]) == ("stock_negative", "0.79")


# --- transfers, losses, opening balances -------------------------------------------------------------


def test_a_transfer_moves_the_owners_oil_between_tanks_and_reverses_as_a_pair(office, admin):
    source, target, customer = tank(), tank(), CustomerFactory()
    _opening(source, customer, "50.00")
    response = post(office, "/api/v1/stock/transfers/", {"from_tank_id": source.id, "to_tank_id": target.id,
                                                         "customer_id": customer.id, "kg": "20.00", "reason": "Travaso per pulizia della botte"})
    assert response.status_code == 201, response.content
    out, into = response.json()["movements"]
    assert (out["kind"], into["kind"], into["pair_id"]) == ("transfer_out", "transfer_in", out["id"])
    assert (balance(source, customer), balance(target, customer)) == ("30.00", "20.00")

    reversed_ = post(admin, f"/api/v1/tank-movements/{out['id']}/reverse/", {"reason": "Travaso annullato, botte sbagliata"})
    assert reversed_.status_code == 201
    assert len(reversed_.json()["movements"]) == 2
    assert (balance(source, customer), balance(target, customer)) == ("50.00", "0.00")


def test_a_transfer_needs_two_tanks_and_a_reason(office):
    source, customer = tank(), CustomerFactory()
    _opening(source, customer, "50.00")
    base = {"from_tank_id": source.id, "to_tank_id": source.id, "customer_id": customer.id, "kg": "1.00",
            "reason": "Travaso per pulizia della botte"}
    assert post(office, "/api/v1/stock/transfers/", base).json()["code"] == "same_tank"
    other = tank()
    assert post(office, "/api/v1/stock/transfers/", {**base, "to_tank_id": other.id, "reason": ""}).json()["code"] == "reason_required"


def test_a_transfer_of_organic_oil_into_conventional_oil_asks_for_a_confirmation(office):
    source, target = tank(), tank()
    organic, _batch = t0b(source, weighings=[WeighingFactory(is_organic=True)])
    t0b(target, weighings=[WeighingFactory(is_organic=False)])
    AdminPolicyFactory(multi_owner_tank_policy="warn")
    base = {"from_tank_id": source.id, "to_tank_id": target.id, "customer_id": organic.customer_id, "kg": "5.00",
            "reason": "Travaso dell'olio biologico"}
    asked = post(office, "/api/v1/stock/transfers/", base)
    assert asked.status_code == 409 and asked.json()["code"] == "confirmation_required"
    assert not TM.objects.filter(kind__startswith="transfer").exists()  # rolled back
    done = post(office, "/api/v1/stock/transfers/", {**base, "acknowledge": ["tank_mixed_origin"]})
    assert done.status_code == 201
    assert "tank_mixed_origin" in {warning["code"] for warning in done.json()["warnings"]}


ORGANIC = {"is_organic": True, "certification": "", "certification_name": ""}


def test_a_transfer_carries_the_provenance_of_the_oil_into_the_new_tank(office):
    """BIO oil moved by a transfer stays BIO in the new tank (the transfer has no partita: it
    stores the provenance it carries), and the emptied tank no longer lists it."""
    source, target = tank(), tank()
    organic, _batch = t0b(source, weighings=[WeighingFactory(is_organic=True)])  # 37.79 kg
    moved = post(office, "/api/v1/stock/transfers/", {"from_tank_id": source.id, "to_tank_id": target.id,
                                                      "customer_id": organic.customer_id, "kg": "37.79",
                                                      "reason": "Travaso dell'olio biologico"})
    assert moved.status_code == 201, moved.content
    into = TM.objects.get(kind="transfer_in")
    assert (into.ticket_id, into.origin_keys) == (None, [[True, "", ""]])
    assert stock.tank_origins([source.id, target.id]) == {source.id: [], target.id: [ORGANIC]}
    # conventional oil into the tank of the BIO oil: the mix asks a confirmation (default policy)
    _ticket, conventional = milled(weighings=[WeighingFactory(is_organic=False)])
    with pytest.raises(stock.StockError) as refused:
        stock.on_milling_completed(conventional, destination="t0b", tank_id=target.id, actor=None)
    assert (refused.value.status, refused.value.code) == (409, "tank_mixed_origin")
    # the emptied source takes it without a word
    movements, warnings = stock.on_milling_completed(conventional, destination="t0b", tank_id=source.id, actor=None)
    assert len(movements) == 1 and "tank_mixed_origin" not in {warning["code"] for warning in warnings}


def test_a_partial_transfer_leaves_the_provenance_in_both_tanks_and_a_reversal_takes_it_back(office, admin):
    source, target = tank(), tank()
    organic, _batch = t0b(source, weighings=[WeighingFactory(is_organic=True)])
    out = post(office, "/api/v1/stock/transfers/", {"from_tank_id": source.id, "to_tank_id": target.id,
                                                    "customer_id": organic.customer_id, "kg": "10.00",
                                                    "reason": "Travaso parziale per pulizia"}).json()["movements"][0]
    assert stock.tank_origins([source.id, target.id]) == {source.id: [ORGANIC], target.id: [ORGANIC]}
    assert post(admin, f"/api/v1/tank-movements/{out['id']}/reverse/", {"reason": "Travaso annullato, botte sbagliata"}).status_code == 201
    assert stock.tank_origins([source.id, target.id]) == {source.id: [ORGANIC], target.id: []}


def test_losses_and_opening_balances_need_the_policy_role_and_a_reason(client):
    storage, customer = tank(), CustomerFactory()
    login(client, R.ROLE_OFFICE)
    body = {"tank_id": storage.id, "customer_id": customer.id, "kg": "10.00", "reason": "Giacenza di avvio del registro"}
    assert post(client, "/api/v1/stock/opening-balances/", body).status_code == 403
    login(client, R.ROLE_ADMIN)
    assert post(client, "/api/v1/stock/opening-balances/", {**body, "reason": ""}).json()["code"] == "reason_required"
    opened = post(client, "/api/v1/stock/opening-balances/", {**body, "liters": "10.92"})
    assert opened.status_code == 201 and opened.json()["movement"]["liters"] == "10.92"
    loss = post(client, "/api/v1/stock/losses/", {"tank_id": storage.id, "customer_id": customer.id, "kg": "0.50",
                                                  "reason": "Perdita reale da guarnizione"})
    assert loss.status_code == 201 and loss.json()["movement"]["kind"] == "loss"
    assert balance(storage, customer) == "9.50"
    mill = post(client, "/api/v1/stock/opening-balances/", {"tank_id": storage.id, "customer_id": None, "kg": "3.00",
                                                            "reason": "Giacenza del frantoio a inizio registro"})
    assert mill.status_code == 201 and mill.json()["movement"]["owner"] is None and balance(storage, None) == "3.00"


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_stock_endpoints_by_role(client, role):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    login(client, role)
    staff = role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)
    admins = role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN)
    withdrawal = post(client, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00"})
    assert withdrawal.status_code == (201 if staff else 403)
    statement = client.get(f"/api/v1/customers/{customer.id}/stock-statement/")
    assert statement.status_code == (200 if staff else 403)
    loss = post(client, "/api/v1/stock/losses/", {"tank_id": storage.id, "customer_id": customer.id, "kg": "0.10",
                                                  "reason": "Perdita reale da guarnizione"})
    assert loss.status_code == (201 if admins else 403)


def test_an_idempotent_withdrawal_is_recorded_once_and_its_stored_answer_has_no_free_text(office):
    from oilmill.models import IdempotencyKey

    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    body = {"customer_id": customer.id, "tank_id": storage.id, "kg": "1.00", "notes": "Ritirato da Giuseppina"}
    key = {"HTTP_IDEMPOTENCY_KEY": "5f0c6a52-5f0e-4c8e-9a4c-1d3f0b8c2a11"}
    first = post(office, WITHDRAWALS, body, **key)
    second = post(office, WITHDRAWALS, body, **key)
    assert (first.status_code, second.status_code) == (201, 201)
    assert TM.objects.filter(kind="return_bulk").count() == 1
    assert "Giuseppina" not in json.dumps(IdempotencyKey.objects.get().response_body)


# --- ADM2-P15: concurrency ---------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_p15_of_two_simultaneous_withdrawals_only_one_goes_through():
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "500.00")
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def withdraw(user):
        close_old_connections()
        try:
            client = Client()
            client.force_login(user)
            barrier.wait()
            results.append(post(client, WITHDRAWALS, {"customer_id": customer.id, "tank_id": storage.id, "kg": "300.00"}).status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=withdraw, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert balance(storage, customer) == "200.00"


# --- ADM2-P16: the statement -------------------------------------------------------------------------


def test_p16_the_statement_shows_load_molenda_withdrawal_and_reversal_with_the_running_balance(office):
    storage = tank(sian_code="S1")
    ticket, batch = t0b(storage)  # 37.79 kg
    customer = ticket.customer
    stock._move(kind=TM.KIND_MOLENDA_UNLOAD, tank=storage, owner=customer, kg=D("3.78"), actor=None, ticket=ticket.id)
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=None)
    stock.reverse(withdrawal, reason="Ritiro registrato per errore", actor=None)

    body = office.get(f"/api/v1/customers/{customer.id}/stock-statement/").json()
    assert [row["kind"] for row in body["movements"]] == ["milling_load", "molenda_unload", "return_bulk", "reversal"]
    assert [row["running_kg"] for row in body["movements"]] == ["37.79", "34.01", "24.01", "34.01"]
    assert body["totals"] == {
        "opening_kg": "0.00", "loaded_kg": "37.79", "transfers_kg": "0.00", "molenda_kg": "3.78", "withdrawn_kg": "0.00",
        "bottled_kg": "0.00", "losses_kg": "0.00", "adjustments_kg": "0.00", "balance_kg": "34.01",
    }
    assert body["balance_kg"] == "34.01"
    assert body["tanks"] == [{"tank_id": storage.id, "code": storage.code, "sian_code": "S1", "opening_kg": "0.00",
                              "balance_kg": "34.01", "balance_liters": "37.12"}]
    assert body["movements"][2]["reversed_by_id"] == body["movements"][3]["id"]


def test_p16_the_campaign_filter_uses_the_local_date_and_carries_the_opening(office):
    storage, customer = tank(), CustomerFactory()
    _opening(storage, customer, "100.00")
    current = Campaign.current()
    # 30 June at 23:30 in Rome is 21:30 UTC: still the previous campaign
    late_june = timezone.make_aware(datetime(current.start_date.year, 6, 30, 23, 30))
    TM.objects.filter(owner=customer).update(moved_at=late_june)
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("5.00"), actor=None)

    old = office.get(f"/api/v1/customers/{customer.id}/stock-statement/", {"campaign": str(Campaign.for_date(late_june.date()).id)}).json()
    assert [row["kind"] for row in old["movements"]] == ["opening_balance"] and old["balance_kg"] == "100.00"
    now = office.get(f"/api/v1/customers/{customer.id}/stock-statement/", {"campaign": current.label}).json()
    assert [row["id"] for row in now["movements"]] == [withdrawal.id]
    assert (now["totals"]["opening_kg"], now["totals"]["withdrawn_kg"], now["balance_kg"]) == ("100.00", "5.00", "95.00")
    assert now["campaign"]["label"] == current.label
    assert office.get(f"/api/v1/customers/{customer.id}/stock-statement/", {"campaign": "1999/00"}).status_code == 400


def test_the_statement_costs_the_same_queries_for_1_and_20_movements(office):
    storage, customer = tank(capacity_liters=D("10000.00")), CustomerFactory()
    _opening(storage, customer, "500.00")
    url = f"/api/v1/customers/{customer.id}/stock-statement/"

    def count():
        with CaptureQueriesContext(connection) as queries:
            assert office.get(url).status_code == 200
        return len(queries)

    count()  # the first request creates the current campaign: not a cost of the statement
    one = count()
    for _ in range(19):
        stock.withdraw(customer=customer, tank=storage, kg=D("1.00"), actor=None)
    assert count() == one
