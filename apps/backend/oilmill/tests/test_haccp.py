"""WG-H, light HACCP (docs/specs/parere-ondata-g.md §4): the registers and their activation, the
entries with their structured values and their voids, the non-conformities numbered per year and
closed only with a corrective action, the compliance documents and their expiries in the staff
digest, the training certificates for the administrators only, the retention report, the storage
room's thresholds and the millings' temperatures read only. Acceptance criteria H-01...H-04."""

import importlib
import json
import threading
from datetime import date, datetime, time, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime
from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    ComplianceDocument,
    DeliveryNote,
    HaccpEntry,
    HaccpRegisterType,
    NonConformity,
    ProtectedFile,
    UserProfile,
)
from oilmill.notification_prefs import STAFF_TYPES
from oilmill.services import haccp, staff_alerts
from oilmill.tests.credit_helpers import login, patch, post
from oilmill.tests.factories import (
    BottlingRunFactory,
    ComplianceDocumentFactory,
    CustomerFactory,
    DeliveryNoteFactory,
    DeliveryNoteLineFactory,
    HaccpEntryFactory,
    MillingTemperatureReadingFactory,
    NonConformityFactory,
    ProcessingLineFactory,
    QueueTicketFactory,
    StorageTankFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None)
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}
API = "/api/v1/haccp"
REGISTERS = f"{API}/registers/"
ENTRIES = f"{API}/entries/"
NCS = f"{API}/non-conformities/"
DOCUMENTS = f"{API}/documents/"
TRAINING = f"{API}/training/"
POLICY = "/api/v1/admin-policy/haccp/"
SEED = importlib.import_module("oilmill.migrations.0095_g0_seed_haccp_registers")
PREFERENCES = importlib.import_module("oilmill.migrations.0103_wgh_haccp_document_preferences")
COLD_SEED = importlib.import_module("oilmill.migrations.0089_g0_seed_line_cold_quality_limits")
PERSON = "Mario Rossi"


@pytest.fixture(autouse=True)
def seeded_registers():
    """The registers of migration 0095 (a transactional test elsewhere may have flushed them)."""
    SEED.seed(django_apps, None)


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return login(Client(), R.ROLE_ADMIN)


@pytest.fixture
def sent(monkeypatch):
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def _client(role):
    client = Client()
    if role is not None:
        login(client, role)
    return client


def register(code):
    return HaccpRegisterType.objects.get(code=code)


def activate(*codes):
    HaccpRegisterType.objects.filter(code__in=codes).update(is_active=True)


def ago(**delta):
    return (timezone.localtime() - timedelta(**delta)).isoformat()


def water(**changes):
    body = {"register": "drinking_water", "occurred_at": ago(hours=2), "area": "Rubinetto della sala",
            "values": {"laboratory": "Laboratorio Analisi Puglia", "report_number": "R-2026-118", "source": "well"},
            "outcome": "ok"}
    body.update(changes)
    return body


def staff_events(sent):
    return [payload for group, payload in sent if group == "staff"]


def at(day, hour=12):
    return timezone.make_aware(datetime.combine(day, time(hour, 0)))


# --- registers -----------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_the_registers_are_the_staffs(role):
    response = _client(role).get(REGISTERS)
    assert response.status_code == (200 if role in STAFF else 403)


def test_the_registers_say_how_each_is_kept(office):
    data = office.get(REGISTERS).json()
    assert [row["code"] for row in data] == [row[0] for row in SEED.REGISTERS]
    rows = {row["code"]: row for row in data}
    assert {code for code, row in rows.items() if row["is_active"]} == {
        "self_control_plan", "training", "drinking_water", "pest_control", "non_conformity"}
    assert {code: row["mode"] for code, row in rows.items()} == {
        "self_control_plan": "documents", "training": "documents", "drinking_water": "entries",
        "pest_control": "entries", "non_conformity": "non_conformities", "recall_simulation": "entries",
        "cleaning": "entries", "temperature": "entries", "moca_suppliers": "documents", "calibration": "entries",
    }
    water_register = rows["drinking_water"]
    assert [field["name"] for field in water_register["fields"]] == ["laboratory", "report_number", "source"]
    assert water_register["fields"][0] == {"name": "laboratory", "type": "text", "required": True, "max_length": 120}
    assert water_register["fields"][2]["choices"] == ["well", "mains"]
    assert (water_register["outcome_required"], water_register["document_kinds"], water_register["verified"]) == (
        True, ["water_analysis"], False)
    assert rows["temperature"]["fields"] == [
        {"name": "celsius", "type": "decimal", "required": True, "min": "-30.0", "max": "60.0", "places": 1}]
    assert (rows["temperature"]["area_required"], rows["temperature"]["outcome_required"]) == (True, False)
    assert all(row["warnings"] == [] for row in data)


def test_the_administrators_switch_a_register_on_and_give_its_frequency(admin, office, sent,
                                                                        django_capture_on_commit_callbacks):
    cleaning = register("cleaning")
    assert patch(office, f"{REGISTERS}{cleaning.id}/", {"is_active": True}).status_code == 403
    with django_capture_on_commit_callbacks(execute=True):
        response = patch(admin, f"{REGISTERS}{cleaning.id}/", {"is_active": True, "expected_frequency_days": "7"})
    assert response.status_code == 200
    assert (response.json()["is_active"], response.json()["expected_frequency_days"]) == (True, 7)
    event = AuditEvent.objects.get(event_type="haccp.register_changed")
    assert (event.actor, event.target_id, event.payload) == (
        admin.user, str(cleaning.id), {"register_id": cleaning.id, "code": "cleaning",
                                       "fields": ["expected_frequency_days", "is_active"]})
    assert (event.before, event.after) == ({"is_active": False, "expected_frequency_days": None},
                                           {"is_active": True, "expected_frequency_days": 7})
    assert staff_events(sent) == [{"event": "haccp.updated", "register_id": cleaning.id, "actor_id": admin.user.id}]
    # the same values again: nothing changes, nothing is audited
    patch(admin, f"{REGISTERS}{cleaning.id}/", {"is_active": True})
    assert AuditEvent.objects.filter(event_type="haccp.register_changed").count() == 1
    assert patch(admin, f"{REGISTERS}{cleaning.id}/", {"expected_frequency_days": None}).json()["expected_frequency_days"] is None


def test_switching_an_obligation_off_asks_a_confirmation(admin):
    pest = register("pest_control")
    response = patch(admin, f"{REGISTERS}{pest.id}/", {"is_active": False})
    assert (response.status_code, response.json()["code"], response.json()["warnings"]) == (
        409, "confirmation_required", ["obligation_deactivated"])
    assert register("pest_control").is_active
    response = patch(admin, f"{REGISTERS}{pest.id}/", {"is_active": False, "acknowledge": True})
    assert (response.status_code, response.json()["is_active"]) == (200, False)
    # a good practice goes off without asking
    activate("cleaning")
    assert patch(admin, f"{REGISTERS}{register('cleaning').id}/", {"is_active": False}).status_code == 200


@pytest.mark.parametrize("body, field", [
    ({"is_active": "yes"}, "is_active"),
    ({"expected_frequency_days": 0}, "expected_frequency_days"),
    ({"expected_frequency_days": 4000}, "expected_frequency_days"),
    ({"code": "renamed"}, "code"),
    ({}, None),
])
def test_a_register_patch_is_validated(admin, body, field):
    response = patch(admin, f"{REGISTERS}{register('cleaning').id}/", body)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_register")
    assert list(response.json()["errors"]) == ([field] if field else [])
    assert patch(admin, f"{REGISTERS}999999/", {"is_active": True}).status_code == 404


