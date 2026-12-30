"""WG-Q: the "a freddo" (docs/specs/parere-ondata-g.md §1.2, §1.4, §1.5 Q-10…Q-15): the temperature
readings by hand and from a probe (``Authorization: Device`` with the scope ``temperature``,
``(source, source_ref)`` idempotent, voided and never edited), the eligibility of a milling at its
completion and at every later reading, the flags of its T0A/T0B draft by the policy and the
office's PATCH, the processing lines editor, the propagation in the tanks (``cold_after``) and a
race of readings on one milling."""

import json
import threading
from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from oilmill.device_auth import issue_device_token
from oilmill.models import (
    AuditEvent,
    MillingBatch,
    MillingTemperatureReading,
    ProcessingLine,
    QueueTicket,
    TankMovement,
    VegetationWaterMovement,
)
from oilmill.services import quality_cold, stock
from oilmill.services import queue as queue_service
from oilmill.services.quality_common import QualityError
from oilmill.tests import quality_helpers as qh
from oilmill.tests import sian_helpers as sh
from oilmill.tests.factories import (
    BottlingRunFactory,
    QueueTicketFactory,
    UserFactory,
    VegetationWaterMovementFactory,
    WeighingFactory,
)

D = qh.D
R = MillingTemperatureReading
Q = QueueTicket
READINGS = "/api/v1/quality/temperature-readings/"
INGEST = f"{READINGS}ingest/"
LINES = "/api/v1/processing-lines/"
OPS = "/api/v1/sian/operations/"
PROBE_KEY = "probe-key-0123456789abcdefghij"
REASON = "Sonda tarata male, lettura errata"


@pytest.fixture(autouse=True)
def _time(db, monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()


def milling(*, customer=None, started=None):
    """A partita milling now (started two hours ago), not completed: ``(ticket, batch)``."""
    customer = customer or sh.producer()
    weighing = WeighingFactory(customer=customer, net_kg=D("400.00"), occurred_at=sh.NOW - timedelta(hours=3))
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_MILLING, olives_kg=D("400.00"), weighings=[weighing])
    batch = MillingBatch.objects.create(ticket=ticket, started_at=started or sh.NOW - timedelta(hours=2))
    return ticket, batch


def read(batch, celsius, *, minutes_ago=60, point="malaxer_paste", actor=None):
    reading, _warnings = quality_cold.record_reading({
        "milling_batch_id": batch.id, "point": point, "celsius": celsius,
        "measured_at": (sh.NOW - timedelta(minutes=minutes_ago)).isoformat(),
    }, actor=actor)
    return reading


def finish(ticket, *, destination="t0a", storage=None, kg="48.00"):
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None, oil_kg=D(kg), destination=destination,
                             tank_id=storage.id if storage is not None else None)
    return MillingBatch.objects.get(ticket=ticket)


# --- eligibility and the T0A draft (Q-10…Q-14) ---------------------------------------------------


def test_q10_a_centrifuge_under_27_degrees_suggests_the_cold_extraction():
    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_2PH)
    qh.declare()
    ticket, batch = milling()
    for celsius, minutes in (("24.0", 100), ("26.9", 60), ("25.5", 30)):
        read(batch, celsius, minutes_ago=minutes)
    batch = finish(ticket)
    assert (batch.cold_status, batch.cold_max_c, batch.cold_reasons) == ("eligible", D("26.9"), [])
    t0a = sh.batch_line(batch)
    assert (t0a.code.code, t0a.cold_extraction, t0a.first_cold_pressing) == ("T0A", True, False)
    event = AuditEvent.objects.filter(event_type="quality.cold_evaluated").latest("id")
    assert (event.payload["cold_status"], event.payload["cold_max_c"], event.payload["cause"]) == ("eligible", "26.9", "completed")


