"""Wave C review fixes (backend): tanks audited through services.tanks (movements immutable since ADM-2), the
customer deletion audited, the weighing deletion published, tank quantities as decimal
strings, the oil parameters readable by the queue operators."""

import json
from decimal import Decimal

import pytest

from oilmill import realtime
from oilmill.models import AuditEvent, Customer, StorageTank, TankMovement, UserProfile, Weighing
from oilmill.tests.factories import CustomerFactory, MillingBatchFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db

TANKS = "/api/v1/storage-tanks/"
MOVEMENTS = "/api/v1/tank-movements/"


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _send(client, method, url, body=None):
    return getattr(client, method)(url, json.dumps(body or {}), content_type="application/json")


def _events(event_type):
    return list(AuditEvent.objects.filter(event_type=event_type).order_by("id"))


# --- tanks -------------------------------------------------------------------------------------


def test_a_tank_is_created_changed_and_deleted_with_an_audit_event_each(client):
    office = _login(client, UserProfile.ROLE_OFFICE)

    created = _send(client, "post", TANKS, {"code": "B1", "name": "Botte Rossi", "capacity_liters": "1000", "notes": "di Mario Rossi"})
    assert created.status_code == 201, created.content
    tank_id = created.json()["id"]
    (event,) = _events("tank.created")
    assert (event.actor, event.target_type, event.target_id) == (office, "storagetank", str(tank_id))
    assert event.after["capacity_liters"] == "1000.00" and event.before is None

    changed = _send(client, "patch", f"{TANKS}{tank_id}/", {"capacity_liters": "1200.50", "notes": "di Luigi Bianchi"})
    assert changed.status_code == 200, changed.content
    (event,) = _events("tank.updated")
    assert event.actor == office and event.payload["fields"] == ["capacity_liters", "notes"]
    assert (event.before["capacity_liters"], event.after["capacity_liters"]) == ("1000.00", "1200.50")

    assert _send(client, "patch", f"{TANKS}{tank_id}/", {"capacity_liters": "1200.50"}).status_code == 200
    assert len(_events("tank.updated")) == 1  # nothing changed: no event

    assert client.delete(f"{TANKS}{tank_id}/").status_code == 204
    (event,) = _events("tank.deleted")
    assert event.actor == office and event.before["code"] == "B1" and event.after is None
    assert not StorageTank.objects.filter(pk=tank_id).exists()

    # the free texts (a tank named after its owner, the notes) never reach the audit
    dumped = json.dumps([[e.payload, e.before, e.after] for e in AuditEvent.objects.filter(event_type__startswith="tank.")])
    assert "Rossi" not in dumped and "Bianchi" not in dumped


def test_a_tank_with_movements_is_not_deleted_and_leaves_no_event(client):
    _login(client, UserProfile.ROLE_ADMIN)
    tank = StorageTank.objects.create(code="B2", name="Botte", capacity_liters=Decimal("500"))
    TankMovement.objects.create(storage_tank=tank, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("10"))

    assert client.delete(f"{TANKS}{tank.id}/").status_code == 409
    assert StorageTank.objects.filter(pk=tank.id).exists()
    assert _events("tank.deleted") == []  # rolled back with the refused delete


def test_movements_are_immutable_and_their_api_writes_nothing(client):
    # ADM-2 (wave E): the generic create, edit and delete are gone (405 movement_immutable);
    # services.stock is the only writer, a mistake is reversed (test_stock.py)
    _login(client, UserProfile.ROLE_OFFICE)
    tank = StorageTank.objects.create(code="B3", name="Botte", capacity_liters=Decimal("500"))
    batch = MillingBatchFactory(ticket__customer=CustomerFactory(full_name="Giuseppina Abbracciavento"))
    movement = TankMovement.objects.create(storage_tank=tank, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("10"))

    created = _send(client, "post", MOVEMENTS, {"storage_tank_id": tank.id, "milling_batch_id": batch.id,
                                                 "movement_type": "load", "liters": "45.5", "notes": "Abbracciavento"})
    changed = _send(client, "patch", f"{MOVEMENTS}{movement.id}/", {"liters": "40.00"})
    deleted = client.delete(f"{MOVEMENTS}{movement.id}/")
    assert [response.status_code for response in (created, changed, deleted)] == [405, 405, 405]
    assert {response.json()["code"] for response in (created, changed, deleted)} == {"movement_immutable"}
    assert list(TankMovement.objects.values_list("id", "liters")) == [(movement.id, Decimal("10.00"))]
    assert not AuditEvent.objects.filter(event_type__startswith="tank_movement.").exists()