def test_an_active_register_without_recent_activity_warns(office):
    HaccpRegisterType.objects.filter(code="drinking_water").update(expected_frequency_days=7)
    rows = {row["code"]: row for row in office.get(REGISTERS).json()}
    assert rows["drinking_water"]["warnings"] == ["register_stale"]  # never an entry
    HaccpEntryFactory(register_type=register("drinking_water"), occurred_at=timezone.now() - timedelta(days=10))
    rows = {row["code"]: row for row in office.get(REGISTERS).json()}
    assert rows["drinking_water"]["warnings"] == ["register_stale"]
    assert rows["drinking_water"]["entries_count"] == 1
    HaccpEntryFactory(register_type=register("drinking_water"), occurred_at=timezone.now() - timedelta(days=6))
    rows = {row["code"]: row for row in office.get(REGISTERS).json()}
    assert (rows["drinking_water"]["warnings"], rows["drinking_water"]["entries_count"]) == ([], 2)
    # an inactive register never warns
    HaccpRegisterType.objects.filter(code="cleaning").update(expected_frequency_days=1)
    assert {row["code"]: row for row in office.get(REGISTERS).json()}["cleaning"]["warnings"] == []


# --- entries -------------------------------------------------------------------------------------


def test_the_office_records_an_entry(office, sent, django_capture_on_commit_callbacks):
    tank = StorageTankFactory()
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, ENTRIES, water(tank_id=tank.id, operator_text=PERSON, notes="Prelievo dopo la sanificazione",
                                               values={"laboratory": "  Laboratorio   Analisi Puglia ", "source": "mains"}))
    assert response.status_code == 201, response.json()
    data = response.json()
    entry = HaccpEntry.objects.get()
    assert data["id"] == entry.id
    assert (data["register_code"], data["area"], data["outcome"], data["tank"]["id"], data["operator_text"]) == (
        "drinking_water", "Rubinetto della sala", "ok", tank.id, PERSON)
    assert data["values"] == {"laboratory": "Laboratorio Analisi Puglia", "source": "mains"}
    assert (data["warnings"], data["nc_proposal"], data["ko_without_nc"], data["created_by"]) == (
        [], None, False, office.user.username)
    assert (entry.created_by, entry.operator) == (office.user, None)  # the operator was named in the text
    event = AuditEvent.objects.get(event_type="haccp.entry_recorded")
    assert event.actor == office.user and event.target_id == str(entry.id)
    assert event.payload == {
        "entry_id": entry.id, "register_id": entry.register_type_id, "code": "drinking_water",
        "occurred_on": timezone.localtime(entry.occurred_at).date().isoformat(), "outcome": "ok", "tank_id": tank.id,
        "file_id": None, "non_conformity_id": None, "fields": ["laboratory", "source"],
    }
    assert PERSON not in json.dumps(event.payload) and "sanificazione" not in json.dumps(event.payload)
    assert staff_events(sent) == [{"event": "haccp.updated", "entry_id": entry.id, "register_id": entry.register_type_id,
                                   "non_conformity_id": None, "actor_id": office.user.id}]
    # the recorder is the operator when no one else is named
    assert post(office, ENTRIES, water()).status_code == 201
    assert HaccpEntry.objects.latest("id").operator == office.user


@pytest.mark.parametrize("role", ROLES)
def test_the_entries_are_the_staffs(role):
    client = _client(role)
    assert client.get(ENTRIES).status_code == (200 if role in STAFF else 403)
    assert post(client, ENTRIES, water()).status_code == (201 if role in STAFF else 403)


IN_AN_HOUR = "in an hour"  # read when the test runs: the collection may come long before it, or on another clock


@pytest.mark.parametrize("changes, code, field", [
    ({"occurred_at": IN_AN_HOUR}, "date_in_future", "occurred_at"),
    ({"occurred_at": "ieri"}, "invalid_date", "occurred_at"),
    ({"values": {"report_number": "R-1"}}, "invalid_values", None),
    ({"values": {"laboratory": "Lab", "ph": "7"}}, "invalid_values", None),
    ({"values": {"laboratory": "Lab", "source": "river"}}, "invalid_values", None),
    ({"values": ["Lab"]}, "invalid_values", "values"),
    ({"outcome": ""}, "outcome_required", "outcome"),
    ({"outcome": "maybe"}, "invalid_outcome", "outcome"),
    ({"register": "bogus"}, "invalid_register", "register"),
    ({"tank_id": 999999}, "invalid_tank", "tank_id"),
    ({"register": "training"}, "register_uses_documents", "register"),
    ({"register": "self_control_plan"}, "register_uses_documents", "register"),
    ({"register": "non_conformity"}, "register_uses_non_conformities", "register"),
    ({"area": "x" * 121}, "text_too_long", "area"),
    ({"non_conformity_id": 999999}, "invalid_non_conformity", "non_conformity_id"),
])
def test_an_entry_is_validated(office, changes, code, field):
    if changes.get("occurred_at") == IN_AN_HOUR:
        changes = {**changes, "occurred_at": (timezone.localtime() + timedelta(hours=1)).isoformat()}
    response = post(office, ENTRIES, water(**changes))
    assert (response.status_code, response.json()["code"]) == (400, code), response.json()
    assert response.json().get("field") == field
    assert not HaccpEntry.objects.exists()


def test_the_values_errors_name_their_fields(office):
    response = post(office, ENTRIES, water(values={"ph": "7", "source": "river"}))
    assert response.json()["errors"] == {"ph": "Campo non previsto per questo registro.", "laboratory": "Obbligatorio.",
                                         "source": "Valori ammessi: well, mains."}
    activate("pest_control")
    response = post(office, ENTRIES, {"register": "pest_control", "outcome": "ok", "values": {
        "activity": "check", "stations_checked": "12", "stations_with_activity": 13}})
    assert response.json()["errors"] == {"stations_with_activity": "Non più delle postazioni controllate."}
    response = post(office, ENTRIES, {"register": "pest_control", "outcome": "ok", "values": {
        "activity": "check", "stations_checked": "12", "stations_with_activity": 2, "provider": "Disinfestazioni Sud"}})
    assert response.status_code == 201
    assert response.json()["values"] == {"activity": "check", "stations_checked": 12, "stations_with_activity": 2,
                                         "provider": "Disinfestazioni Sud"}


def test_an_inactive_register_takes_no_entry(office):
    response = post(office, ENTRIES, {"register": "cleaning", "area": "Gramola 1", "outcome": "ok"})
    assert (response.status_code, response.json()["code"]) == (409, "register_inactive")
    activate("cleaning")
    response = post(office, ENTRIES, {"register": "cleaning", "outcome": "ok"})
    assert (response.status_code, response.json()["code"]) == (400, "area_required")
    response = post(office, ENTRIES, {"register": "cleaning", "area": "Gramola 1", "outcome": "ok",
                                      "values": {"product": "Detergente alcalino"}})
    assert response.status_code == 201


