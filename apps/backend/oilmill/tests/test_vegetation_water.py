"""WG-S, the vegetation water: the containers, the estimate of a milling and the measure that
prevails, the exits (as waste only with EER, FIR and its file), the transfers and reversals, the
FIFO age and the reconciliation item AV_STORAGE_OVER_30_DAYS (docs/specs/parere-ondata-g.md §2.3,
§2.5, §2.6 S-07, S-11, S-14)."""

import threading
from datetime import date
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    Campaign,
    ReconciliationItem,
    UserProfile,
    VegetationWaterContainer,
    VegetationWaterMovement,
)
from oilmill.services import reconciliation, vegetation_water
from oilmill.tests import pomace_helpers as h
from oilmill.tests.factories import AdminPolicyFactory, ProcessingLineFactory, VegetationWaterContainerFactory

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
VWM = VegetationWaterMovement
CONTAINERS = "/api/v1/vegetation-water/containers/"
MOVEMENTS = "/api/v1/vegetation-water/movements/"
TRANSFERS = "/api/v1/vegetation-water/transfers/"
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}


@pytest.fixture(autouse=True)
def timeline(monkeypatch):
    h.setup(monkeypatch)


@pytest.fixture
def office(client):
    return h.login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return h.login(Client(), R.ROLE_ADMIN)


def load(container, m3, when):
    return VWM.objects.create(container=container, kind=VWM.KIND_OPENING_BALANCE, direction=VWM.DIRECTION_IN, m3=D(m3),
                              occurred_at=when, campaign=Campaign.for_date(when.date()), reason="Giacenza iniziale")


def stock(container):
    return str(vegetation_water.stock(container.id))


def test_s07_a_three_phase_milling_of_2000_kg_puts_2_m3_in_the_default_container():
    h.three_phase_line()
    container = h.default_container()
    _ticket, batch = h.complete(olives="2000.00")
    movement = VWM.objects.get(milling_batch=batch)
    assert (movement.kind, str(movement.m3), movement.measured, movement.container_id) == ("production", "2.000", False, container.id)
    assert stock(container) == "2.000"
    event = AuditEvent.objects.get(event_type="vegetation_water.movement_recorded")
    assert (event.payload["m3"], event.payload["ratio"]) == ("2.000", "1.000")


def test_the_line_ratio_overrides_the_estimate_and_without_line_or_container_nothing_is_recorded():
    h.three_phase_line(vegetation_water_m3_per_t=D("0.800"))
    container = h.default_container()
    _ticket, batch = h.complete(olives="2500.00")
    assert str(VWM.objects.get(milling_batch=batch).m3) == "2.000"
    container.is_default = False
    container.save()
    _ticket, other = h.complete(olives="1000.00")
    assert not VWM.objects.filter(milling_batch=other).exists()
    ProcessingLineFactory(extraction_system="")  # two active lines: the milling has none
    h.default_container(code="VX")
    _ticket, third = h.complete(olives="1000.00")
    assert not VWM.objects.filter(milling_batch=third).exists()


def test_the_measure_prevails_over_the_estimate(office):
    h.three_phase_line()
    container = h.default_container()
    _ticket, batch = h.complete(olives="2000.00")
    response = h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "production", "m3": "2.350",
                                          "milling_batch_id": batch.id})
    assert response.status_code == 201, response.content
    assert response.json()["measured"] is True
    assert stock(container) == "2.350"
    assert VWM.objects.filter(milling_batch=batch, kind=VWM.KIND_REVERSAL).count() == 1
    estimate = VWM.objects.get(milling_batch=batch, kind=VWM.KIND_PRODUCTION, measured=False)
    refused = h.post(h.login(Client(), R.ROLE_ADMIN), f"{MOVEMENTS}{estimate.id}/reverse/", {"reason": h.REASON}).json()
    assert refused["code"] in ("already_reversed", "use_source_action")