def test_q11_27_degrees_is_not_below_and_the_flag_cannot_be_set(client):
    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_3PH)
    qh.declare()
    ticket, batch = milling()
    read(batch, "25.0", minutes_ago=90)
    read(batch, "27.0", minutes_ago=30)
    batch = finish(ticket)
    assert (batch.cold_status, batch.cold_max_c, batch.cold_reasons) == ("not_eligible", D("27.0"), ["max_at_or_above"])
    t0a = sh.batch_line(batch)
    assert (t0a.cold_extraction, t0a.first_cold_pressing) == (False, False)
    office = sh.login(client, "office")
    refused = sh.patch(office, f"{OPS}{t0a.id}/", {"cold_extraction": True, "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "cold_not_supported")
    allowed = sh.patch(office, f"{OPS}{t0a.id}/", {"cold_extraction": False, "notes": "Senza menzione", "reason": REASON})
    assert allowed.status_code == 200, allowed.content


def test_q12_a_press_allows_only_the_first_cold_pressing(client):
    qh.cold_line(ProcessingLine.SYSTEM_PRESS)
    qh.declare()
    ticket, batch = milling()
    read(batch, "25.0", point="press")
    batch = finish(ticket)
    t0a = sh.batch_line(batch)
    assert (batch.cold_status, t0a.first_cold_pressing, t0a.cold_extraction) == ("eligible", True, False)
    office = sh.login(client, "office")
    mismatch = sh.patch(office, f"{OPS}{t0a.id}/", {"cold_extraction": True, "reason": REASON})
    assert (mismatch.status_code, mismatch.json()["code"]) == (409, "cold_flag_system_mismatch")
    # the mention is optional: the office takes it away, and puts it back
    assert sh.patch(office, f"{OPS}{t0a.id}/", {"first_cold_pressing": False, "reason": REASON}).status_code == 200
    assert sh.patch(office, f"{OPS}{t0a.id}/", {"first_cold_pressing": True, "reason": REASON}).status_code == 200


def test_q13_without_the_declaration_no_flag(client):
    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_2PH)
    ticket, batch = milling()
    read(batch, "22.0")
    batch = finish(ticket)
    assert (batch.cold_status, batch.cold_reasons) == ("not_eligible", ["declaration_missing"])
    t0a = sh.batch_line(batch)
    assert t0a.cold_extraction is False
    office = sh.login(client, "office")
    refused = sh.patch(office, f"{OPS}{t0a.id}/", {"cold_extraction": True, "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "cold_declaration_missing")
    # a declaration withdrawn before the milling counts as none
    qh.declare(withdrawn=sh.TODAY - timedelta(days=1))
    ticket, other = milling()
    read(other, "22.0")
    assert finish(ticket).cold_reasons == ["declaration_missing"]


def test_q14_no_reading_then_a_late_one_updates_the_draft_only_while_it_is_a_draft():
    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_2PH)
    qh.declare()
    ticket, batch = milling()
    batch = finish(ticket)
    assert (batch.cold_status, batch.cold_max_c, batch.cold_reasons) == ("not_eligible", None, ["no_readings"])
    assert sh.batch_line(batch).cold_extraction is False
    late = read(batch, "24.0", minutes_ago=30)  # measured during the milling, recorded after the completion
    batch.refresh_from_db()
    assert (batch.cold_status, batch.cold_max_c) == ("eligible", D("24.0"))
    assert sh.batch_line(batch).cold_extraction is True
    # voided: back to not eligible, the draft loses the flag
    quality_cold.void_reading(late.id, reason=REASON, actor=None)
    batch.refresh_from_db()
    assert (batch.cold_status, sh.batch_line(batch).cold_extraction) == ("not_eligible", False)
    # a confirmed line does not take a new suggestion
    read(batch, "23.0", minutes_ago=20)
    line = sh.batch_line(batch)
    assert line.cold_extraction is True
    sh.confirm_all([line], UserFactory(role="admin"), acknowledge=("code_unverified", "document_required", "older_drafts_pending"))
    line.refresh_from_db()
    assert line.status == "confirmed"
    reading = MillingTemperatureReading.objects.filter(milling_batch=batch, voided_at__isnull=True).get()
    quality_cold.void_reading(reading.id, reason=REASON, actor=None)
    line.refresh_from_db()
    # the flag no longer allowed goes, and the confirmation with it
    assert (line.cold_extraction, line.status, line.needs_review) == (False, "draft", True)


def test_a_line_without_system_and_the_policy_off():
    qh.seed()
    qh.declare()
    ProcessingLine.objects.exclude(code="L1").update(is_active=False)
    ticket, batch = milling()
    read(batch, "22.0")
    batch = finish(ticket)
    assert batch.cold_reasons == ["line_system_unset"]
    qh.cold_line(ProcessingLine.SYSTEM_PERCOLATION)
    qh.policy(cold_flag_mode="off")
    ticket, batch = milling()
    read(batch, "22.0")
    batch = finish(ticket)
    t0a = sh.batch_line(batch)
    assert (batch.cold_status, t0a.cold_extraction) == ("eligible", False)  # eligible, never set by the system
    assert quality_cold.cold_flag_refusal(batch.id, "cold_extraction") is None  # the office may set it


def test_a_reopened_milling_is_unknown_until_completed_again():
    qh.cold_line()
    qh.declare()
    qh.policy(oil_edit_lock="delivery")  # the oil stays editable until the delivery: the milling reopens
    ticket, batch = milling()
    read(batch, "22.0")
    finish(ticket)
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=None)
    batch.refresh_from_db()
    assert (batch.cold_status, batch.cold_max_c, batch.cold_reasons) == ("unknown", None, [])


# --- readings ---------------------------------------------------------------------------------


def test_manual_readings_validation_roles_and_void(client):
    qh.cold_line()
    _ticket, batch = milling()
    office = sh.login(client, "office")
    body = {"milling_batch_id": batch.id, "point": "decanter_inlet", "celsius": "24.5", "measured_at": sh.NOW.isoformat()}
    response = sh.post(office, READINGS, body)
    assert response.status_code == 201, response.content
    reading = response.json()["reading"]
    assert (reading["celsius"], reading["source"], reading["line"]["code"]) == ("24.5", "manual", "L1")
    for value in ("-5.1", "60.1"):
        refused = sh.post(office, READINGS, {**body, "celsius": value})
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_value")
    assert sh.post(office, READINGS, {**body, "celsius": "24.55"}).json()["code"] == "invalid_decimal"
    assert sh.post(office, READINGS, {**body, "point": "oven"}).json()["code"] == "invalid_value"
    assert sh.post(office, READINGS, {**body, "measured_at": (sh.NOW + timedelta(hours=1)).isoformat()}).json()["code"] == "invalid_date"
    assert sh.post(office, READINGS, {**body, "source_ref": "M-1"}).status_code == 201
    assert sh.post(office, READINGS, {**body, "source_ref": "M-1"}).json()["code"] == "duplicate_reading"
    # immutable: voided with a reason, never edited
    assert office.patch(f"{READINGS}{reading['id']}/", "{}", content_type="application/json").status_code == 404
    voided = sh.post(office, f"{READINGS}{reading['id']}/void/", {"reason": REASON})
    assert voided.status_code == 200 and voided.json()["voided"] is True
    assert sh.post(office, f"{READINGS}{reading['id']}/void/", {"reason": REASON}).json()["code"] == "already_voided"
    listed = office.get(f"{READINGS}?milling_batch_id={batch.id}&voided=false").json()
    assert listed["count"] == 1
    for role in ("tablet", "forklift", "viewer"):
        user = sh.login(client, role)
        assert user.get(READINGS).status_code == 403
        assert sh.post(user, READINGS, body).status_code == 403
    assert AuditEvent.objects.filter(event_type="quality.reading_recorded").count() == 2
    assert AuditEvent.objects.filter(event_type="quality.reading_voided").count() == 1


def test_the_probe_ingests_with_its_device_token_idempotently(client):
    line = qh.cold_line()
    _ticket, batch = milling()
    issue_device_token("temperature", PROBE_KEY, scopes=["temperature"])
    headers = {"HTTP_AUTHORIZATION": f"Device {PROBE_KEY}"}
    record = {"source_ref": "probe-1/0001", "line": line.code, "point": "malaxer_paste", "celsius": "23.4",
              "measured_at": (sh.NOW - timedelta(minutes=10)).isoformat(), "probe_ref": "PT100-1"}
    payload = {"readings": [record, {**record, "source_ref": "probe-1/0002", "celsius": "99.0"}]}
    response = client.post(INGEST, json.dumps(payload), content_type="application/json", **headers)
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["created"], data["invalid"], data["duplicates"]) == (1, 1, 0)
    assert data["results"][1]["code"] == "invalid_value"
    reading = MillingTemperatureReading.objects.get(source="device")
    assert (reading.milling_batch_id, reading.line_id, reading.celsius) == (batch.id, line.id, D("23.4"))  # the milling running
    again = client.post(INGEST, json.dumps({"readings": [record]}), content_type="application/json", **headers)
    assert again.status_code == 200 and again.json()["duplicates"] == 1
    changed = client.post(INGEST, json.dumps({"readings": [{**record, "celsius": "23.5"}]}), content_type="application/json", **headers)
    assert changed.json()["conflicts"] == 1
    assert MillingTemperatureReading.objects.filter(source="device").count() == 1
    assert client.post(INGEST, json.dumps({"readings": [{**record, "source_ref": ""}]}), content_type="application/json",
                       **headers).json()["results"][0]["code"] == "invalid_value"
    event = AuditEvent.objects.get(event_type="quality.reading_recorded")
    assert event.actor_type == AuditEvent.ACTOR_DEVICE
    # a session, whatever its role, or another device's token: refused
    sh.login(client, "superuser")
    assert client.post(INGEST, json.dumps(payload), content_type="application/json").status_code in (401, 403)
    client.logout()
    issue_device_token("scale", "scale-key-0123456789abcdefghij", allowed_sources=["scale_device"], scopes=["ingest"])
    other = client.post(INGEST, json.dumps(payload), content_type="application/json", HTTP_AUTHORIZATION="Device scale-key-0123456789abcdefghij")
    assert other.status_code == 403
    # and the probe cannot read the office's API
    assert client.get(READINGS, **headers).status_code in (401, 403)


