"""F6+ADM-2: the tanks and movements API and the stock policy (amministrazione-sian-pacchetti.md
§4.4, §4.6: ADM2-P07 immutability, P17 serializers and roles; §1.3 the ``stock`` section)."""

import json
from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import resolve
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, StorageTank, TankMovement
from oilmill.services import stock
from oilmill.tests.factories import CustomerFactory, WeighingFactory
from oilmill.tests.stock_helpers import ROLES, D, R, login, patch, post, put, t0b, tank

pytestmark = pytest.mark.django_db
TM = TankMovement
TANKS = "/api/v1/storage-tanks/"
MOVEMENTS = "/api/v1/tank-movements/"
POLICY = "/api/v1/admin-policy/stock/"
STAFF_ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def _rows(body):
    return body["results"] if isinstance(body, dict) else body


def _opening(storage, owner, kg):
    return stock.opening_balance(tank=storage, owner=owner, kg=D(kg), reason="Giacenza di avvio del registro", actor=None)[0]


# --- ADM2-P17: tanks -------------------------------------------------------------------------------


def test_p17_tanks_have_decimal_strings_owners_origins_and_warnings(office):
    storage = tank(code="B1", sian_code="S1", capacity_liters=D("1200.00"))
    first, _batch = t0b(storage, weighings=[WeighingFactory(is_organic=True)])  # 41.25 L, 37.79 kg
    _opening(storage, None, "9.16")  # 10.00 L of the mill
    row = next(item for item in _rows(office.get(TANKS).json()) if item["id"] == storage.id)
    assert (row["current_liters"], row["current_kg"], row["free_liters"], row["fill_percent"], row["fill_percentage"]) == (
        "51.25", "46.95", "1148.75", "4.3", "4.3")
    assert row["owners"] == [
        {"customer_id": None, "customer_number": None, "kg": "9.16", "liters": "10.00"},
        {"customer_id": first.customer_id, "customer_number": first.customer.customer_number, "kg": "37.79", "liters": "41.25"},
    ]
    assert row["warnings"] == [{"code": "tank_multiple_owners", "severity": "info", "count": 2}]
    assert row["origins"] == [{"is_organic": True, "certification": "", "certification_name": ""}]
    assert (row["sian_code"], row["retired_at"]) == ("S1", None)


def test_p17_the_tablet_reads_the_reduced_form_without_owners_nor_retired_tanks(client):
    storage = tank(code="B2", sian_code="S2")
    t0b(storage)
    tank(code="B3", retired_at=timezone.now())
    login(client, R.ROLE_TABLET)
    rows = _rows(client.get(TANKS).json())
    assert [row["code"] for row in rows] == ["B2"]
    assert set(rows[0]) == {"id", "code", "name", "sian_code", "free_liters", "origins", "mixed_origin"}  # B5
    assert rows[0]["free_liters"] == "958.75"
    assert "owners" not in json.dumps(rows) and "customer" not in json.dumps(rows)
    assert post(client, TANKS, {"code": "B4", "name": "x", "capacity_liters": "1"}).status_code == 403


@pytest.mark.parametrize("role", (R.ROLE_FORKLIFT, R.ROLE_VIEWER, None))
def test_p17_forklift_viewer_and_anonymous_see_no_tank_movement_or_stock(client, role):
    storage = tank()
    movement = _opening(storage, CustomerFactory(), "10.00")
    login(client, role)
    assert client.get(TANKS).status_code in (401, 403)
    assert client.get(MOVEMENTS).status_code in (401, 403)
    assert client.get(f"{MOVEMENTS}{movement.id}/").status_code in (401, 403)
    assert client.get(POLICY).status_code in (401, 403)


def test_p17_the_tank_list_costs_the_same_queries_for_1_and_20_tanks(office):
    def count():
        with CaptureQueriesContext(connection) as queries:
            assert office.get(TANKS, {"page_size": 50}).status_code == 200
        return len(queries)

    t0b(tank())
    one = count()
    for _ in range(19):
        t0b(tank())
    assert count() == one


def test_only_the_admins_retire_a_tank_and_a_retired_tank_takes_no_milling(client):
    storage = tank()
    login(client, R.ROLE_OFFICE)
    assert patch(client, f"{TANKS}{storage.id}/", {"retired_at": timezone.now().isoformat()}).status_code == 403
    assert patch(client, f"{TANKS}{storage.id}/", {"sian_code": "S9"}).status_code == 200
    login(client, R.ROLE_ADMIN)
    response = patch(client, f"{TANKS}{storage.id}/", {"retired_at": timezone.now().isoformat()})
    assert response.status_code == 200 and response.json()["retired_at"] is not None
    event = AuditEvent.objects.filter(event_type="tank.updated").latest("id")
    assert "retired_at" in event.payload["fields"] and event.after["retired_at"] is not None
    with pytest.raises(stock.StockError) as refused:
        t0b(storage)
    assert refused.value.code == "tank_retired"
    assert patch(client, f"{TANKS}{storage.id}/", {"retired_at": None}).json()["retired_at"] is None