def test_s14_a_waste_exit_needs_eer_fir_and_its_file_and_never_more_than_the_stock(office):
    container = h.default_container()
    load(container, "10.000", h.NOW)
    response = h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "waste_exit", "m3": "4.000"})
    assert (response.status_code, response.json()["code"]) == (400, "fir_required")
    assert response.json()["missing"] == ["eer_code", "fir_number", "fir_file"]
    upload = SimpleUploadedFile("fir.pdf", b"%PDF-1.4 fir", content_type="application/pdf")
    response = office.post(MOVEMENTS, {"container_id": container.id, "kind": "waste_exit", "m3": "11.000", "eer_code": "020399",
                                       "fir_number": "FIR-7", "fir_file": upload})
    assert (response.status_code, response.json()["code"], response.json()["available_m3"]) == (409, "stock_negative", "10.000")
    upload = SimpleUploadedFile("fir.pdf", b"%PDF-1.4 fir", content_type="application/pdf")
    response = office.post(MOVEMENTS, {"container_id": container.id, "kind": "waste_exit", "m3": "4.000", "eer_code": "020399",
                                       "fir_number": "FIR-7", "carrier_text": "Trasporti Neri", "fir_file": upload})
    assert response.status_code == 201, response.content
    assert stock(container) == "6.000"
    assert office.get(f"{MOVEMENTS}{response.json()['id']}/fir/").content == b"%PDF-1.4 fir"
    event = AuditEvent.objects.filter(event_type="vegetation_water.movement_recorded").latest("id")
    assert h.no_names(event.payload, "Trasporti Neri")


def test_validation_of_the_movements(office):
    container = h.default_container()
    assert h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "spreading", "m3": "1"}).json()["code"] == "invalid_kind"
    assert h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "loss", "m3": "1.0001"}).json()["code"] == (
        "invalid_decimal")
    assert h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "loss", "m3": "1"}).json()["code"] == "reason_required"
    assert h.post(office, MOVEMENTS, {"container_id": 999, "kind": "loss", "m3": "1", "reason": h.REASON}).json()[
        "code"] == "invalid_container"
    assert h.post(office, MOVEMENTS, {"container_id": container.id, "kind": "production", "m3": "1"}).json()["code"] == (
        "invalid_milling")


def test_a_transfer_carries_the_age_and_is_reversed_whole(office, admin):
    first = h.default_container()
    second = VegetationWaterContainerFactory()
    load(first, "10.000", h.at(2026, 11, 1))
    response = h.post(office, TRANSFERS, {"from_container_id": first.id, "to_container_id": second.id, "m3": "6.000"})
    assert response.status_code == 201, response.content
    assert (stock(first), stock(second)) == ("4.000", "6.000")
    ages = vegetation_water.ages()
    assert ages[second.id] == {"stock_m3": "6.000", "oldest_on": "2026-11-01", "age_days": 24}
    out_id = response.json()["out"]["id"]
    assert h.post(office, f"{MOVEMENTS}{out_id}/reverse/", {"reason": h.REASON}).status_code == 403
    reversed_ = h.post(admin, f"{MOVEMENTS}{out_id}/reverse/", {"reason": h.REASON})
    assert reversed_.status_code == 201, reversed_.content
    assert (stock(first), stock(second)) == ("10.000", "0.000")
    assert h.post(admin, f"{MOVEMENTS}{response.json()['in']['id']}/reverse/", {"reason": h.REASON}).json()["code"] == (
        "already_reversed")
    assert h.post(office, TRANSFERS, {"from_container_id": first.id, "to_container_id": first.id, "m3": "1"}).json()["code"] == (
        "invalid_container")