@pytest.mark.django_db(transaction=True)
def test_concurrent_readings_on_one_completed_milling_end_in_one_evaluation(monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()
    qh.cold_line()
    qh.declare()
    ticket, batch = milling()
    batch = finish(ticket)
    assert batch.cold_status == "not_eligible"
    barrier = threading.Barrier(3)
    errors = []

    def worker(celsius, minutes):
        try:
            barrier.wait(timeout=10)
            read(batch, celsius, minutes_ago=minutes)
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(celsius, minutes)) for celsius, minutes in (("22.0", 90), ("26.5", 60), ("24.0", 30))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    batch.refresh_from_db()
    assert (batch.cold_status, batch.cold_max_c) == ("eligible", D("26.5"))
    assert sh.batch_line(batch).cold_extraction is True


# --- the processing lines ---------------------------------------------------------------------


def test_the_processing_lines_editor_is_for_the_administrators(client):
    qh.seed()
    qh.declare()
    admin = sh.login(client, "admin")
    l1 = ProcessingLine.objects.get(code="L1")
    listed = admin.get(LINES).json()
    assert any(item["code"] == "L1" and item["extraction_system"] == "" and
               {warning["code"] for warning in item["warnings"]} >= {"extraction_system_unset"} for item in listed)
    changed = sh.patch(admin, f"{LINES}{l1.id}/", {"extraction_system": "centrifuge_2ph", "capacity_t_per_8h": "12.50"})
    assert changed.status_code == 200, changed.content
    data = changed.json()
    assert (data["extraction_system"], data["capacity_t_per_8h"], data["allowed_flags"]) == (
        "centrifuge_2ph", "12.50", {"cold_extraction": True, "first_cold_pressing": False})
    # changed after the declaration: the declaration is outdated
    assert "cold_declaration_outdated" in {warning["code"] for warning in data["warnings"]}
    assert sh.patch(admin, f"{LINES}{l1.id}/", {"code": "L9"}).json()["code"] == "field_not_editable"
    assert sh.patch(admin, f"{LINES}{l1.id}/", {"extraction_system": "steam"}).json()["code"] == "invalid_value"
    assert sh.patch(admin, f"{LINES}{l1.id}/", {"wet_pomace_kg_per_kg": "1.5"}).json()["code"] == "invalid_value"
    created = sh.post(admin, LINES, {"code": "L2", "name": "Linea a pressa", "extraction_system": "press"})
    assert created.status_code == 201
    assert sh.post(admin, LINES, {"code": "L2", "name": "Doppia"}).json()["code"] == "code_taken"
    event = AuditEvent.objects.filter(event_type="quality.line_updated").latest("id")
    assert (event.payload["fields"], event.actor_id) == (["capacity_t_per_8h", "extraction_system"], admin.user.id)
    office = sh.login(client, "office")
    assert office.get(LINES).status_code == 200
    assert sh.patch(office, f"{LINES}{l1.id}/", {"is_active": False}).status_code == 403
    assert sh.post(office, LINES, {"code": "L3", "name": "Linea 3"}).status_code == 403
    # the tablet picks the line of the queue: id, code and name only
    assert {tuple(row) for row in sh.login(client, "tablet").get(LINES).json()} == {("id", "code", "name")}
    for role in ("forklift", "viewer"):
        assert sh.login(client, role).get(LINES).status_code == 403