def test_h01_an_outcome_ko_warns_and_proposes_a_non_conformity(office):
    tank = StorageTankFactory()
    response = post(office, ENTRIES, water(outcome="ko", tank_id=tank.id, operator_text=PERSON, notes="Carica batterica"))
    assert response.status_code == 201
    data = response.json()
    day = timezone.localtime(HaccpEntry.objects.get().occurred_at).strftime("%d/%m/%Y")
    assert (data["warnings"], data["ko_without_nc"]) == (["ko_without_nc"], True)
    assert data["nc_proposal"] == {
        "description": f"Acqua: potabilità (pozzo o acquedotto): esito non conforme (Rubinetto della sala) del {day}.",
        "opened_at": data["occurred_at"], "tank_ids": [tank.id], "lot_ids": [], "entry_ids": [data["id"]],
    }
    assert PERSON not in json.dumps(data["nc_proposal"])
    assert not NonConformity.objects.exists()
    assert {row["code"]: row for row in office.get(REGISTERS).json()}["drinking_water"]["warnings"] == ["ko_without_nc"]

    # the office accepts the proposal: the non-conformity with the entry and the tank
    response = post(office, NCS, data["nc_proposal"])
    assert response.status_code == 201, response.json()
    nc = NonConformity.objects.get()
    assert response.json()["entries"][0]["id"] == data["id"]
    assert [tank["id"] for tank in response.json()["tanks"]] == [tank.id]
    entry = office.get(f"{ENTRIES}{data['id']}/").json()
    assert (entry["non_conformity"]["id"], entry["ko_without_nc"]) == (nc.id, False)
    assert {row["code"]: row for row in office.get(REGISTERS).json()}["drinking_water"]["warnings"] == []


def test_an_outcome_ko_may_open_its_non_conformity_at_once(office):
    response = post(office, ENTRIES, water(outcome="ko", open_non_conformity=True))
    assert response.status_code == 201
    data = response.json()
    nc = NonConformity.objects.get()
    assert (data["warnings"], data["nc_proposal"], data["non_conformity"]) == (
        [], None, {"id": nc.id, "year": nc.year, "number": nc.number, "status": "open"})
    assert nc.description.startswith("Acqua: potabilità") and nc.year == timezone.localtime(nc.opened_at).year
    assert list(nc.entries.values_list("id", flat=True)) == [data["id"]]
    assert AuditEvent.objects.get(event_type="haccp.nc_opened").payload["entry_ids"] == [data["id"]]
    response = post(office, ENTRIES, water(outcome="ko", open_non_conformity=True, non_conformity_id=nc.id))
    assert (response.status_code, response.json()["code"]) == (400, "invalid_non_conformity")


def test_an_entry_joins_an_open_non_conformity_only(office):
    nc = NonConformityFactory(year=timezone.localdate().year)
    response = post(office, ENTRIES, water(outcome="ko", non_conformity_id=nc.id))
    assert (response.status_code, response.json()["warnings"], response.json()["non_conformity"]["id"]) == (201, [], nc.id)
    NonConformity.objects.filter(pk=nc.pk).update(status="closed", closed_at=timezone.now(), corrective_action="Filtro nuovo")
    response = post(office, ENTRIES, water(outcome="ko", non_conformity_id=nc.id))
    assert (response.status_code, response.json()["code"]) == (409, "non_conformity_closed")


def test_the_storage_room_thresholds_give_the_outcome(office):
    activate("temperature")
    room = {"register": "temperature", "area": "Sala di stoccaggio"}
    # without thresholds: no outcome is invented
    response = post(office, ENTRIES, {**room, "values": {"celsius": "22.5"}})
    assert (response.status_code, response.json()["outcome"], response.json()["values"]) == (201, "", {"celsius": "22.5"})
    AdminPolicy.objects.filter(pk=1).update(haccp_storage_min_celsius=D("12.0"), haccp_storage_max_celsius=D("20.0"))
    response = post(office, ENTRIES, {**room, "values": {"celsius": "22,5"}})
    assert (response.json()["outcome"], response.json()["warnings"]) == ("ko", ["ko_without_nc"])
    assert response.json()["values"] == {"celsius": "22.5", "min_celsius": "12.0", "max_celsius": "20.0"}
    response = post(office, ENTRIES, {**room, "values": {"celsius": 15}})
    assert (response.json()["outcome"], response.json()["warnings"], response.json()["values"]["celsius"]) == ("ok", [], "15.0")
    response = post(office, ENTRIES, {**room, "outcome": "ok", "values": {"celsius": "11.9"}})
    assert (response.json()["outcome"], response.json()["warnings"]) == ("ok", ["temperature_out_of_range"])
    for value, message in (("15.55", "Al massimo 1 decimali."), ("61", "Al massimo 60.0."), ("caldo", "Serve un numero.")):
        response = post(office, ENTRIES, {**room, "values": {"celsius": value}})
        assert (response.status_code, response.json()["errors"]) == (400, {"celsius": message})


def test_a_recall_simulation_traces_its_lot_through_the_ddt(office):
    activate("recall_simulation")
    run = BottlingRunFactory(lot_year=2026, lot_number=3, lot_code="L26-0003")
    first = DeliveryNoteLineFactory(run=run, note__customer=run.owner)
    second = DeliveryNoteLineFactory(run=run, note__customer=CustomerFactory())
    DeliveryNoteLineFactory(run=run, note__status=DeliveryNote.STATUS_VOIDED, note__voided_at=timezone.now())
    response = post(office, ENTRIES, {"register": "recall_simulation", "outcome": "ok", "values": {
        "lot_code": "l26-0003", "quantity_traced_liters": "150", "duration_minutes": 40}})
    assert response.status_code == 201, response.json()
    assert response.json()["values"] == {
        "lot_code": "L26-0003", "quantity_traced_liters": "150.00", "duration_minutes": 40, "run_id": run.id,
        "lot_liters": "150.00", "delivery_note_ids": sorted([first.note_id, second.note_id]), "recipients_count": 2,
    }
    response = post(office, ENTRIES, {"register": "recall_simulation", "outcome": "ko", "values": {"lot_code": "L26-0003"}})
    assert response.json()["nc_proposal"]["lot_ids"] == [run.id]
    response = post(office, ENTRIES, {"register": "recall_simulation", "outcome": "ok", "values": {"lot_code": "L26-9999"}})
    assert (response.status_code, response.json()["errors"]) == (400, {"lot_code": "Lotto non trovato."})


def test_an_entry_with_its_attachment_and_the_download(office):
    upload = SimpleUploadedFile(f"analisi {PERSON}.pdf", b"%PDF-1.4 rapporto di prova", content_type="application/pdf")
    body = water()
    body["values"] = json.dumps(body["values"])
    response = office.post(ENTRIES, {**body, "attachment": upload})  # multipart
    assert response.status_code == 201, response.json()
    data = response.json()
    stored = ProtectedFile.objects.get()
    assert (stored.kind, stored.filename, stored.size_bytes) == ("haccp_attachment", f"analisi {PERSON}.pdf", 26)
    assert data["attachment"] == {"id": stored.id, "filename": stored.filename, "content_type": "application/pdf",
                                  "size_bytes": 26}
    assert data["values"]["laboratory"] == "Laboratorio Analisi Puglia"
    assert PERSON not in json.dumps(AuditEvent.objects.get(event_type="archive.stored").payload)
    assert AuditEvent.objects.get(event_type="haccp.entry_recorded").payload["file_id"] == stored.id

    download = office.get(f"{ENTRIES}{data['id']}/attachment/")
    assert (download.status_code, download.content, download["Cache-Control"]) == (200, b"%PDF-1.4 rapporto di prova", "no-store")
    assert download["Content-Disposition"].startswith("attachment;")
    assert AuditEvent.objects.filter(event_type="archive.downloaded", actor=office.user).count() == 1
    assert _client(R.ROLE_VIEWER).get(f"{ENTRIES}{data['id']}/attachment/").status_code == 403
    plain = post(office, ENTRIES, water()).json()
    assert office.get(f"{ENTRIES}{plain['id']}/attachment/").status_code == 404
    empty = office.post(ENTRIES, {**body, "attachment": SimpleUploadedFile("vuoto.pdf", b"")})
    assert (empty.status_code, empty.json()["code"], empty.json()["field"]) == (400, "file_empty", "attachment")