def test_a_tank_with_movements_or_a_t0b_milling_is_not_deleted(office):
    storage = tank()
    t0b(storage)
    response = office.delete(f"{TANKS}{storage.id}/")
    assert (response.status_code, response.json()["code"]) == (409, "tank_in_use")
    assert StorageTank.objects.filter(pk=storage.id).exists()
    empty = tank()
    assert office.delete(f"{TANKS}{empty.id}/").status_code == 204


# --- ADM2-P07: immutability ------------------------------------------------------------------------


def test_p07_movements_are_never_created_edited_or_deleted_through_the_api(office):
    storage = tank()
    movement = _opening(storage, CustomerFactory(), "10.00")
    before = TM.objects.count()
    created = post(office, MOVEMENTS, {"storage_tank_id": storage.id, "movement_type": "load", "liters": "1"})
    replaced = put(office, f"{MOVEMENTS}{movement.id}/", {"liters": "3.00"})
    changed = patch(office, f"{MOVEMENTS}{movement.id}/", {"liters": "3.00"})
    deleted = office.delete(f"{MOVEMENTS}{movement.id}/")
    for response in (created, replaced, changed, deleted):
        assert (response.status_code, response.json()["code"]) == (405, "movement_immutable")
    movement.refresh_from_db()
    assert (TM.objects.count(), movement.kg, movement.liters) == (before, D("10.00"), D("10.92"))


# --- movements list ---------------------------------------------------------------------------------


def test_the_movements_list_filters_by_tank_owner_kind_ticket_and_local_dates(office):
    first, second = tank(), tank()
    ticket, _batch = t0b(first)
    customer = CustomerFactory()
    in_second = _opening(second, customer, "10.00")
    mill = _opening(first, None, "1.00")

    def ids(**params):
        return [row["id"] for row in _rows(office.get(MOVEMENTS, params).json())]

    load = TM.objects.get(kind="milling_load")
    assert ids(tank=second.id) == [in_second.id]
    assert ids(owner=customer.id) == [in_second.id]
    assert ids(owner="mill") == [mill.id]
    assert ids(kind="milling_load") == [load.id]
    assert ids(ticket=ticket.id) == [load.id]
    today = timezone.localdate().isoformat()
    assert set(ids(date_from=today, date_to=today)) == {load.id, in_second.id, mill.id}
    assert ids(date_to=(timezone.localdate() - timedelta(days=1)).isoformat()) == []
    row = office.get(f"{MOVEMENTS}{load.id}/").json()
    assert (row["kind"], row["kg"], row["liters"], row["signed_kg"], row["owner"]["customer_id"], row["ticket_id"]) == (
        "milling_load", "37.79", "41.25", "37.79", ticket.customer_id, ticket.id)
    assert (row["storage_tank"]["id"], row["reversible"], row["source_action"], row["reversed_by_id"]) == (
        first.id, False, "change_destination", None)


def test_the_movements_list_costs_the_same_queries_for_1_and_20_rows(office):
    storage = tank(capacity_liters=D("10000.00"))

    def count():
        with CaptureQueriesContext(connection) as queries:
            assert office.get(MOVEMENTS, {"page_size": 50}).status_code == 200
        return len(queries)

    customer = CustomerFactory()
    movement = _opening(storage, customer, "100.00")
    one = count()
    stock.reverse(movement, reason="Giacenza iniziale da rifare", actor=None)
    others = [CustomerFactory() for _ in range(9)]
    for other in others:
        _opening(storage, other, "1.00")
        stock.withdraw(customer=other, tank=storage, kg=D("0.10"), actor=None)
    assert TM.objects.count() >= 20
    assert count() == one


# --- the stock policy (§1.3) ------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_stock_policy_is_read_by_the_queue_operators_and_written_by_the_admins(client, role):
    login(client, role)
    readers = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET)
    read = client.get(POLICY)
    assert read.status_code == (200 if role in readers else 403)
    written = patch(client, POLICY, {"default_milling_destination": "t0b"})
    assert written.status_code == (200 if role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN) else 403)