def test_the_milling_api_explains_the_eligibility(client):
    qh.cold_line()
    qh.declare()
    ticket, batch = milling()
    read(batch, "26.0")
    finish(ticket)
    office = sh.login(client, "office")
    detail = office.get(f"/api/v1/quality/millings/{batch.id}/").json()
    assert (detail["cold_status"], detail["cold_max_c"], detail["allowed_flags"]["cold_extraction"]) == ("eligible", "26.0", True)
    assert [reading["celsius"] for reading in detail["readings"]] == ["26.0"]
    assert detail["current"]["threshold_c"] == "27.0"
    listed = office.get("/api/v1/quality/millings/?cold_status=eligible").json()
    assert [item["batch_id"] for item in listed["results"]] == [batch.id]
    # the declaration withdrawn: an evaluation on request follows it
    qh.declare(withdrawn=sh.TODAY - timedelta(days=1))
    evaluated = sh.post(office, f"/api/v1/quality/millings/{batch.id}/evaluate/")
    assert (evaluated.json()["cold_status"], evaluated.json()["cold_reasons"]) == ("not_eligible", ["declaration_missing"])
    assert sh.login(client, "viewer").get(f"/api/v1/quality/millings/{batch.id}/").status_code == 403


def _completed(water=None):
    """A milling completed an hour ago; ``water``: ``"live"`` with its production of vegetation water,
    ``"reversed"`` with its production reversed."""
    _ticket, batch = milling()
    MillingBatch.objects.filter(pk=batch.pk).update(completed_at=sh.NOW - timedelta(hours=1))
    if water is not None:
        production = VegetationWaterMovementFactory(milling_batch=batch, ticket=batch.ticket)
        if water == "reversed":
            VegetationWaterMovementFactory(kind=VegetationWaterMovement.KIND_REVERSAL, direction=VegetationWaterMovement.DIRECTION_OUT,
                                           container=production.container, reverses=production)
    return batch