@pytest.mark.parametrize(("today", "state", "item"), [
    ((2026, 11, 26), "warning", False), ((2026, 12, 1), "warning", False), ((2026, 12, 2), "over", True),
])
def test_s11_the_age_of_the_water_warns_at_25_days_and_opens_the_item_after_30(monkeypatch, office, today, state, item):
    container = h.default_container()
    load(container, "5.000", h.at(2026, 11, 1))
    monkeypatch.setattr(timezone, "now", lambda: h.at(*today))
    payload = office.get(f"{CONTAINERS}{container.id}/").json()
    assert (payload["age_state"], payload["oldest_on"], payload["warning_days"], payload["storage_max_days"]) == (
        state, "2026-11-01", 25, 30)
    reconciliation.scan()
    items = ReconciliationItem.objects.filter(code="AV_STORAGE_OVER_30_DAYS", status="open")
    assert items.exists() is item
    if item:
        found = items.get()
        assert (found.severity, found.vegetation_water_container_id, found.subject_key) == (
            "high", container.id, f"vegetation_water_container:{container.id}")
        assert found.details == {"container_id": container.id, "age_days": 31, "max_days": 30, "stock_m3": "5.000",
                                 "oldest_on": "2026-11-01"}
        listing = office.get("/api/v1/reconciliation/items/?code=AV_STORAGE_OVER_30_DAYS").json()
        assert listing["results"][0]["vegetation_water_container"]["code"] == container.code
        assert "open_vegetation_water" in listing["results"][0]["actions"]
        # the water sent away resolves it at once
        upload = SimpleUploadedFile("fir.pdf", b"%PDF fir", content_type="application/pdf")
        response = office.post(MOVEMENTS, {"container_id": container.id, "kind": "waste_exit", "m3": "5.000", "eer_code": "020399",
                                           "fir_number": "FIR-8", "fir_file": upload})
        assert response.status_code == 201, response.content
        assert ReconciliationItem.objects.get(pk=found.pk).status == "resolved"


def test_the_fifo_age_follows_the_oldest_water_left():
    container = h.default_container()
    load(container, "3.000", h.at(2026, 10, 1))
    load(container, "5.000", h.at(2026, 11, 20))
    VWM.objects.create(container=container, kind=VWM.KIND_LOSS, direction=VWM.DIRECTION_OUT, m3=D("3.500"), occurred_at=h.NOW,
                       campaign=Campaign.for_date(h.TODAY), reason="Evaporazione stimata")
    assert vegetation_water.ages()[container.id] == {"stock_m3": "4.500", "oldest_on": "2026-11-20", "age_days": 5}


def out(container, m3, when, kind=VWM.KIND_LOSS):
    return VWM.objects.create(container=container, kind=kind, direction=VWM.DIRECTION_OUT, m3=D(m3), occurred_at=when,
                              campaign=Campaign.for_date(when.date()), reason="Calo verificato")


def test_5_a_backdated_exit_never_takes_water_that_arrived_after_it_nor_that_left_later(office):
    container = h.default_container(storage_notice_ref="Prot. 9")
    load(container, "10.000", h.at(2026, 11, 20))
    out(container, "8.000", h.at(2026, 11, 24))
    body = {"container_id": container.id, "kind": "loss", "reason": h.REASON}
    # 10 m³ on the 22nd, but the 8 of the 24th would find only 5: 2 can still leave on the 22nd
    response = h.post(office, MOVEMENTS, {**body, "m3": "5.000", "occurred_at": "2026-11-22"})
    assert (response.status_code, response.json()["code"], response.json()["available_m3"], response.json()["day"]) == (
        409, "stock_negative", "2.000", "2026-11-24")
    # before the water arrived: nothing
    response = h.post(office, MOVEMENTS, {**body, "m3": "1.000", "occurred_at": "2026-11-19"})
    assert (response.status_code, response.json()["available_m3"], response.json()["day"]) == (409, "0.000", "2026-11-19")
    assert h.post(office, MOVEMENTS, {**body, "m3": "2.000", "occurred_at": "2026-11-22"}).status_code == 201
    assert stock(container) == "0.000" and container.id not in vegetation_water.ages()