def test_the_tablet_reads_only_the_default_destination_of_the_stock_policy(client):
    login(client, R.ROLE_TABLET)
    assert client.get(POLICY).json() == {"default_milling_destination": "t0a"}
    login(client, R.ROLE_OFFICE)
    assert set(client.get(POLICY).json()) == {*AdminPolicy.SECTIONS["stock"], "updated_at", "updated_by", "sian_reg_days"}


def test_the_stock_policy_patch_validates_its_section_and_audits(client):
    login(client, R.ROLE_ADMIN)
    assert client.get(POLICY).json() | {"updated_at": None} == {
        "default_milling_destination": "t0a", "multi_owner_tank_policy": "warn", "stock_adjustment_roles": "admins",
        # the domain review: B1 the tank of the molenda required, B3 the SIAN term and its broadband exemption
        "molenda_tank_required": True, "mixed_origin_tank_policy": "confirm", "sian_no_broadband": False, "sian_reg_days": 6,
        "updated_at": None, "updated_by": None,
    }
    for body, field in (({"self_use_policy": "block"}, "self_use_policy"), ({"multi_owner_tank_policy": "maybe"}, "multi_owner_tank_policy"),
                        ({"molenda_tank_required": "yes"}, "molenda_tank_required"), ({"stock_adjustment_roles": "everyone"}, "stock_adjustment_roles"),
                        ({"mixed_origin_tank_policy": "block"}, "mixed_origin_tank_policy")):
        response = patch(client, POLICY, body)
        assert (response.status_code, response.json()["code"]) == (400, "invalid_policy") and field in response.json()["errors"]
    mixed = patch(client, POLICY, {"mixed_origin_tank_policy": "warn"})
    assert (mixed.status_code, mixed.json()["mixed_origin_tank_policy"]) == (200, "warn")
    assert AdminPolicy.get_current().mixed_origin_tank_policy == "warn"
    first = AuditEvent.objects.get(event_type="policy.changed")
    assert (first.payload, first.before["mixed_origin_tank_policy"], first.after["mixed_origin_tank_policy"]) == (
        {"section": "stock", "fields": ["mixed_origin_tank_policy"]}, "confirm", "warn")
    response = patch(client, POLICY, {"multi_owner_tank_policy": "block", "stock_adjustment_roles": "staff", "molenda_tank_required": False})
    assert response.status_code == 200
    assert (response.json()["multi_owner_tank_policy"], response.json()["updated_by"]) == ("block", client.user.username)
    policy = AdminPolicy.get_current()
    assert (policy.multi_owner_tank_policy, policy.stock_adjustment_roles, policy.molenda_tank_required) == ("block", "staff", False)
    event = AuditEvent.objects.filter(event_type="policy.changed").exclude(pk=first.pk).get()
    assert event.payload == {"section": "stock", "fields": ["molenda_tank_required", "multi_owner_tank_policy", "stock_adjustment_roles"]}
    assert (event.before["multi_owner_tank_policy"], event.after["multi_owner_tank_policy"], event.actor) == ("warn", "block", client.user)


def test_the_stock_policy_roles_follow_staff(client):
    login(client, R.ROLE_ADMIN)
    patch(client, POLICY, {"stock_adjustment_roles": "staff"})
    login(client, R.ROLE_OFFICE)
    storage = tank()
    response = post(client, "/api/v1/stock/opening-balances/", {"tank_id": storage.id, "customer_id": CustomerFactory().id,
                                                                "kg": "1.00", "reason": "Giacenza di avvio del registro"})
    assert response.status_code == 201


@pytest.mark.parametrize("role", STAFF_ROLES)
def test_the_staff_read_tanks_and_movements(client, role):
    _opening(tank(), CustomerFactory(), "1.00")
    login(client, role)
    assert client.get(TANKS).status_code == 200 and client.get(MOVEMENTS).status_code == 200


def test_a_tank_is_edited_with_patch_only_and_movements_have_only_their_reads_and_the_reversal(office):
    storage = tank(name="Botte grande")
    replaced = put(office, f"{TANKS}{storage.id}/", {"code": storage.code, "name": "Rinominata", "capacity_liters": "1000.00"})
    assert replaced.status_code == 405
    assert StorageTank.objects.get(pk=storage.id).name == "Botte grande"
    # DRF adds "head" to a view's actions at its first request: only in a session that already called it
    assert set(resolve(f"{TANKS}{storage.id}/").func.actions) - {"head"} == {"get", "patch", "delete"}
    assert set(resolve(MOVEMENTS).func.actions) - {"head"} == {"get"}
    assert set(resolve(f"{MOVEMENTS}1/").func.actions) - {"head"} == {"get"}