@pytest.mark.parametrize("role", [UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER])
def test_tanks_and_movements_are_for_office_staff_only(client, role):
    tank = StorageTank.objects.create(code="B4", name="Botte", capacity_liters=Decimal("500"))
    _login(client, role)

    assert client.get(TANKS).status_code == 403
    assert client.get(MOVEMENTS).status_code == 403
    assert _send(client, "post", TANKS, {"code": "B5", "name": "x", "capacity_liters": "1"}).status_code == 403
    assert _send(client, "patch", f"{TANKS}{tank.id}/", {"name": "y"}).status_code == 403
    assert client.delete(f"{TANKS}{tank.id}/").status_code == 403
    assert _send(client, "post", MOVEMENTS, {"storage_tank_id": tank.id, "movement_type": "load", "liters": "1"}).status_code == 403
    assert StorageTank.objects.count() == 1 and TankMovement.objects.count() == 0
    assert not AuditEvent.objects.filter(event_type__startswith="tank").exists()


def test_the_tablet_reads_the_tanks_only_to_choose_a_t0b_one(client):
    # ADM-2 (wave E, §4.4): the reduced form, no movement, no write
    tank = StorageTank.objects.create(code="B4", name="Botte", capacity_liters=Decimal("500"))
    _login(client, UserProfile.ROLE_TABLET)

    assert client.get(TANKS).status_code == 200
    assert client.get(MOVEMENTS).status_code == 403
    assert _send(client, "post", TANKS, {"code": "B5", "name": "x", "capacity_liters": "1"}).status_code == 403
    assert _send(client, "patch", f"{TANKS}{tank.id}/", {"name": "y"}).status_code == 403
    assert client.delete(f"{TANKS}{tank.id}/").status_code == 403
    assert not AuditEvent.objects.filter(event_type__startswith="tank").exists()


def test_anonymous_cannot_read_or_write_tanks(client):
    assert client.get(TANKS).status_code in (401, 403)
    assert _send(client, "post", TANKS, {"code": "B6", "name": "x", "capacity_liters": "1"}).status_code in (401, 403)
    assert not StorageTank.objects.exists()


def test_invalid_tanks_and_movements_are_a_400_without_an_event(client):
    _login(client, UserProfile.ROLE_OFFICE)
    tank = StorageTank.objects.create(code="B7", name="Botte", capacity_liters=Decimal("500"))

    assert _send(client, "post", TANKS, {"code": "B7", "name": "Doppia", "capacity_liters": "1"}).status_code == 400  # code taken
    assert _send(client, "post", TANKS, {"code": "B8", "name": "x", "capacity_liters": "abc"}).status_code == 400
    # movements are never written through this API any more (ADM-2): 405, never a 400
    assert _send(client, "post", MOVEMENTS, {"storage_tank_id": tank.id, "movement_type": "spill", "liters": "1"}).status_code == 405
    assert not AuditEvent.objects.filter(event_type__startswith="tank").exists()


def test_tank_quantities_are_decimal_strings(client):
    _login(client, UserProfile.ROLE_OFFICE)
    tank = StorageTank.objects.create(code="B9", name="Botte", capacity_liters=Decimal("400.00"))
    empty = StorageTank.objects.create(code="B10", name="Vuota", capacity_liters=Decimal("300.00"))
    TankMovement.objects.create(storage_tank=tank, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("1.00"))
    TankMovement.objects.create(storage_tank=tank, movement_type=TankMovement.TYPE_UNLOAD, liters=Decimal("0.10"))

    body = client.get(TANKS).json()
    rows = {row["id"]: row for row in (body["results"] if isinstance(body, dict) else body)}  # paginated or not

    # 0.90 / 400 = 0.225 % -> 0.2 (half up at one decimal)
    assert (rows[tank.id]["current_liters"], rows[tank.id]["fill_percentage"]) == ("0.90", "0.2")
    assert (rows[empty.id]["current_liters"], rows[empty.id]["fill_percentage"]) == ("0.00", "0.0")


# --- customers -------------------------------------------------------------------------------