def test_the_queue_operators_read_the_active_lines_by_id_code_and_name(client):
    line = qh.cold_line()
    tablet = sh.login(client, "tablet")
    assert tablet.get(LINES, {"active": "true"}).json() == [{"id": line.id, "code": line.code, "name": line.name}]
    assert sh.post(tablet, LINES, {"code": "L9", "name": "Nuova"}).status_code == 403
    assert sh.login(client, "forklift").get(LINES).status_code == 403


def test_the_millings_completed_without_their_vegetation_water(client, django_assert_max_num_queries):
    milling()  # running: its water comes at the completion
    _completed("live")
    reversed_ = _completed("reversed")
    missing = _completed()
    office = sh.login(client, "office")
    listed = office.get("/api/v1/quality/millings/", {"without_water_production": "1"}).json()
    assert (listed["count"], [item["batch_id"] for item in listed["results"]]) == (2, [missing.id, reversed_.id])
    with CaptureQueriesContext(connection) as unfiltered:
        everything = office.get("/api/v1/quality/millings/", {"without_water_production": "0", "page_size": 2}).json()
    assert (everything["count"], [item["batch_id"] for item in everything["results"]]) == (4, [missing.id, reversed_.id])
    # the same two millings: the filter is one more condition of the same query
    with django_assert_max_num_queries(len(unfiltered)):
        page = office.get("/api/v1/quality/millings/", {"without_water_production": "1", "page_size": 2}).json()
    assert (page["count"], len(page["results"]), page["next"]) == (2, 2, None)