def test_an_entry_is_voided_never_edited(office):
    entry = post(office, ENTRIES, water()).json()
    url = f"{ENTRIES}{entry['id']}/"
    assert office.put(url, {}, content_type="application/json").status_code == 405
    assert office.patch(url, {}, content_type="application/json").status_code == 405
    assert office.delete(url).status_code == 405
    response = post(office, f"{url}void/", {"reason": "no"})
    assert (response.status_code, response.json()["code"]) == (400, "reason_required")
    response = post(office, f"{url}void/", {"reason": "Registro sbagliato"})
    assert response.status_code == 200
    assert (response.json()["void_reason"], response.json()["voided_by"]) == ("Registro sbagliato", office.user.username)
    assert post(office, f"{url}void/", {"reason": "Ancora"}).json()["code"] == "already_voided"
    assert AuditEvent.objects.get(event_type="haccp.entry_voided").payload == {
        "entry_id": entry["id"], "register_id": entry["register_id"], "non_conformity_id": None}
    assert office.get(f"{ENTRIES}?include_voided=false").json()["count"] == 0
    assert office.get(ENTRIES).json()["count"] == 1
    assert post(_client(R.ROLE_VIEWER), f"{url}void/", {"reason": "Registro sbagliato"}).status_code == 403
    assert post(office, f"{ENTRIES}999999/void/", {"reason": "Registro sbagliato"}).status_code == 404


def test_the_entries_are_filtered_and_paginated(office):
    activate("cleaning")
    post(office, ENTRIES, water(occurred_at=ago(days=3)))
    post(office, ENTRIES, water(outcome="ko", occurred_at=ago(minutes=1)))
    post(office, ENTRIES, {"register": "cleaning", "area": "Decanter", "outcome": "ok"})
    assert office.get(f"{ENTRIES}?register=drinking_water").json()["count"] == 2
    assert [row["outcome"] for row in office.get(f"{ENTRIES}?outcome=ko").json()["results"]] == ["ko"]
    today = timezone.localdate().isoformat()
    assert office.get(f"{ENTRIES}?date_from={today}").json()["count"] == 2
    assert office.get(f"{ENTRIES}?date_to={(timezone.localdate() - timedelta(days=1)).isoformat()}").json()["count"] == 1
    page = office.get(f"{ENTRIES}?page_size=2").json()
    assert (page["count"], len(page["results"]), page["next"] is not None) == (3, 2, True)
    assert office.get(f"{ENTRIES}?date_from=ieri").json()["code"] == "invalid_date"


# --- non-conformities ----------------------------------------------------------------------------


def test_the_non_conformities_are_numbered_per_year(office):
    year = timezone.localdate().year
    NonConformityFactory(year=year, number=4)  # a number written by hand raises the floor
    first = post(office, NCS, {"description": "Guarnizione del decanter usurata"}).json()
    second = post(office, NCS, {"description": "Filtro dell'acqua intasato", "immediate_action": "Filtro sostituito"}).json()
    assert [(first["year"], first["number"]), (second["year"], second["number"])] == [(year, 5), (year, 6)]
    last_year = post(office, NCS, {"description": "Registrazione tardiva", "opened_at": f"{year - 1}-12-30T10:00"}).json()
    assert (last_year["year"], last_year["number"]) == (year - 1, 1)
    assert second["immediate_action"] == "Filtro sostituito" and second["status"] == "open"
    event = AuditEvent.objects.filter(event_type="haccp.nc_opened").latest("id")
    assert event.payload == {"non_conformity_id": last_year["id"], "year": year - 1, "number": 1,
                             "opened_on": f"{year - 1}-12-30", "tank_ids": [], "lot_ids": [], "ticket_ids": [], "entry_ids": []}
    for body, code in (({}, "description_required"), ({"description": " "}, "description_required"),
                       ({"description": "Futura", "opened_at": ago(hours=-2)}, "date_in_future")):
        assert post(office, NCS, body).json()["code"] == code
    listed = office.get(f"{NCS}?status=open&year={year}").json()
    assert [row["number"] for row in listed["results"]] == [6, 5, 4]


def test_a_non_conformity_names_its_tanks_lots_and_partite(office):
    tank = StorageTankFactory()
    run = BottlingRunFactory()
    ticket = QueueTicketFactory()
    response = post(office, NCS, {"description": "Olio torbido nella botte", "tank_ids": [tank.id],
                                  "lot_codes": [run.lot_code.lower()], "ticket_numbers": [ticket.queue_number]})
    assert response.status_code == 201, response.json()
    data = response.json()
    assert [row["id"] for row in data["tanks"]] == [tank.id]
    assert [(row["id"], row["lot_code"]) for row in data["lots"]] == [(run.id, run.lot_code)]
    assert [(row["id"], row["queue_number"], row["campaign"], row["customer_number"]) for row in data["tickets"]] == [
        (ticket.id, ticket.queue_number, ticket.campaign.label, ticket.customer.customer_number)]
    nc = NonConformity.objects.get()
    for body, code, extra in (
        ({"tank_ids": [999999]}, "invalid_tank", {"ids": [999999]}),
        ({"lot_codes": ["L99-9999"]}, "invalid_lot", {"codes": ["L99-9999"]}),
        ({"lot_ids": [999999]}, "invalid_lot", {"ids": [999999]}),
        ({"ticket_numbers": [99999]}, "invalid_ticket", {"numbers": [99999]}),
        ({"ticket_ids": "x"}, "invalid_parameter", {}),
    ):
        response = patch(office, f"{NCS}{nc.id}/", body)
        assert (response.status_code, response.json()["code"]) == (400, code)
        assert {key: response.json()[key] for key in extra} == extra
    # the links are replaced, the texts edited while open
    response = patch(office, f"{NCS}{nc.id}/", {"tank_ids": [], "cause": "Filtrazione saltata", "lot_ids": [run.id]})
    assert (response.json()["tanks"], response.json()["cause"], len(response.json()["lots"])) == ([], "Filtrazione saltata", 1)
    event = AuditEvent.objects.get(event_type="haccp.nc_updated")
    assert event.payload == {"non_conformity_id": nc.id, "fields": ["cause", "tank_ids"], "tank_ids": [],
                             "lot_ids": [run.id], "ticket_ids": [ticket.id], "entry_ids": [], "version": 2}
    assert patch(office, f"{NCS}{nc.id}/", {"status": "closed"}).json()["code"] == "invalid_non_conformity"


def test_h02_a_non_conformity_closes_only_with_its_corrective_action(office):
    nc = post(office, NCS, {"description": "Gramola oltre i 27 °C"}).json()
    url = f"{NCS}{nc['id']}/"
    response = post(office, f"{url}close/", {})
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (
        400, "corrective_action_required", "corrective_action")
    assert post(office, f"{url}close/", {"corrective_action": "   "}).json()["code"] == "corrective_action_required"
    assert NonConformity.objects.get().status == "open"
    response = post(office, f"{url}close/", {"corrective_action": "Taratura della sonda e nuova soglia di allarme"})
    assert response.status_code == 200
    data = response.json()
    assert (data["status"], data["corrective_action"], data["closed_by"]) == (
        "closed", "Taratura della sonda e nuova soglia di allarme", office.user.username)
    assert AuditEvent.objects.get(event_type="haccp.nc_closed").payload == {
        "non_conformity_id": nc["id"], "year": nc["year"], "number": nc["number"], "version": 2}
    assert post(office, f"{url}close/", {"corrective_action": "Ancora"}).json()["code"] == "already_closed"
    assert patch(office, url, {"cause": "Sonda starata"}).json()["code"] == "non_conformity_closed"