def test_5_a_backdated_transfer_and_the_reversal_of_an_inflow_used_later_are_refused(office, admin):
    first = h.default_container(storage_notice_ref="Prot. 9")
    second = VegetationWaterContainerFactory(storage_notice_ref="Prot. 10")
    earlier = load(first, "10.000", h.at(2026, 11, 20))
    out(first, "6.000", h.at(2026, 11, 22))
    load(first, "10.000", h.at(2026, 11, 24))
    response = h.post(office, TRANSFERS, {"from_container_id": first.id, "to_container_id": second.id, "m3": "5.000",
                                          "occurred_at": "2026-11-21"})
    assert (response.status_code, response.json()["available_m3"], response.json()["day"]) == (409, "4.000", "2026-11-22")
    # 14 m³ today, but without the 10 of the 20th the 6 of the 22nd had no water
    response = h.post(admin, f"{MOVEMENTS}{earlier.id}/reverse/", {"reason": h.REASON})
    assert (response.status_code, response.json()["code"], response.json()["day"]) == (409, "stock_negative", "2026-11-22")
    assert not VWM.objects.filter(reverses=earlier).exists()
    assert vegetation_water.ages()[first.id]["stock_m3"] == stock(first) == "14.000"


def test_5_the_measure_dates_the_milling_and_never_leaves_less_than_what_already_left(office):
    h.three_phase_line()
    container = h.default_container(storage_notice_ref="Prot. 9")
    _ticket, batch = h.complete(olives="2000.00")  # 2.000 estimated at the completion
    out(container, "1.500", h.at(2026, 11, 25, 11))
    body = {"container_id": container.id, "kind": "production", "milling_batch_id": batch.id}
    response = h.post(office, MOVEMENTS, {**body, "m3": "1.000"})
    assert (response.status_code, response.json()["code"], response.json()["available_m3"]) == (409, "stock_negative", "0.500")
    assert VWM.objects.filter(milling_batch=batch, kind=VWM.KIND_REVERSAL).count() == 0  # the estimate stays
    response = h.post(office, MOVEMENTS, {**body, "m3": "1.600"})
    assert response.status_code == 201, response.content
    assert response.json()["occurred_at"] == timezone.localtime(batch.completed_at).isoformat()
    assert vegetation_water.ages()[container.id]["stock_m3"] == stock(container) == "0.100"


def test_5_a_reopened_milling_keeps_the_water_already_used_after_it():
    from oilmill.models import MillingBatch, QueueTicket
    from oilmill.services import queue as queue_service
    from oilmill.tests.factories import QueueTicketFactory, WeighingFactory

    h.three_phase_line()
    container = h.default_container(storage_notice_ref="Prot. 9")
    customer = h.sian_helpers.producer()
    weighing = WeighingFactory(customer=customer, net_kg=D("1000.000"), occurred_at=h.NOW)
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_MILLING, olives_kg=D("1000.00"), weighings=[weighing])
    MillingBatch.objects.create(ticket=ticket, started_at=h.NOW)
    queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=None)
    estimate = VWM.objects.get(ticket=ticket, kind=VWM.KIND_PRODUCTION)  # 1.000 m³ at 10:00
    out(container, "1.000", h.at(2026, 11, 25, 11))
    load(container, "1.000", h.at(2026, 11, 25, 12))  # 1 m³ today: but the exit of 11:00 took the milling's
    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=None)
    assert VWM.objects.filter(pk=estimate.pk).exists()
    assert vegetation_water.ages()[container.id]["stock_m3"] == stock(container) == "1.000"


def test_s6_a_container_without_the_storage_notice_warns_when_it_receives_water(office, admin):
    bare = VegetationWaterContainerFactory()
    noticed = VegetationWaterContainerFactory(storage_notice_ref="Prot. 77", storage_notice_date=date(2026, 9, 1))
    missing = {"code": "storage_notice_missing", "severity": "warning", "container_id": bare.id}
    response = h.post(admin, MOVEMENTS, {"container_id": bare.id, "kind": "opening_balance", "m3": "5.000", "reason": h.REASON})
    assert response.status_code == 201 and response.json()["warnings"] == [missing]
    response = h.post(admin, MOVEMENTS, {"container_id": noticed.id, "kind": "opening_balance", "m3": "5.000", "reason": h.REASON})
    assert response.json()["warnings"] == []
    assert h.post(office, TRANSFERS, {"from_container_id": bare.id, "to_container_id": noticed.id, "m3": "1"}).json()["warnings"] == []
    assert h.post(office, TRANSFERS, {"from_container_id": noticed.id, "to_container_id": bare.id, "m3": "1"}).json()["warnings"] == [
        missing]
    flags = {row["id"]: row["storage_notice_missing"] for row in office.get(CONTAINERS).json()}
    assert (flags[bare.id], flags[noticed.id]) == (True, False)
    h.three_phase_line()
    bare.is_default = True
    bare.save()
    _ticket, batch = h.complete(olives="1000.00")
    VWM.objects.filter(milling_batch=batch).delete()  # the hook ran: run it again to read its warnings
    warnings = vegetation_water.on_milling_completed(batch, ticket=batch.ticket, actor=None)
    assert missing in warnings