# --- propagation in the tanks (Q-15) ------------------------------------------------------------


def test_q15_a_transfer_of_cold_oil_into_oil_that_is_not_loses_the_flag():
    qh.cold_line()
    qh.declare()
    customer = sh.producer()
    cold_tank, warm_tank = sh.tank(), sh.tank()
    ticket, batch = milling(customer=customer)
    read(batch, "24.0")
    batch = finish(ticket, destination="t0b", storage=cold_tank)
    load = TankMovement.objects.get(ticket=ticket, kind=TankMovement.KIND_MILLING_LOAD)
    assert load.cold_after == {"cold_extraction": True, "first_cold_pressing": False}
    assert quality_cold.tank_cold_state(cold_tank.id) == {"cold_extraction": True, "first_cold_pressing": False}
    warm_ticket, warm_batch = milling(customer=customer)
    read(warm_batch, "29.0")
    finish(warm_ticket, destination="t0b", storage=warm_tank)
    assert quality_cold.tank_cold_state(warm_tank.id) == {"cold_extraction": False, "first_cold_pressing": False}
    movements, warnings = stock.transfer(from_tank=cold_tank, to_tank=warm_tank, owner=customer, kg=D("20.00"),
                                         reason="Travaso per liberare la botte", actor=None)
    into = movements[1]
    into.refresh_from_db()
    assert into.cold_after == {"cold_extraction": False, "first_cold_pressing": False}
    assert {"code": "cold_lost_mixing", "severity": "info", "tank_id": warm_tank.id, "flags": ["cold_extraction"]} in warnings
    # the source keeps its qualification; the lot bottled from the mix is not "a freddo"
    assert quality_cold.tank_cold_state(cold_tank.id)["cold_extraction"] is True
    unload, _w = stock._move(kind=TankMovement.KIND_BOTTLING_UNLOAD, tank=warm_tank, owner=customer, kg=D("10.00"), actor=None)
    run = BottlingRunFactory(order__customer=customer, tank=warm_tank, tank_movement=unload)
    assert quality_cold.run_cold(run) == {"cold_extraction": False, "first_cold_pressing": False}


def test_a_transfer_into_an_empty_tank_keeps_the_flag_and_a_reversal_restores_it():
    qh.cold_line()
    qh.declare()
    customer = sh.producer()
    cold_tank, empty_tank = sh.tank(), sh.tank()
    ticket, batch = milling(customer=customer)
    read(batch, "24.0")
    finish(ticket, destination="t0b", storage=cold_tank)
    movements, warnings = stock.transfer(from_tank=cold_tank, to_tank=empty_tank, owner=customer, kg=D("48.00"),
                                         reason="Travaso nella botte pulita", actor=None)
    assert movements[1].cold_after == {"cold_extraction": True, "first_cold_pressing": False}
    assert not [warning for warning in warnings if warning["code"] == "cold_lost_mixing"]
    assert quality_cold.tank_cold_state(cold_tank.id) is None  # emptied
    # an opening balance (oil of unknown qualification) mixes in: no more flag; reversed: back
    opening, _w = stock.opening_balance(tank=empty_tank, owner=customer, kg=D("5.00"), reason="Giacenza iniziale registrata", actor=None)
    assert quality_cold.tank_cold_state(empty_tank.id)["cold_extraction"] is False
    stock.reverse(opening, reason="Giacenza registrata per errore", actor=None)
    assert quality_cold.tank_cold_state(empty_tank.id)["cold_extraction"] is True


def test_a_late_reading_recomputes_the_tank_of_the_t0b():
    qh.cold_line()
    qh.declare()
    customer = sh.producer()
    storage = sh.tank()
    ticket, batch = milling(customer=customer)
    finish(ticket, destination="t0b", storage=storage)
    load = TankMovement.objects.get(ticket=ticket, kind=TankMovement.KIND_MILLING_LOAD)
    assert load.cold_after == {"cold_extraction": False, "first_cold_pressing": False}
    read(batch, "23.0")
    load.refresh_from_db()
    assert load.cold_after == {"cold_extraction": True, "first_cold_pressing": False}
    assert sh.batch_line(MillingBatch.objects.get(pk=batch.pk), "T0B").cold_extraction is True