def test_h2_the_edits_of_a_non_conformity_keep_the_versions_of_its_texts(office):
    nc = post(office, NCS, {"description": "Gramola oltre i 27 °C", "immediate_action": "Linea fermata"}).json()
    url = f"{NCS}{nc['id']}/"
    assert [(row["version"], row["event"], row["changed_fields"]) for row in office.get(url).json()["history"]] == [
        (1, "opened", ["description", "immediate_action"])]
    patch(office, url, {"cause": "Sonda starata", "description": "Gramola 2 oltre i 27 °C"})
    patch(office, url, {"tank_ids": [StorageTankFactory().id]})  # no text changed: no new version
    patch(office, url, {"cause": "Sonda starata"})  # the same text: no new version
    post(office, f"{url}close/", {"corrective_action": "Sonda sostituita e tarata"})
    history = office.get(url).json()["history"]
    assert [(row["version"], row["event"], row["changed_fields"]) for row in history] == [
        (1, "opened", ["description", "immediate_action"]), (2, "updated", ["cause", "description"]),
        (3, "closed", ["corrective_action"])]
    assert (history[0]["description"], history[0]["cause"], history[1]["description"], history[1]["cause"]) == (
        "Gramola oltre i 27 °C", "", "Gramola 2 oltre i 27 °C", "Sonda starata")
    assert history[2]["corrective_action"] == "Sonda sostituita e tarata" and history[1]["corrective_action"] == ""
    # the texts only: never who changed them
    assert all(set(row) == {"version", "event", "recorded_at", "changed_fields", "description", "immediate_action", "cause",
                            "corrective_action"} for row in history)
    assert office.user.username not in json.dumps(history)
    assert [event.payload["version"] for event in AuditEvent.objects.filter(event_type="haccp.nc_updated").order_by("id")] == [2, None]


def test_h2_a_non_conformity_opened_before_the_history_keeps_its_texts_as_a_baseline(office):
    nc = NonConformityFactory(cause="Usura")
    response = patch(office, f"{NCS}{nc.id}/", {"cause": "Usura della guarnizione"})
    assert response.status_code == 200
    assert [(row["version"], row["event"], row["cause"]) for row in response.json()["history"]] == [
        (1, "baseline", "Usura"), (2, "updated", "Usura della guarnizione")]


def test_a_closed_non_conformity_is_verified_once(office):
    nc = post(office, NCS, {"description": "Gramola oltre i 27 °C", "corrective_action": "Sonda tarata"}).json()
    url = f"{NCS}{nc['id']}/"
    assert post(office, f"{url}verify/", {"verification": "Letture regolari"}).json()["code"] == "not_closed"
    post(office, f"{url}close/", {})
    assert post(office, f"{url}verify/", {}).json()["code"] == "verification_required"
    response = post(office, f"{url}verify/", {"verification": "Due settimane di letture sotto i 25 °C"})
    assert (response.status_code, response.json()["verified_by"]) == (200, office.user.username)
    assert post(office, f"{url}verify/", {"verification": "Di nuovo"}).json()["code"] == "already_verified"
    assert AuditEvent.objects.filter(event_type="haccp.nc_verified").count() == 1


def test_h04_the_non_conformity_of_a_lot_shows_the_ddt_of_its_recipients(office):
    # the factory's number: another lot of the test (the note below) never takes the same code
    run = BottlingRunFactory()
    other_customer = CustomerFactory(full_name="Bottega degli Ulivi")
    first = DeliveryNoteLineFactory(run=run, note__customer=run.owner, units=10)
    DeliveryNoteLineFactory(run=run, note=first.note, units=5)  # another format, the same note
    second = DeliveryNoteLineFactory(run=run, note=DeliveryNoteFactory(customer=other_customer), units=20)
    DeliveryNoteLineFactory()  # another lot's note
    nc = post(office, NCS, {"description": "Lotto con difetto di odore", "lot_codes": [run.lot_code]}).json()
    trace = office.get(f"{NCS}{nc['id']}/").json()["traceability"]
    assert [item["lot_code"] for item in trace] == [run.lot_code]
    notes = trace[0]["delivery_notes"]
    assert [(note["id"], note["customer"]["customer_number"], note["units"], note["liters"]) for note in notes] == [
        (first.note_id, run.owner.customer_number, 15, "75.00"),
        (second.note_id, other_customer.customer_number, 20, "100.00"),
    ]
    assert notes[1]["customer"]["full_name"] == "Bottega degli Ulivi" and notes[0]["status"] == "issued"
    # the names never reach the audit
    assert "Bottega" not in json.dumps(list(AuditEvent.objects.values_list("payload", flat=True)))


def test_an_entry_belongs_to_one_non_conformity(office):
    entry = post(office, ENTRIES, water(outcome="ko", open_non_conformity=True)).json()
    response = post(office, NCS, {"description": "Un'altra", "entry_ids": [entry["id"]]})
    assert (response.status_code, response.json()["code"], response.json()["entry_id"]) == (409, "entry_already_linked", entry["id"])
    voided = post(office, ENTRIES, water(outcome="ko")).json()
    post(office, f"{ENTRIES}{voided['id']}/void/", {"reason": "Doppione"})
    response = post(office, NCS, {"description": "Un'altra", "entry_ids": [voided["id"]]})
    assert (response.status_code, response.json()["code"]) == (409, "entry_voided")
    assert NonConformity.objects.count() == 1  # the refused ones left nothing, not even a number
    later = post(office, ENTRIES, water(outcome="ko")).json()
    nc = NonConformity.objects.get()
    response = patch(office, f"{NCS}{nc.id}/", {"entry_ids": [later["id"]]})
    assert sorted(row["id"] for row in response.json()["entries"]) == sorted([entry["id"], later["id"]])


@pytest.mark.parametrize("role", ROLES)
def test_the_non_conformities_are_the_staffs(role):
    client = _client(role)
    nc = NonConformityFactory()
    assert client.get(NCS).status_code == (200 if role in STAFF else 403)
    assert client.get(f"{NCS}{nc.id}/").status_code == (200 if role in STAFF else 403)
    assert post(client, NCS, {"description": "Prova"}).status_code == (201 if role in STAFF else 403)
    assert post(client, f"{NCS}{nc.id}/close/", {"corrective_action": "Fatto"}).status_code == (200 if role in STAFF else 403)