def test_containers_crud_and_the_single_default(office):
    response = h.post(office, CONTAINERS, {"code": "V1", "name": "Vasca 1", "volume_m3": "80.000", "comune_code": "072006",
                                           "is_default": True})
    assert response.status_code == 201, response.content
    first = response.json()["id"]
    second = h.post(office, CONTAINERS, {"code": "V2", "name": "Vasca 2", "volume_m3": "40", "is_default": True}).json()["id"]
    assert list(VegetationWaterContainer.objects.filter(is_default=True).values_list("id", flat=True)) == [second]
    assert h.post(office, CONTAINERS, {"code": "V1", "name": "Doppia", "volume_m3": "1"}).json()["code"] == "duplicate_code"
    assert h.post(office, CONTAINERS, {"code": "V3", "name": "X", "volume_m3": "1", "comune_code": "72006"}).json()["code"] == (
        "invalid_comune_code")
    response = h.patch(office, f"{CONTAINERS}{first}/", {"is_active": False, "storage_notice_ref": "Prot. 123",
                                                          "storage_notice_date": "2026-10-01"})
    assert response.status_code == 200, response.content
    assert (response.json()["is_active"], response.json()["storage_notice_date"]) == (False, "2026-10-01")
    listing = office.get(f"{CONTAINERS}?include_inactive=false").json()
    assert [row["code"] for row in listing] == ["V2"]


def test_permissions_by_role():
    container = h.default_container()
    for role in h.ROLES:
        client = Client()
        h.login(client, role)
        allowed = role in STAFF
        assert client.get(CONTAINERS).status_code == (200 if allowed else 403)
        response = h.post(client, MOVEMENTS, {"container_id": container.id, "kind": "opening_balance", "m3": "1.000",
                                              "reason": h.REASON})
        assert response.status_code == (201 if role in ADMINS else 403), role
    assert Client().get(CONTAINERS).status_code in (401, 403)


def test_the_opening_balance_of_the_water_follows_stock_adjustment_roles_as_the_pomace(office, admin):
    container = h.default_container()
    body = {"container_id": container.id, "kind": "opening_balance", "m3": "1.000", "reason": h.REASON}
    assert h.post(office, MOVEMENTS, body).status_code == 403
    assert not VWM.objects.filter(kind=VWM.KIND_OPENING_BALANCE).exists()
    assert h.post(admin, MOVEMENTS, body).status_code == 201
    AdminPolicyFactory(stock_adjustment_roles="staff")
    assert h.post(office, MOVEMENTS, body).status_code == 201
    assert VWM.objects.filter(kind=VWM.KIND_OPENING_BALANCE).count() == 2


@pytest.mark.django_db(transaction=True)
def test_two_exits_at_once_never_take_the_container_below_zero(monkeypatch):
    h.setup(monkeypatch)
    container = VegetationWaterContainerFactory()
    load(container, "5.000", h.NOW)
    actor = h.user(R.ROLE_OFFICE)
    barrier = threading.Barrier(2)
    outcomes = []

    def run():
        close_old_connections()
        try:
            barrier.wait()
            vegetation_water.record_movement({"container_id": container.id, "kind": "loss", "m3": "3.000", "reason": h.REASON},
                                             actor=actor)
            outcomes.append("ok")
        except vegetation_water.PomaceError as exc:
            outcomes.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=run) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(outcomes) == ["ok", "stock_negative"]
    assert stock(container) == "2.000"