def test_a_refresh_leaves_the_movements_before_wave_g_alone():
    customer = sh.producer()
    storage = sh.tank()
    ticket, _batch = milling(customer=customer)
    finish(ticket, destination="t0b", storage=storage)
    load = TankMovement.objects.get(ticket=ticket, kind=TankMovement.KIND_MILLING_LOAD)
    TankMovement.objects.filter(pk=load.pk).update(cold_after=None)  # as written before wave G
    assert stock.refresh_cold_after(storage.id) == []
    load.refresh_from_db()
    assert load.cold_after is None
    assert quality_cold.tank_cold_state(storage.id) == {"cold_extraction": False, "first_cold_pressing": False}


def test_a_milling_without_a_line_takes_the_one_of_its_first_manual_reading():
    from oilmill.tests.factories import ProcessingLineFactory

    ProcessingLine.objects.update(is_active=False)
    first, second = ProcessingLineFactory(), ProcessingLineFactory()  # two active lines: none is taken by default
    _ticket, batch = milling()
    assert batch.line_id is None
    reading, _warnings = quality_cold.record_reading({
        "milling_batch_id": batch.id, "line_id": second.id, "point": "malaxer_paste", "celsius": "24.0",
        "measured_at": (sh.NOW - timedelta(minutes=30)).isoformat()}, actor=UserFactory(role="office"))
    batch.refresh_from_db()
    assert (reading.line_id, batch.line_id) == (second.id, second.id)
    event = AuditEvent.objects.filter(event_type="quality.reading_recorded").latest("id")
    assert event.payload["milling_line_set"] is True
    # a later reading on the other line does not move it
    quality_cold.record_reading({
        "milling_batch_id": batch.id, "line_id": first.id, "point": "malaxer_paste", "celsius": "24.5",
        "measured_at": (sh.NOW - timedelta(minutes=20)).isoformat()}, actor=UserFactory(role="office"))
    batch.refresh_from_db()
    assert batch.line_id == second.id
    assert AuditEvent.objects.filter(event_type="quality.reading_recorded").latest("id").payload["milling_line_set"] is False


def test_a_milling_does_not_take_a_line_switched_off_meanwhile():
    from oilmill.tests.factories import ProcessingLineFactory

    ProcessingLine.objects.update(is_active=False)
    ProcessingLineFactory(), ProcessingLineFactory()
    switched_off = ProcessingLineFactory(is_active=False)  # the form listed it before it was switched off
    _ticket, batch = milling()
    reading, _warnings = quality_cold.record_reading({
        "milling_batch_id": batch.id, "line_id": switched_off.id, "point": "malaxer_paste", "celsius": "24.0",
        "measured_at": (sh.NOW - timedelta(minutes=30)).isoformat()}, actor=UserFactory(role="office"))
    batch.refresh_from_db()
    assert (reading.line_id, batch.line_id) == (switched_off.id, None)
    assert AuditEvent.objects.filter(event_type="quality.reading_recorded").latest("id").payload["milling_line_set"] is False


def test_parse_reading_refuses_an_unknown_line():
    with pytest.raises(QualityError) as refused:
        quality_cold.parse_reading({"line": "NOPE", "point": "press", "celsius": "20.0"}, source="manual")
    assert refused.value.code == "invalid_value"


# --- fix round of wave G (Q-7, Q-8) -----------------------------------------------------------

ALL_POINTS = ["malaxer_paste", "decanter_inlet", "press", "process_water"]
POLICY = "/api/v1/admin-policy/quality/"


def codes(response):
    return {warning["code"] for warning in response.json()["warnings"]}