def test_deleting_a_customer_is_audited_with_the_actor_and_the_number_only(client):
    admin = _login(client, UserProfile.ROLE_ADMIN)
    customer = CustomerFactory(customer_number="777", full_name="Ottavia Pellegrinotti", tax_code="PLLTTV80A41H501X")

    assert client.delete(f"/api/v1/customers/{customer.id}/").status_code == 204

    (event,) = _events("customer.deleted")
    assert (event.actor, event.target_type, event.target_id) == (admin, "customer", str(customer.id))
    assert event.payload == {"customer_number": "777"}
    dumped = json.dumps([event.payload, event.before, event.after])
    assert "Pellegrinotti" not in dumped and "PLLTTV" not in dumped
    assert not Customer.objects.filter(pk=customer.id).exists()


def test_a_refused_customer_deletion_leaves_no_event(client):
    _login(client, UserProfile.ROLE_ADMIN)
    weighing = WeighingFactory()

    refused = client.delete(f"/api/v1/customers/{weighing.customer_id}/")  # protected: it has a weighing
    assert (refused.status_code, refused.json()["code"]) == (409, "customer_in_use")
    assert Customer.objects.filter(pk=weighing.customer_id).exists() and _events("customer.deleted") == []


def test_a_tablet_cannot_delete_a_customer(client):
    _login(client, UserProfile.ROLE_TABLET)
    customer = CustomerFactory()
    assert client.delete(f"/api/v1/customers/{customer.id}/").status_code == 403
    assert Customer.objects.filter(pk=customer.id).exists() and _events("customer.deleted") == []


# --- weighings -------------------------------------------------------------------------------


@pytest.fixture
def sent(monkeypatch):
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def test_deleting_a_weighing_publishes_its_id_after_the_commit(client, sent, django_capture_on_commit_callbacks):
    _login(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, customer=CustomerFactory(full_name="Ermenegilda Scarcipino"))

    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        assert client.delete(f"/api/v1/weighings/{weighing.id}/").status_code == 204
    assert [payload for _group, payload in sent if payload["event"] == "weighing.deleted"] == []  # not before the commit
    for callback in callbacks:
        callback()

    deleted = [(group, payload) for group, payload in sent if payload["event"] == "weighing.deleted"]
    assert deleted == [("operations", {"event": "weighing.deleted", "id": weighing.id})]
    assert not Weighing.objects.filter(pk=weighing.id).exists()


def test_a_refused_weighing_deletion_publishes_nothing(client, sent, django_capture_on_commit_callbacks):
    _login(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=True)  # validated: administrators only

    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f"/api/v1/weighings/{weighing.id}/").status_code == 403
    assert [payload for _group, payload in sent if payload["event"] == "weighing.deleted"] == []


def test_a_channel_layer_outage_never_breaks_a_weighing_deletion(client, monkeypatch, django_capture_on_commit_callbacks):
    _login(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False)

    def down():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", down)
    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f"/api/v1/weighings/{weighing.id}/").status_code == 204
    assert not Weighing.objects.filter(pk=weighing.id).exists()


# --- app settings ----------------------------------------------------------------------------

OIL_FIELDS = ("oil_density_kg_per_l", "expected_yield_percent")


@pytest.mark.parametrize(
    "role, sees_oil",
    [
        (UserProfile.ROLE_SUPERUSER, True),
        (UserProfile.ROLE_ADMIN, True),
        (UserProfile.ROLE_OFFICE, True),
        (UserProfile.ROLE_TABLET, True),
        (UserProfile.ROLE_FORKLIFT, False),
        (UserProfile.ROLE_VIEWER, False),
        (None, False),
    ],
)
def test_the_oil_parameters_reach_the_queue_operators_only(client, role, sees_oil):
    from oilmill.models import AppConfiguration

    config = AppConfiguration.get_current()
    config.expected_yield_percent = Decimal("14.5")
    config.save()
    if role is not None:
        _login(client, role)

    body = client.get("/api/v1/app-settings/").json()

    if sees_oil:
        assert (body["oil_density_kg_per_l"], body["expected_yield_percent"]) == ("0.9160", "14.50")
    else:
        assert not set(OIL_FIELDS) & set(body)
    if role == UserProfile.ROLE_TABLET:
        # still the public branding plus the two parameters: no prices, no secrets
        assert "member_price_per_kg" not in body and "mill_name" in body


def test_a_tablet_reads_a_missing_expected_yield_as_null(client):
    _login(client, UserProfile.ROLE_TABLET)
    body = client.get("/api/v1/app-settings/").json()
    assert body["expected_yield_percent"] is None and body["oil_density_kg_per_l"] == "0.9160"