@pytest.mark.django_db(transaction=True)
def test_concurrent_non_conformities_never_share_a_number():
    actor = UserFactory(role=R.ROLE_OFFICE)
    barrier = threading.Barrier(4)
    numbers, errors = [], []

    def open_one(index):
        try:
            barrier.wait(timeout=10)
            nc = haccp.open_non_conformity({"description": f"Concorrente {index}"}, actor=actor)
            numbers.append(nc.number)
        except Exception as exc:  # noqa: BLE001 - reported below
            errors.append(exc)
        finally:
            close_old_connections()

    threads = [threading.Thread(target=open_one, args=(index,)) for index in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert errors == []
    assert sorted(numbers) == [1, 2, 3, 4]
    assert NonConformity.objects.values("year").distinct().count() == 1


# --- compliance documents ------------------------------------------------------------------------


def test_the_office_records_the_compliance_documents(office):
    today = timezone.localdate()
    response = post(office, DOCUMENTS, {"kind": "moca_declaration", "title": "Dichiarazione tubazioni"})
    assert (response.status_code, response.json()["code"]) == (400, "supplier_required")
    response = post(office, DOCUMENTS, {"kind": "moca_declaration", "title": "Dichiarazione tubazioni",
                                        "supplier": "Inox Puglia", "material": "Acciaio AISI 304",
                                        "valid_to": (today + timedelta(days=10)).isoformat()})
    assert response.status_code == 201, response.json()
    moca = response.json()
    assert (moca["status"], moca["days_left"], moca["register_code"], "person_name" in moca) == (
        "expiring", 10, "moca_suppliers", False)
    assert post(office, DOCUMENTS, {"kind": "self_control_plan", "title": "Piano"}).json()["code"] == "version_required"
    plan = post(office, DOCUMENTS, {"kind": "self_control_plan", "title": "Piano di autocontrollo", "version": "4",
                                    "valid_from": today.isoformat(), "responsible": "Responsabile HACCP"}).json()
    assert (plan["status"], plan["valid_to"]) == ("no_expiry", None)
    contract = post(office, DOCUMENTS, {"kind": "pest_control_contract", "title": "Contratto derattizzazione",
                                        "valid_from": "2026-01-01", "valid_to": (today - timedelta(days=1)).isoformat()}).json()
    assert contract["status"] == "expired"
    listed = office.get(DOCUMENTS).json()
    assert [row["id"] for row in listed["results"]] == [contract["id"], moca["id"], plan["id"]]
    assert (listed["count"], listed["warning_days"], listed["training"]) == (3, 30, {"count": 0, "expired": 0, "expiring": 0})
    assert [row["id"] for row in office.get(f"{DOCUMENTS}?status=expired").json()["results"]] == [contract["id"]]
    assert office.get(f"{DOCUMENTS}?kind=moca_declaration").json()["count"] == 1
    event = AuditEvent.objects.filter(event_type="haccp.document_recorded").latest("id")
    assert event.payload == {"document_id": contract["id"], "kind": "pest_control_contract", "valid_from": "2026-01-01",
                             "valid_to": contract["valid_to"], "file_id": None, "supersedes_id": None}


@pytest.mark.parametrize("body, code", [
    ({"kind": "bogus", "title": "X"}, "invalid_kind"),
    ({"kind": "other"}, "title_required"),
    ({"kind": "other", "title": "X", "valid_from": "2026-12-01", "valid_to": "2026-11-01"}, "invalid_validity"),
    ({"kind": "other", "title": "X", "valid_to": "31/12/2026"}, "invalid_date"),
    ({"kind": "training_certificate", "title": "Attestato", "person_name": PERSON}, "personal_document"),
])
def test_a_document_is_validated(office, body, code):
    response = post(office, DOCUMENTS, body)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not ComplianceDocument.objects.exists()


@pytest.mark.parametrize("role", ROLES)
def test_the_training_certificates_are_the_administrators(role):
    client = _client(role)
    assert client.get(TRAINING).status_code == (200 if role in ADMINS else 403)
    body = {"person_name": PERSON, "course": "Alimentarista", "valid_from": "2026-03-01"}
    assert post(client, TRAINING, body).status_code == (201 if role in ADMINS else 403)


def test_the_office_sees_the_training_certificates_counts_only(office, admin):
    upload = SimpleUploadedFile(f"attestato {PERSON}.pdf", b"%PDF-1.4 attestato", content_type="application/pdf")
    response = admin.post(TRAINING, {"person_name": PERSON, "course": "Alimentarista (HACCP)", "hours": "8",
                                     "valid_from": "2026-03-01", "valid_to": (timezone.localdate() - timedelta(days=1)).isoformat(),
                                     "issuer": "Ente di formazione", "file": upload})
    assert response.status_code == 201, response.json()
    training = response.json()
    assert (training["kind"], training["person_name"], training["course"], training["hours"], training["title"]) == (
        "training_certificate", PERSON, "Alimentarista (HACCP)", "8.0", "Alimentarista (HACCP)")
    assert (training["register_code"], training["status"]) == ("training", "expired")
    assert ProtectedFile.objects.get().kind == "compliance_document"
    for event_type in ("haccp.document_recorded", "archive.stored"):
        assert PERSON not in json.dumps(AuditEvent.objects.get(event_type=event_type).payload)

    listed = office.get(DOCUMENTS)
    assert listed.json()["results"] == []
    assert listed.json()["training"] == {"count": 1, "expired": 1, "expiring": 0}
    assert PERSON not in listed.content.decode()
    assert PERSON not in office.get(REGISTERS).content.decode()
    assert {row["code"]: row for row in office.get(REGISTERS).json()}["training"]["documents_count"] == 1
    assert [row["person_name"] for row in admin.get(TRAINING).json()["results"]] == [PERSON]

    # the file: the administrators only, and never through the documents' path
    assert office.get(f"{TRAINING}{training['id']}/file/").status_code == 403
    assert admin.get(f"{DOCUMENTS}{training['id']}/file/").status_code == 404
    download = admin.get(f"{TRAINING}{training['id']}/file/")
    assert (download.status_code, download.content, download["Cache-Control"]) == (200, b"%PDF-1.4 attestato", "no-store")
    # nor voided through the documents' path
    assert post(office, f"{DOCUMENTS}{training['id']}/void/", {"reason": "Sostituito"}).status_code == 404
    assert post(office, f"{TRAINING}{training['id']}/void/", {"reason": "Sostituito"}).status_code == 403
    assert post(admin, f"{TRAINING}{training['id']}/void/", {"reason": "Sostituito"}).status_code == 200
    for body, code in (({"course": "Alimentarista", "valid_from": "2026-03-01"}, "person_name_required"),
                       ({"person_name": PERSON, "valid_from": "2026-03-01"}, "course_required"),
                       ({"person_name": PERSON, "course": "X", "valid_from": "2026-03-01", "hours": "0"}, "invalid_hours"),
                       ({"person_name": PERSON, "course": "X", "valid_from": ago(days=-3)[:10]}, "date_in_future")):
        assert post(admin, TRAINING, body).json()["code"] == code


def test_a_document_is_superseded_or_voided(office):
    old = post(office, DOCUMENTS, {"kind": "self_control_plan", "title": "Piano", "version": "3",
                                   "valid_from": "2025-07-01"}).json()
    other = post(office, DOCUMENTS, {"kind": "other", "title": "Planimetria"}).json()
    response = post(office, DOCUMENTS, {"kind": "self_control_plan", "title": "Piano", "version": "4",
                                        "valid_from": "2026-07-01", "supersedes_id": other["id"]})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_supersedes")
    new = post(office, DOCUMENTS, {"kind": "self_control_plan", "title": "Piano", "version": "4",
                                   "valid_from": "2026-07-01", "supersedes_id": old["id"]}).json()
    # H-1: the older plan is superseded, never voided (it was valid)
    stored = ComplianceDocument.objects.get(pk=old["id"])
    assert (stored.voided_at, stored.void_reason, stored.superseded_by_id) == (None, "", new["id"])
    assert stored.superseded_at is not None
    assert new["supersedes_ids"] == [old["id"]] and new["status"] == "no_expiry"
    # in force: the two without an expiry, by id
    assert [row["id"] for row in office.get(DOCUMENTS).json()["results"]] == [other["id"], new["id"]]
    assert office.get(f"{DOCUMENTS}?include_voided=true&status=voided").json()["results"] == []
    (superseded,) = office.get(f"{DOCUMENTS}?include_superseded=true&status=superseded").json()["results"]
    assert (superseded["id"], superseded["status"], superseded["superseded_by_id"], superseded["voided_at"]) == (
        old["id"], "superseded", new["id"], None)
    response = post(office, f"{DOCUMENTS}{other['id']}/void/", {"reason": "Superata"})
    assert (response.status_code, response.json()["status"]) == (200, "voided")
    assert post(office, f"{DOCUMENTS}{other['id']}/void/", {"reason": "Superata"}).json()["code"] == "already_voided"
    assert AuditEvent.objects.get(event_type="haccp.document_voided").payload == {"document_id": other["id"], "kind": "other",
                                                                                 "reinstated_ids": []}
    event = AuditEvent.objects.filter(event_type="haccp.document_recorded").latest("id")
    assert (event.payload["supersedes_id"], event.actor_id) == (old["id"], office.user.id)


def test_h1_a_document_is_superseded_once_and_voiding_its_successor_puts_it_back_in_force(office):
    old = post(office, DOCUMENTS, {"kind": "water_analysis", "title": "Analisi pozzo 2025", "valid_from": "2025-06-01",
                                   "valid_to": ago(days=-3)[:10]}).json()
    assert [alert["document_id"] for alert in haccp.document_alerts()] == [old["id"]]  # expiring
    new = post(office, DOCUMENTS, {"kind": "water_analysis", "title": "Analisi pozzo 2026", "valid_from": ago(days=1)[:10],
                                   "valid_to": ago(days=-365)[:10], "supersedes_id": old["id"]}).json()
    # superseded: no longer in force, no alert, not counted
    assert haccp.document_alerts() == []
    assert haccp.documents_counts(ComplianceDocument.objects.all(), timezone.localdate(), 30)["count"] == 1
    again = post(office, DOCUMENTS, {"kind": "water_analysis", "title": "Analisi pozzo bis", "supersedes_id": old["id"]})
    assert (again.status_code, again.json()["code"], again.json()["superseded_by_id"]) == (409, "already_superseded", new["id"])
    # the new analysis was recorded by mistake: voided, the older one is in force again
    response = post(office, f"{DOCUMENTS}{new['id']}/void/", {"reason": "Registrata per errore"})
    assert response.status_code == 200 and response.json()["supersedes_ids"] == []
    restored = ComplianceDocument.objects.get(pk=old["id"])
    assert (restored.superseded_at, restored.superseded_by_id, restored.voided_at) == (None, None, None)
    assert [alert["document_id"] for alert in haccp.document_alerts()] == [old["id"]]
    assert AuditEvent.objects.get(event_type="haccp.document_voided").payload == {
        "document_id": new["id"], "kind": "water_analysis", "reinstated_ids": [old["id"]]}


def test_h1_the_retention_counts_a_superseded_document_from_its_replacement(admin):
    old = ComplianceDocumentFactory(kind="self_control_plan")
    newer = ComplianceDocumentFactory(kind="self_control_plan")
    ComplianceDocument.objects.filter(pk=old.pk).update(superseded_at=timezone.now() - timedelta(days=6 * 366),
                                                        superseded_by=newer)
    report = admin.get(f"{API}/retention/").json()
    assert report["documents"] == 1


# --- alerts --------------------------------------------------------------------------------------


def test_the_document_alerts_follow_the_warning_days():
    day = date(2026, 12, 1)
    expired = ComplianceDocumentFactory(valid_to=date(2026, 11, 30))
    today = ComplianceDocumentFactory(valid_to=day)
    edge = ComplianceDocumentFactory(valid_to=day + timedelta(days=30))
    ComplianceDocumentFactory(valid_to=day + timedelta(days=31))
    ComplianceDocumentFactory(valid_to=date(2026, 11, 1), voided_at=timezone.now(), void_reason="Sostituito")
    ComplianceDocumentFactory(valid_to=None)
    assert haccp.document_alerts(day) == [
        {"code": "document_expired", "document_id": expired.id, "kind": "self_control_plan", "valid_to": "2026-11-30"},
        {"code": "document_expiring", "document_id": today.id, "kind": "self_control_plan", "valid_to": "2026-12-01"},
        {"code": "document_expiring", "document_id": edge.id, "kind": "self_control_plan", "valid_to": "2026-12-31"},
    ]
    AdminPolicy.objects.filter(pk=1).update(haccp_expiry_warning_days=10)
    assert [alert["document_id"] for alert in haccp.document_alerts(day)] == [expired.id, today.id]


def test_h03_an_expired_training_certificate_reaches_the_staff_without_the_name(sent, django_capture_on_commit_callbacks):
    AdminPolicy.get_current()
    certificate = ComplianceDocumentFactory(kind="training_certificate", person_name=PERSON, course="Alimentarista",
                                            title=f"Attestato {PERSON}", valid_from=date(2025, 11, 30),
                                            valid_to=date(2026, 11, 30))
    the_day_before = timezone.make_aware(datetime(2026, 11, 30, 7, 30))
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest(now=the_day_before)
    assert (counts["haccp.document_expired"], counts["haccp.document_expiring"]) == (0, 1)
    assert staff_events(sent) == [{"event": "haccp.document_expiring", "count": 1, "document_ids": [certificate.id]}]
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest(now=timezone.make_aware(datetime(2026, 12, 1, 7, 30)))
    assert (counts["haccp.document_expired"], counts["haccp.document_expiring"]) == (1, 0)
    assert staff_events(sent) == [{"event": "haccp.document_expired", "count": 1, "document_ids": [certificate.id]}]
    assert PERSON not in json.dumps(sent) and "Alimentarista" not in json.dumps(sent)
    digest = AuditEvent.objects.filter(event_type="staff.digest_sent").latest("id")
    assert (digest.payload["haccp_document_expired"], digest.payload["haccp_document_expiring"]) == (1, 0)
    assert PERSON not in json.dumps(digest.payload)
    assert {"haccp.document_expired", "haccp.document_expiring"} <= set(STAFF_TYPES)


def test_the_summary_counts_the_documents_to_renew(office):
    today = timezone.localdate()
    ComplianceDocumentFactory(valid_to=today - timedelta(days=2))
    ComplianceDocumentFactory(kind="training_certificate", person_name=PERSON, valid_to=today + timedelta(days=5))
    ComplianceDocumentFactory(valid_to=today + timedelta(days=90))
    assert office.get("/api/v1/staff-alerts/summary/").json()["haccp_documents"] == 2


def test_the_new_staff_types_join_the_existing_preferences():
    office = UserFactory(role=R.ROLE_OFFICE).profile
    office.notification_preferences = ["credit.overdue"]
    office.save(update_fields=["notification_preferences"])
    silent = UserFactory(role=R.ROLE_ADMIN).profile
    silent.notification_preferences = []
    silent.save(update_fields=["notification_preferences"])
    tablet = UserFactory(role=R.ROLE_TABLET).profile
    tablet.notification_preferences = ["weighing.created"]
    tablet.save(update_fields=["notification_preferences"])
    PREFERENCES.seed(django_apps, None)
    for profile in (office, silent, tablet):
        profile.refresh_from_db()
    assert office.notification_preferences == ["credit.overdue", "haccp.document_expired", "haccp.document_expiring"]
    assert (silent.notification_preferences, tablet.notification_preferences) == ([], ["weighing.created"])
    PREFERENCES.unseed(django_apps, None)
    office.refresh_from_db()
    assert office.notification_preferences == ["credit.overdue"]


# --- retention, policy and temperatures ----------------------------------------------------------


def test_the_retention_report_counts_and_deletes_nothing(office, admin):
    long_ago = timezone.now() - timedelta(days=6 * 366)
    open_nc = NonConformityFactory()
    closed_nc = NonConformityFactory(status="closed", closed_at=long_ago, corrective_action="Fatto", opened_at=long_ago)
    HaccpEntryFactory(occurred_at=long_ago)
    HaccpEntryFactory(occurred_at=long_ago, non_conformity=closed_nc)
    HaccpEntryFactory(occurred_at=long_ago, non_conformity=open_nc)  # held by the open one
    HaccpEntryFactory()
    ComplianceDocumentFactory(valid_from=date(2019, 1, 1), valid_to=date(2020, 1, 1))
    ComplianceDocumentFactory(valid_to=None, voided_at=long_ago, void_reason="Sostituito")
    ComplianceDocumentFactory(valid_to=None)
    assert office.get(f"{API}/retention/").status_code == 403
    response = admin.get(f"{API}/retention/")
    assert response.status_code == 200
    cutoff = timezone.localdate().replace(year=timezone.localdate().year - 5)
    assert response.json() == {"retention_years": 5, "cutoff": cutoff.isoformat(), "entries": 2,
                               "held_by_open_non_conformities": 1, "non_conformities": 1, "documents": 2,
                               "automatic_purge": False}
    assert (HaccpEntry.objects.count(), ComplianceDocument.objects.count(), NonConformity.objects.count()) == (4, 3, 2)


def test_the_storage_room_thresholds_in_the_policy(admin, office):
    data = office.get(POLICY).json()
    assert (data["haccp_storage_min_celsius"], data["haccp_storage_max_celsius"]) == (None, None)
    response = patch(admin, POLICY, {"haccp_storage_min_celsius": "12", "haccp_storage_max_celsius": 20.5})
    assert response.status_code == 200
    assert (response.json()["haccp_storage_min_celsius"], response.json()["haccp_storage_max_celsius"]) == ("12.0", "20.5")
    response = patch(admin, POLICY, {"haccp_storage_min_celsius": "21"})
    assert (response.status_code, response.json()["errors"]) == (
        400, {"haccp_storage_min_celsius": "La minima deve essere sotto la massima."})
    for body, field in (({"haccp_storage_max_celsius": "20.55"}, "haccp_storage_max_celsius"),
                        ({"haccp_storage_min_celsius": "-31"}, "haccp_storage_min_celsius")):
        assert list(patch(admin, POLICY, body).json()["errors"]) == [field]
    assert patch(admin, POLICY, {"haccp_storage_min_celsius": None}).json()["haccp_storage_min_celsius"] is None
    assert patch(office, POLICY, {"haccp_storage_min_celsius": "10"}).status_code == 403


def test_the_millings_temperatures_are_read_only(office):
    COLD_SEED.seed(django_apps, None)  # the "a freddo" limit of 0089 (a transactional test may have flushed it)
    line = ProcessingLineFactory(code="L9", name="Linea nove")
    hot = MillingTemperatureReadingFactory(line=line, celsius=D("27.0"))
    cool = MillingTemperatureReadingFactory(line=line, celsius=D("24.5"), measured_at=timezone.now() - timedelta(hours=1))
    MillingTemperatureReadingFactory(line=line, voided_at=timezone.now(), void_reason="Sonda staccata")
    response = office.get(f"{API}/temperatures/")
    assert response.status_code == 200
    data = response.json()
    assert (data["count"], data["cold_max_c"]) == (2, "27.0")
    first = data["results"][0]
    ticket = hot.milling_batch.ticket
    assert first == {
        "id": hot.id, "line": {"id": line.id, "code": "L9", "name": "Linea nove"}, "milling_batch_id": hot.milling_batch_id,
        "ticket_id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label,
        "point": "malaxer_paste", "measured_at": timezone.localtime(hot.measured_at).isoformat(), "celsius": "27.0",
        "source": "manual", "probe_ref": "", "voided_at": None, "void_reason": "", "at_or_above_cold_limit": True,
    }
    assert data["results"][1]["id"] == cool.id and data["results"][1]["at_or_above_cold_limit"] is False
    assert office.get(f"{API}/temperatures/?include_voided=true").json()["count"] == 3
    assert office.get(f"{API}/temperatures/?point=press").json()["count"] == 0
    assert office.get(f"{API}/temperatures/?point=oven").json()["code"] == "invalid_parameter"
    assert post(office, f"{API}/temperatures/", {"celsius": "20"}).status_code == 405
    assert _client(R.ROLE_VIEWER).get(f"{API}/temperatures/").status_code == 403


# --- migration 0105 (H-1, H-2) -------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_migration_0105_turns_the_voids_by_supersession_into_superseded_and_back():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    def migrate(target):
        MigrationExecutor(connection).migrate([("oilmill", target)])
        return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = migrate("0104_wg_fix_quality_haccp")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        author = apps.get_model("auth", "User").objects.create(username="h1-author")
        newer = Document.objects.create(kind="self_control_plan", title="Piano v4", created_by_id=author.id)
        older = Document.objects.create(kind="self_control_plan", title="Piano v3", voided_at=timezone.now(),
                                        voided_by_id=author.id, void_reason=f"Sostituito dal documento {newer.id}.")
        mistaken = Document.objects.create(kind="other", title="Planimetria", voided_at=timezone.now(), void_reason="Errata")
        nc = apps.get_model("oilmill", "NonConformity").objects.create(
            year=2026, number=9001, opened_at=timezone.now(), description="Olio torbido", cause="Filtro")

        apps = migrate("0105_wg_fix_quality_haccp_data")
        Document = apps.get_model("oilmill", "ComplianceDocument")
        converted = Document.objects.get(pk=older.pk)
        assert (converted.voided_at, converted.void_reason, converted.superseded_by_id) == (None, "", newer.id)
        assert converted.superseded_at is not None
        assert Document.objects.get(pk=mistaken.pk).void_reason == "Errata"  # a real void stays one
        versions = list(apps.get_model("oilmill", "NonConformityVersion").objects.filter(non_conformity_id=nc.pk)
                        .values_list("version", "event", "description", "cause"))
        assert versions == [(1, "baseline", "Olio torbido", "Filtro")]

        apps = migrate("0104_wg_fix_quality_haccp")
        restored = apps.get_model("oilmill", "ComplianceDocument").objects.get(pk=older.pk)
        assert (restored.superseded_at, restored.void_reason, restored.voided_by_id) == (
            None, f"Sostituito dal documento {newer.id}.", author.id)
        assert not apps.get_model("oilmill", "NonConformityVersion").objects.exists()
    finally:
        migrate(leaf)


@pytest.mark.parametrize(("path", "fields"), [
    (DOCUMENTS, {}),
    (TRAINING, {"kind": ComplianceDocument.KIND_TRAINING_CERTIFICATE, "person_name": PERSON, "title": "Corso HACCP"}),
])
def test_the_documents_are_paged_as_every_list_and_their_queries_never_grow(admin, django_assert_max_num_queries, path,
                                                                          fields):
    ComplianceDocumentFactory(**fields)
    with CaptureQueriesContext(connection) as one:
        body = admin.get(path).json()
    assert ({"count", "next", "previous", "results", "warning_days"} <= set(body), body["count"], body["next"]) == (
        True, 1, None)
    for _ in range(4):
        ComplianceDocumentFactory(**fields)
    with django_assert_max_num_queries(len(one)):
        body = admin.get(path, {"page_size": 2}).json()
    assert (body["count"], len(body["results"]), body["next"] is not None) == (5, 2, True)