def test_q7_the_policy_names_the_points_whose_readings_count():
    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_2PH)
    qh.declare()
    qh.policy(cold_temperature_points=["malaxer_paste", "decanter_inlet"])
    ticket, batch = milling()
    read(batch, "24.0", minutes_ago=90)
    read(batch, "28.5", minutes_ago=60, point="process_water")
    batch = finish(ticket)
    assert (batch.cold_status, batch.cold_max_c, batch.cold_reasons) == ("eligible", D("24.0"), [])
    assert sh.batch_line(batch).cold_extraction is True
    # every reading (the default): the process water at 28.5 °C counts too
    qh.policy(cold_temperature_points=[])
    result = quality_cold.recompute(batch.id, actor=None)
    assert (result["status"], result["max_c"], result["reasons"], result["points"]) == (
        "not_eligible", D("28.5"), ["max_at_or_above"], ALL_POINTS)
    assert sh.batch_line(batch).cold_extraction is False
    # a point without readings: nothing proves the temperature
    qh.policy(cold_temperature_points=["press"])
    assert quality_cold.evaluate(MillingBatch.objects.get(pk=batch.id))["reasons"] == ["no_readings"]


def test_q7_the_points_and_the_new_quality_rules_in_the_policy_api(client):
    admin = sh.login(client, "admin")
    current = admin.get(POLICY).json()
    assert (current["cold_temperature_points"], current["analysis_parameters_required"], current["analysis_representativeness"]) == (
        [], "confirm", "confirm")
    response = sh.patch(admin, POLICY, {"cold_temperature_points": ["process_water", "malaxer_paste", "malaxer_paste"],
                                        "analysis_parameters_required": "block", "analysis_representativeness": "block"})
    assert response.status_code == 200, response.content
    data = response.json()
    assert (data["cold_temperature_points"], data["analysis_parameters_required"], data["analysis_representativeness"]) == (
        ["malaxer_paste", "process_water"], "block", "block")
    event = AuditEvent.objects.filter(event_type="policy.changed").latest("id")
    assert (event.payload["section"], event.actor_id) == ("quality", admin.user.id)
    assert event.payload["fields"] == ["analysis_parameters_required", "analysis_representativeness", "cold_temperature_points"]
    for body in ({"cold_temperature_points": ["oven"]}, {"cold_temperature_points": "malaxer_paste"},
                 {"cold_temperature_points": [1]}, {"analysis_parameters_required": "warn"},
                 {"analysis_representativeness": ""}):
        refused = sh.patch(admin, POLICY, body)
        assert (refused.status_code, refused.json()["code"], list(refused.json()["errors"])) == (400, "invalid_policy", list(body))
    office = sh.login(client, "office")
    assert office.get(POLICY).status_code == 200
    assert sh.patch(office, POLICY, {"cold_temperature_points": []}).status_code == 403
    for role in ("tablet", "forklift", "viewer"):
        assert sh.login(client, role).get(POLICY).status_code == 403


def test_q8_only_a_variation_of_the_plant_outdates_the_declaration(client):
    qh.seed()
    qh.declare()
    admin = sh.login(client, "admin")
    l1 = ProcessingLine.objects.get(code="L1")
    edited = sh.patch(admin, f"{LINES}{l1.id}/", {"notes": "Revisione annuale della gramola", "name": "Linea principale"})
    assert edited.status_code == 200, edited.content
    assert "cold_declaration_outdated" not in codes(edited) and edited.json()["plant_changed_at"] is None
    assert sh.patch(admin, f"{LINES}{l1.id}/", {"is_active": True, "notes": "Revisione"}).json()["plant_changed_at"] is None
    changed = sh.patch(admin, f"{LINES}{l1.id}/", {"capacity_t_per_8h": "10.00"})
    assert "cold_declaration_outdated" in codes(changed)
    outdated = next(item for item in changed.json()["warnings"] if item["code"] == "cold_declaration_outdated")
    assert (outdated["changed_on"], changed.json()["plant_changed_at"][:10]) == (sh.TODAY.isoformat(), sh.TODAY.isoformat())
    created = sh.post(admin, LINES, {"code": "L5", "name": "Linea 5", "extraction_system": "press"})
    assert created.status_code == 201 and "cold_declaration_outdated" in codes(created)
    # the declaration presented again after the change: in order
    qh.declare(on=sh.TODAY)
    assert "cold_declaration_outdated" not in codes(admin.get(f"{LINES}{l1.id}/"))
