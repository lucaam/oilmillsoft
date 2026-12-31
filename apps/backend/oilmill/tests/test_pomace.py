"""WG-S, the pomace: the theoretical production of the millings and its reopening, the owner of the
pomace, the exits with their SIAN drafts (G3, G4, G5, G9; the waste and the customer's pomace
without a code), the DDT of the pomace, the inventories (G6, G7) and the register's check of the
pomace stock (docs/specs/parere-ondata-g.md §2.2, §2.5, §2.6 S-01...S-06, S-14...S-16)."""

import re
import threading
from datetime import date
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Campaign,
    Counter,
    DeliveryNote,
    MillingBatch,
    PomaceInventory,
    PomaceMovement,
    ProtectedFile,
    QueueTicket,
    SianOperation,
    UserProfile,
)
from oilmill.services import delivery_notes, pdf, pomace
from oilmill.services import queue as queue_service
from oilmill.services.sian import review
from oilmill.tests import pomace_helpers as h
from oilmill.tests.bottling_helpers import mill_data
from oilmill.tests.factories import (
    CustomerFactory,
    PomaceInventoryFactory,
    PomaceMovementFactory,
    QueueTicketFactory,
    VegetationWaterMovementFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
PM = PomaceMovement
Q = QueueTicket
EXITS = "/api/v1/pomace/exits/"
RETURNS = "/api/v1/pomace/customer-returns/"
INVENTORIES = "/api/v1/pomace/inventories/"
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}


@pytest.fixture(autouse=True)
def timeline(monkeypatch):
    h.setup(monkeypatch)


@pytest.fixture
def office(client):
    return h.login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return h.login(Client(), R.ROLE_ADMIN)


def heads(prefix):
    return list(SianOperation.objects.filter(source_key__startswith=prefix).order_by("id"))


def book(owner=None):
    return str(pomace.book_stock(owner))


def opening(kg="5000.00"):
    return PM.objects.create(kind=PM.KIND_OPENING_BALANCE, direction=PM.DIRECTION_IN, kg=D(kg), occurred_at=h.at(2026, 11, 1),
                             campaign=Campaign.for_date(h.TODAY), reason="Giacenza iniziale verificata")


ACK = ["code_unverified", "document_required"]


def confirm(lines, actor=None, acknowledge=ACK):
    """``{line_id: outcome}`` of a confirmation of ``lines`` together."""
    rows, _status = h.sian_helpers.confirm_all(lines, actor or h.user(R.ROLE_ADMIN), acknowledge=acknowledge)
    return {row["id"]: row for row in rows}


def failed_checks(outcome):
    return {result["code"] for result in outcome.get("checks", [])}


def exit_(client, destination="pomace_plant", kg="1000.00", **fields):
    return h.post(client, EXITS, {"destination": destination, "kg": kg, **fields})


# --- production (S-01) --------------------------------------------------------------------------


def test_s01_a_completed_milling_produces_the_theoretical_pomace_and_no_sian_line():
    ticket, batch = h.complete(olives="1000.00")
    production = PM.objects.get(milling_batch=batch)
    assert (production.kind, production.direction, str(production.kg), production.owner_id) == (
        "theoretical_production", 1, "400.00", None)
    assert production.ticket_id == ticket.id and production.occurred_at == batch.completed_at
    assert not heads("pomace") and not SianOperation.objects.filter(code__code__in=["G1", "G2"]).exists()
    assert book() == "400.00"
    event = AuditEvent.objects.get(event_type="pomace.production_recorded")
    assert (event.payload["kg"], event.payload["percent"], event.payload["owner"]) == ("400.00", "40.00", "mill")


def test_the_percentage_rounds_half_up_at_the_cent_and_without_it_nothing_is_produced(monkeypatch):
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=D("33.33"))
    _ticket, batch = h.complete(olives="333.50")
    assert str(PM.objects.get(milling_batch=batch).kg) == "111.16"  # 111.15555 → 111.16
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    _ticket, other = h.complete(olives="500.00")
    assert not PM.objects.filter(milling_batch=other).exists()
    assert pomace.summary()["percent_configured"] is False


def test_the_customer_keeps_the_pomace_by_the_partita_or_by_the_policy():
    customer = h.sian_helpers.producer()
    ticket, batch = h.complete(customer=customer)
    assert PM.objects.get(milling_batch=batch).owner_id is None
    AdminPolicy.objects.filter(pk=1).update(pomace_ownership_default="customer")
    _ticket, second = h.complete(customer=customer)
    assert PM.objects.get(milling_batch=second).owner_id == customer.id
    assert book(customer.id) == "400.00" and book() == "400.00"


def test_reopening_the_milling_withdraws_its_production_and_the_partita_can_leave_the_queue():
    customer = h.sian_helpers.producer()
    weighing = WeighingFactory(customer=customer, net_kg=D("1000.000"), occurred_at=h.NOW)
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_MILLING, olives_kg=D("1000.00"), weighings=[weighing])
    MillingBatch.objects.create(ticket=ticket, started_at=h.NOW)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None)  # no oil yet
    assert PM.objects.filter(ticket=ticket).count() == 1
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=None)
    assert not PM.objects.filter(ticket=ticket).exists()
    assert AuditEvent.objects.filter(event_type="pomace.production_withdrawn", payload__ticket_id=ticket.id).exists()
    queue_service.transition(ticket.id, Q.STATUS_QUEUED, actor=None)
    queue_service.remove(ticket.id, actor=None)  # the partita (PROTECT) is not held by its pomace
    assert not Q.objects.filter(pk=ticket.id).exists()


def test_the_owner_changed_after_the_completion_reverses_and_records_the_production_again(office):
    customer = h.sian_helpers.producer()
    ticket, batch = h.complete(customer=customer)
    response = h.patch(office, f"/api/v1/pomace/partite/{ticket.id}/", {"customer_keeps_pomace": True})
    assert response.status_code == 200, response.content
    assert response.json()["customer_keeps"] is True and response.json()["production_kg"] == "400.00"
    assert (book(), book(customer.id)) == ("0.00", "400.00")
    assert PM.objects.filter(ticket=ticket, kind=PM.KIND_REVERSAL).count() == 1
    assert h.patch(office, f"/api/v1/pomace/partite/{ticket.id}/", {"customer_keeps_pomace": "yes"}).status_code == 400


# --- exits and their drafts (S-02...S-04) -------------------------------------------------------


def test_s02_an_exit_to_the_pomace_plant_with_its_weighing_and_ddt_makes_a_g3_draft(office):
    mill_data()
    opening("20000.00")
    plant = h.company()
    weighing = WeighingFactory(customer=plant, net_kg=D("12340.000"), occurred_at=h.NOW)
    response = h.post(office, EXITS, {"destination": "pomace_plant", "weighing_id": weighing.id, "counterparty_id": plant.id})
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["kg"], data["code"], data["weighing_id"], data["warnings"]) == ("12340.00", "G3", weighing.id, [])
    assert data["sian"]["code"] == "G3" and data["ddt_allowed"] is True
    Counter.objects.create(key=delivery_notes.key(2026), value=14)
    response = h.post(office, f"/api/v1/pomace/movements/{data['id']}/ddt/", {})
    assert response.status_code == 201, response.content
    note = response.json()["note"]
    assert (note["label"], note["kind"], note["reason"], note["total_kg"]) == ("15/2026", "pomace", "Vendita sansa vergine di oliva",
                                                                              "12340.00")
    assert note["lines"][0] == {"id": note["lines"][0]["id"], "kind": "pomace", "movement_id": data["id"],
                                "weighing_id": weighing.id, "kg": "12340.00", "description": "Sansa vergine di oliva"}
    line = h.sian_helpers.line(f"pomace:{data['id']}")
    assert (line.code.code, str(line.pomace_kg), line.oil_kg, line.customer_id, line.is_third_party) == (
        "G3", "12340.00", None, plant.id, False)
    assert (line.document_type, line.document_number, line.document_date, line.delivery_note_id) == (
        "ddt", "15/2026", h.TODAY, DeliveryNote.objects.get(number=15).id)
    # the DDT is the mill's numbering of the year: the next oil DDT is the 16
    assert Counter.objects.get(key=delivery_notes.key(2026)).value == 15


def test_s02_without_the_subject_code_the_check_blocks_the_g3(office):
    opening()
    plant = h.company(subject_code="")
    movement, _warnings = pomace.record_exit({"destination": "pomace_plant", "kg": "100.00", "counterparty_id": plant.id},
                                             actor=office.user)
    line = h.sian_helpers.line(f"pomace:{movement.id}")
    outcome = confirm([line])[line.id]
    assert outcome["outcome"] == "check_failed" and failed_checks(outcome) == {"subject_code"}
    plant.sian_subject_code = "SIAN0002"
    plant.save()
    assert confirm([line])[line.id]["outcome"] == "confirmed"


@pytest.mark.parametrize(("destination", "code"), [
    ("foreign_company", "G4"), ("own_establishment", "G5"), ("own_reuse", "G9"), ("biogas_third_party", "G3"),
    ("spreading_third_party", "G3"),
])
def test_s03_s04_the_code_of_each_destination(office, destination, code):
    opening()
    fields = {"counterparty_id": h.company().id} if destination in pomace.COUNTERPARTY_DESTINATIONS else {}
    response = exit_(office, destination, "250.50", **fields)
    assert response.status_code == 201, response.content
    line = h.sian_helpers.line(f"pomace:{response.json()['id']}")
    assert (line.code.code, str(line.pomace_kg), line.needs_code) == (code, "250.50", False)
    assert line.code.verified is False


def test_refusals_of_an_exit(office):
    opening()
    missing = exit_(office, "pomace_plant")
    assert (missing.status_code, missing.json()["code"], missing.json()["field"]) == (400, "counterparty_required", "counterparty_id")
    assert exit_(office, "nowhere").json()["code"] == "invalid_destination"
    assert exit_(office, "own_reuse", "10.005").json()["code"] == "invalid_decimal"
    assert exit_(office, "own_reuse", "0").json()["code"] == "invalid_quantity"
    assert exit_(office, "own_reuse", "1", occurred_at="2027-01-01").json()["code"] == "date_in_future"
    olives = WeighingFactory(queue_ticket=QueueTicketFactory())
    in_partita = exit_(office, "own_reuse", None, weighing_id=olives.id)
    assert (in_partita.status_code, in_partita.json()["code"], in_partita.json()["field"]) == (409, "weighing_in_partita", "weighing_id")
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    response = exit_(office, "own_reuse")
    assert (response.status_code, response.json()["code"]) == (409, "pomace_percent_missing")
    assert not PM.objects.filter(kind=PM.KIND_EXIT).exists()


def test_s14_a_waste_exit_needs_eer_fir_and_the_fir_file_in_the_archive(office):
    opening()
    response = exit_(office, "waste", eer_code="020301", fir_number="FIR 123")
    assert (response.status_code, response.json()["code"], response.json()["missing"]) == (400, "fir_required", ["fir_file"])
    upload = SimpleUploadedFile("fir-mario-rossi.pdf", b"%PDF-1.4 fir", content_type="application/pdf")
    response = office.post(EXITS, {"destination": "waste", "kg": "300.00", "eer_code": "020301", "fir_number": "FIR 123",
                                   "carrier_text": "Trasporti Bianchi", "fir_file": upload})
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["has_fir"], data["eer_code"], data["fir_number"]) == (True, "020301", "FIR 123")
    stored = ProtectedFile.objects.get(kind=ProtectedFile.KIND_FIR)
    line = h.sian_helpers.line(f"pomace:{data['id']}")
    assert (line.code, line.needs_code, line.document_type, line.document_number) == (None, True, "fir", "FIR 123")
    detail = office.get(f"/api/v1/sian/operations/{line.id}/").json()
    assert detail["suggested_code"] == "G9" and detail["pomace_kg"] == "300.00" and detail["source"]["kind"] == "pomace"
    download = office.get(f"/api/v1/pomace/movements/{data['id']}/fir/")
    assert (download.status_code, download["Cache-Control"], download.content) == (200, "no-store", bytes(stored.content))
    event = AuditEvent.objects.get(event_type="pomace.exit_recorded")
    assert h.no_names(event.payload, "Trasporti Bianchi", "mario-rossi") and event.payload["has_fir"] is True
    response = exit_(office, "waste", eer_code="2030", fir_number="1")
    assert response.json()["code"] in ("fir_required", "invalid_eer_code")


def test_exits_permissions_by_role():
    opening()
    for role in h.ROLES:
        client = Client()
        h.login(client, role)
        response = exit_(client, "own_reuse", "1.00")
        assert response.status_code == (201 if role in STAFF else 403), (role, response.content)
        listing = client.get("/api/v1/pomace/movements/")
        assert listing.status_code == (200 if role in STAFF else 403)
    assert exit_(Client(), "own_reuse", "1.00").status_code in (401, 403)


def test_the_exit_publishes_ids_only_after_the_commit(office, monkeypatch, django_capture_on_commit_callbacks):
    events = h.sent_events(monkeypatch)
    opening()
    plant = h.company(full_name="Sansificio Rossi Mario")
    with django_capture_on_commit_callbacks(execute=True):
        response = exit_(office, "pomace_plant", counterparty_id=plant.id)
    assert response.status_code == 201
    staff = [payload for group, payload in events if group == "staff" and payload["event"] == "pomace.updated"]
    assert staff and staff[0]["movement_id"] == response.json()["id"]
    assert h.no_names(events, "Sansificio", "Rossi")


# --- the customer's pomace (S-15) ---------------------------------------------------------------


def test_s15_the_pomace_the_customer_keeps_has_no_code_until_the_administrator_chooses_a_tg(office):
    customer = h.sian_helpers.producer()
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_MILLING, olives_kg=D("1000.00"), customer_keeps_pomace=True,
                                weighings=[WeighingFactory(customer=customer, net_kg=D("1000.000"), occurred_at=h.NOW)])
    MillingBatch.objects.create(ticket=ticket, started_at=h.NOW)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None, oil_kg=D("150.00"), destination="t0a")
    response = h.post(office, RETURNS, {"ticket_id": ticket.id, "kg": "400.00"})
    assert response.status_code == 201, response.content
    line = h.sian_helpers.line(f"pomace:{response.json()['id']}")
    assert (line.code, line.needs_code, line.is_third_party, line.customer_id) == (None, True, True, customer.id)
    assert office.get(f"/api/v1/sian/operations/{line.id}/").json()["suggested_code"] == "TG3"
    admin = h.user(R.ROLE_ADMIN)
    outcome = confirm([line], admin)[line.id]
    assert outcome["outcome"] == "check_failed" and "code_valid" in failed_checks(outcome)
    with pytest.raises(review.SianError) as wrong:
        review.patch(line.id, {"code": "T6", "reason": h.REASON}, actor=admin)
    assert wrong.value.code == "invalid_code"
    review.patch(line.id, {"code": "TG3", "reason": h.REASON}, actor=admin)
    assert confirm([line], admin)[line.id]["outcome"] == "confirmed"
    line.refresh_from_db()
    assert line.code.code == "TG3"
    # the mill's pomace is not the customer's to take
    other, _batch = h.complete()
    assert h.post(office, RETURNS, {"ticket_id": other.id, "kg": "1.00"}).json()["code"] == "pomace_not_customer"


# --- inventories (S-05, S-06) -------------------------------------------------------------------


@pytest.mark.parametrize(("physical", "code", "kg"), [("4700.00", "G6", "300.00"), ("5200.00", "G7", "200.00")])
def test_s05_the_inventory_difference_is_a_g6_or_a_g7(office, physical, code, kg):
    opening("5000.00")
    preview = office.get(f"{INVENTORIES}preview/").json()
    assert preview["theoretical_kg"] == "5000.00"
    upload = SimpleUploadedFile("verbale.pdf", b"%PDF-1.4 verbale", content_type="application/pdf")
    response = office.post(INVENTORIES, {"physical_kg": physical, "notes": "Conta di fine mese", "report_file": upload})
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["theoretical_kg"], data["physical_kg"], data["code"], data["has_report"]) == ("5000.00", physical, code, True)
    line = h.sian_helpers.line(f"pomace_inventory:{data['id']}")
    assert (line.code.code, str(line.pomace_kg), line.operation_date) == (code, kg, h.TODAY)
    assert book() == physical
    assert office.get(f"{INVENTORIES}{data['id']}/report/").content == b"%PDF-1.4 verbale"


def test_an_inventory_equal_to_the_book_has_no_draft_and_a_voided_one_cancels_its_draft(office, admin):
    opening("5000.00")
    same = h.post(office, INVENTORIES, {"physical_kg": "5000.00"}).json()
    assert same["code"] is None and not heads(f"pomace_inventory:{same['id']}")
    inventory = h.post(office, INVENTORIES, {"physical_kg": "4000.00"}).json()
    assert h.post(office, f"{INVENTORIES}{inventory['id']}/void/", {"reason": h.REASON}).status_code == 403
    response = h.post(admin, f"{INVENTORIES}{inventory['id']}/void/", {"reason": h.REASON})
    assert response.status_code == 200, response.content
    assert book() == "5000.00"
    assert h.sian_helpers.line(f"pomace_inventory:{inventory['id']}").status == "cancelled"
    again = h.post(admin, f"{INVENTORIES}{inventory['id']}/void/", {"reason": h.REASON})
    assert again.json()["code"] == "already_voided"


def test_s06_an_exit_beyond_the_book_warns_and_its_g3_waits_for_the_g7(office):
    opening("1000.00")
    plant = h.company()
    response = exit_(office, "pomace_plant", "1200.00", counterparty_id=plant.id)
    assert response.status_code == 201
    assert response.json()["warnings"] == [{"code": "pomace_theoretical_negative", "severity": "warning",
                                            "available_kg": "1000.00", "required_kg": "1200.00", "owner_id": None}]
    g3 = h.sian_helpers.line(f"pomace:{response.json()['id']}")
    admin = h.user(R.ROLE_ADMIN)
    outcome = confirm([g3], admin)[g3.id]
    stock = next(result for result in outcome.get("checks", []) if result["code"] == "stock_non_negative")
    assert (outcome["outcome"], stock["available_kg"], stock["required_kg"]) == ("check_failed", "1000.00", "1200.00")
    inventory = h.post(office, INVENTORIES, {"physical_kg": "0"}).json()
    assert (inventory["theoretical_kg"], inventory["code"]) == ("-200.00", "G7")
    g7 = h.sian_helpers.line(f"pomace_inventory:{inventory['id']}")
    assert str(g7.pomace_kg) == "200.00"
    outcomes = confirm([g3, g7], admin)
    assert {row["outcome"] for row in outcomes.values()} == {"confirmed"}


# --- reversal and the DDT -----------------------------------------------------------------------


def test_reversing_an_exit_needs_the_policy_role_and_cancels_its_draft(office, admin):
    opening()
    movement = exit_(office, "own_reuse", "100.00").json()
    url = f"/api/v1/pomace/movements/{movement['id']}/reverse/"
    assert h.post(office, url, {"reason": h.REASON}).status_code == 403
    assert h.post(admin, url, {"reason": "corto"}).json()["code"] == "reason_required"
    response = h.post(admin, url, {"reason": h.REASON})
    assert response.status_code == 201, response.content
    assert h.sian_helpers.line(f"pomace:{movement['id']}").status == "cancelled"
    assert h.post(admin, url, {"reason": h.REASON}).json()["code"] == "already_reversed"
    assert h.post(admin, f"/api/v1/pomace/movements/{response.json()['id']}/reverse/", {"reason": h.REASON}).json()["code"] == (
        "not_reversible")
    production = PomaceMovementFactory()
    refused = h.post(admin, f"/api/v1/pomace/movements/{production.id}/reverse/", {"reason": h.REASON}).json()
    assert (refused["code"], refused["action"]) == ("use_source_action", "reopen_milling")


def test_an_exit_with_its_ddt_is_reversed_after_voiding_the_ddt_which_removes_the_document(office, admin, monkeypatch):
    mill_data()
    opening()
    plant = h.company()
    movement = exit_(office, "pomace_plant", "500.00", counterparty_id=plant.id).json()
    note = h.post(office, f"/api/v1/pomace/movements/{movement['id']}/ddt/", {"transport_by": "carrier",
                                                                               "carrier_name": "Trasporti Verdi"}).json()["note"]
    assert h.post(office, f"/api/v1/pomace/movements/{movement['id']}/ddt/", {}).json()["code"] == "movement_in_ddt"
    reverse = f"/api/v1/pomace/movements/{movement['id']}/reverse/"
    assert h.post(admin, reverse, {"reason": h.REASON}).json()["code"] == "delivery_note_issued"
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    printed = office.post(f"/api/v1/delivery-notes/{note['id']}/pdf/")
    assert printed.status_code == 200 and b"Destinatario" in printed.content and b"proprietario dell" not in printed.content
    assert len(re.findall(rb"Copia", printed.content)) >= 3  # mill, customer and carrier
    assert h.post(admin, f"/api/v1/delivery-notes/{note['id']}/void/", {"reason": h.REASON}).status_code == 200
    line = h.sian_helpers.line(f"pomace:{movement['id']}")
    assert (line.document_type, line.document_number) == ("", "")
    assert h.post(admin, reverse, {"reason": h.REASON}).status_code == 201
    listing = office.get("/api/v1/delivery-notes/").json()
    assert any(row["kind"] == "pomace" and row["lines"][0]["kind"] == "pomace" for row in listing["results"])


def test_no_ddt_for_a_waste_nor_for_a_sale_without_a_counterparty(office):
    mill_data()
    opening()
    sale = PomaceMovementFactory(exit=True, counterparty=None, kg=D("10.00"))  # a G3 recorded without its company
    refused = h.post(office, f"/api/v1/pomace/movements/{sale.id}/ddt/", {})
    assert (refused.status_code, refused.json()["code"], refused.json()["movement_id"]) == (
        409, "movement_without_counterparty", sale.id)
    sale.refresh_from_db()
    assert sale.delivery_note_id is None
    upload = SimpleUploadedFile("fir.pdf", b"%PDF fir", content_type="application/pdf")
    waste = office.post(EXITS, {"destination": "waste", "kg": "1.00", "eer_code": "020301", "fir_number": "9",
                                "fir_file": upload}).json()
    assert waste["ddt_allowed"] is False
    assert h.post(office, f"/api/v1/pomace/movements/{waste['id']}/ddt/", {}).json()["code"] == "ddt_not_applicable"


@pytest.mark.parametrize("destination", ["own_establishment", "own_reuse"])
def test_s8_the_ddt_of_a_g5_or_g9_without_a_counterparty_goes_to_the_mills_own_site(office, admin, monkeypatch, destination):
    config = mill_data()
    opening()
    movement = exit_(office, destination, "10.00").json()
    assert movement["ddt_allowed"] is True
    response = h.post(office, f"/api/v1/pomace/movements/{movement['id']}/ddt/", {"notes": "Destinazione: stabilimento di Andria"})
    assert response.status_code == 201, response.content
    note = response.json()["note"]
    assert (note["customer"], note["recipient_name"]) == (None, config.legal_name)
    assert note["recipient"] == {"customer_number": None, "name": config.legal_name, "address": config.plant_address, "city": "",
                                 "country": "", "own_site": True}
    assert DeliveryNote.objects.get(pk=note["id"]).customer_id is None
    issued = AuditEvent.objects.get(event_type="ddt.issued", payload__note_id=note["id"]).payload
    assert (issued["customer_number"], issued["own_site"]) == (None, True)
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    printed = office.post(f"/api/v1/delivery-notes/{note['id']}/pdf/")
    assert printed.status_code == 200 and b"Sede propria del mittente" in printed.content and b"Cliente n. None" not in printed.content
    listing = office.get("/api/v1/delivery-notes/").json()
    assert next(row for row in listing["results"] if row["id"] == note["id"])["customer"] is None
    assert h.post(admin, f"/api/v1/delivery-notes/{note['id']}/void/", {"reason": h.REASON}).status_code == 200
    assert AuditEvent.objects.get(event_type="ddt.voided", payload__note_id=note["id"]).payload["customer_number"] is None
    # the way back of 0106 (customer NOT NULL again) refuses while such a DDT exists
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0106_wgs_fix_ordinances_declarations")
    with pytest.raises(RuntimeError, match="sede propria"):
        migration.refuse_own_site_notes(django_apps, None)
    DeliveryNote.objects.filter(customer__isnull=True).update(customer=CustomerFactory())
    migration.refuse_own_site_notes(django_apps, None)  # none left: the way back goes on


def test_6_the_owner_corrected_later_moves_the_past_stock_and_never_doubles_it(office, monkeypatch):
    customer = h.sian_helpers.producer()
    ticket, _batch = h.complete(customer=customer)  # 400.00 kg of the mill at the completion, 25/11 10:00
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 11, 28))
    response = h.patch(office, f"/api/v1/pomace/partite/{ticket.id}/", {"customer_keeps_pomace": True})
    assert response.status_code == 200, response.content
    day = pomace.end_of(date(2026, 11, 26))
    assert (str(pomace.book_stock(None, until=day)), str(pomace.book_stock(customer.id, until=day))) == ("0.00", "400.00")
    reversal = PM.objects.get(ticket=ticket, kind=PM.KIND_REVERSAL)
    assert (reversal.occurred_at, reversal.campaign_id) == (reversal.reverses.occurred_at, reversal.reverses.campaign_id)
    # the count of a past day sees the pomace with its new owner only
    inventory = h.post(office, INVENTORIES, {"counted_on": "2026-11-26", "physical_kg": "0.00"})
    assert inventory.status_code == 201, inventory.content
    assert (inventory.json()["theoretical_kg"], inventory.json()["movement_id"]) == ("0.00", None)


def test_summary_and_movements_list(office):
    customer = CustomerFactory()
    PomaceMovementFactory(owner=customer)
    opening("100.00")
    summary = office.get("/api/v1/pomace/summary/").json()
    assert (summary["mill_book_kg"], summary["percent_configured"], summary["sian_pomace_percent"]) == ("100.00", True, "40.00")
    assert summary["customers"] == [{"customer_id": customer.id, "customer_number": customer.customer_number, "book_kg": "400.00"}]
    assert {row["destination"]: row["code"] for row in summary["destinations"]}["waste"] is None
    listing = office.get("/api/v1/pomace/movements/?owner=mill").json()
    assert listing["count"] == 1 and listing["results"][0]["kind"] == "opening_balance"
    assert office.get("/api/v1/pomace/movements/?kind=nope").status_code == 400


def test_the_partite_of_the_pomace_are_found_by_queue_or_customer_number(office):
    first, _batch = h.complete(customer=h.sian_helpers.producer(customer_number="70001"))
    second, _batch = h.complete(customer=h.sian_helpers.producer(customer_number="70002"))

    def found(term):
        return [row["ticket_id"] for row in office.get("/api/v1/pomace/partite/", {"search": term}).json()["results"]]

    assert found(str(first.queue_number)) == [first.id]
    assert found("70002") == [second.id]
    assert found("nessuno") == []
    assert sorted(found("")) == sorted([first.id, second.id])


def test_the_pomace_value_warning_is_informative(office):
    AdminPolicy.objects.filter(pk=1).update(pomace_value_per_tonne=D("30.00"))
    ticket, _batch = h.complete(olives="1000.00")  # 400 kg of pomace: 12.00 €
    assert pomace.value_warning(ticket, cash_amount=D("200.00")) == {
        "code": "pomace_value_over_5pct", "severity": "info", "ticket_id": ticket.id, "pomace_value": "12.00",
        "cash_amount": "200.00"}
    assert pomace.value_warning(ticket, cash_amount=D("240.00")) is None  # exactly 5 %


def test_a_production_reversed_by_an_owner_changed_twice_is_counted_once(office):
    AdminPolicy.objects.filter(pk=1).update(pomace_value_per_tonne=D("30.00"))
    ticket, _batch = h.complete(customer=h.sian_helpers.producer(), olives="1000.00")  # 400 kg of the mill: 12.00 €
    for keeps in (True, False):  # mill -> customer -> mill: two productions of the mill, one reversed
        assert h.patch(office, f"/api/v1/pomace/partite/{ticket.id}/", {"customer_keeps_pomace": keeps}).status_code == 200
    assert PM.objects.filter(ticket=ticket, kind=PM.KIND_THEORETICAL_PRODUCTION, owner__isnull=True).count() == 2
    assert pomace.value_warning(ticket, cash_amount=D("200.00"))["pomace_value"] == "12.00"
    assert pomace.value_warning(ticket, cash_amount=D("400.00")) is None  # 3 %
    assert office.get("/api/v1/pomace/summary/").json()["campaign_production_kg"] == "400.00"


@pytest.mark.django_db(transaction=True)
def test_two_exits_of_the_same_weighing_at_once_only_one_wins(monkeypatch):
    h.setup(monkeypatch)
    opening("10000.00")
    weighing = WeighingFactory(net_kg=D("700.000"), occurred_at=h.NOW)
    actor = h.user(R.ROLE_OFFICE)
    barrier = threading.Barrier(2)
    outcomes = []

    def run():
        close_old_connections()
        try:
            barrier.wait()
            pomace.record_exit({"destination": "own_reuse", "weighing_id": weighing.id}, actor=actor)
            outcomes.append("ok")
        except pomace.PomaceError as exc:
            outcomes.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=run) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(outcomes) == ["ok", "weighing_in_use"]
    assert PM.objects.filter(weighing=weighing).count() == 1
    assert PomaceInventory.objects.count() == 0


# --- the register's rebuild and the export file --------------------------------------------------


def test_the_rebuild_brings_back_the_drafts_of_the_pomace_and_the_export_names_its_kg(office):
    from oilmill.services.sian import register
    from oilmill.services.sian.adapters.provisional_csv_v0 import OPERATION_COLUMNS, operation_row

    opening()
    plant = h.company()
    movement, _warnings = pomace.record_exit({"destination": "pomace_plant", "kg": "321.00", "counterparty_id": plant.id},
                                             actor=office.user)
    inventory, _difference = pomace.record_inventory({"physical_kg": "4000.00"}, actor=office.user)
    keys = {f"pomace:{movement.id}", f"pomace_inventory:{inventory.id}"}
    SianOperation.objects.filter(source_key__in=keys).delete()
    result = register.rebuild(actor=h.user(R.ROLE_ADMIN))
    assert set(SianOperation.objects.filter(id__in=result["operation_ids"]).values_list("source_key", flat=True)) >= keys
    g3 = h.sian_helpers.line(f"pomace:{movement.id}")
    g6 = h.sian_helpers.line(f"pomace_inventory:{inventory.id}")
    assert (str(g6.pomace_kg), g6.code.code) == ("679.00", "G6")  # 5000 - 321 - 4000
    row = operation_row(g3)
    assert set(row) == set(OPERATION_COLUMNS)
    assert (row["codice_operazione"], row["kg_sansa_scarico"], row["kg_sansa_carico"], row["kg_olio_scarico"]) == (
        "G3", "321.00", "", "")
    assert operation_row(g6)["kg_sansa_scarico"] == "679.00"


MISSING = "/api/v1/pomace/missing-productions/"


def test_a_milling_completed_before_the_percentage_gets_its_pomace_afterwards(office, admin):
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    ticket, batch = h.complete(olives="1000.00")
    assert not PM.objects.filter(milling_batch=batch).exists()
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=D("40.00"))
    listed = office.get(MISSING).json()
    assert (listed["count"], listed["next"]) == (1, None)
    assert {key: listed["results"][0][key] for key in ("milling_batch_id", "ticket_id", "queue_number", "olives_kg",
                                                       "theoretical_kg")} == {
        "milling_batch_id": batch.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
        "olives_kg": "1000.00", "theoretical_kg": "400.00"}
    assert h.post(office, MISSING, {"milling_batch_id": batch.id, "reason": h.REASON}).status_code == 403
    response = h.post(admin, MISSING, {"milling_batch_id": batch.id, "reason": h.REASON})
    assert response.status_code == 201, response.json()
    movement = PM.objects.get(milling_batch=batch)
    assert (movement.kind, movement.kg, movement.occurred_at, movement.owner_id) == (
        PM.KIND_THEORETICAL_PRODUCTION, D("400.00"), batch.completed_at, None)
    assert book() == "400.00"
    assert office.get(MISSING).json()["count"] == 0
    again = h.post(admin, MISSING, {"milling_batch_id": batch.id, "reason": h.REASON})
    assert (again.status_code, again.json()["code"]) == (409, "production_exists")
    assert AuditEvent.objects.get(event_type="pomace.production_recorded").payload["milling_batch_id"] == batch.id


def test_the_missing_pomace_needs_the_percentage_and_a_completed_milling(admin):
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    _ticket, batch = h.complete(olives="1000.00")
    refused = h.post(admin, MISSING, {"milling_batch_id": batch.id, "reason": h.REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "pomace_percent_missing")
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=D("40.00"))
    assert h.post(admin, MISSING, {"milling_batch_id": 999999, "reason": h.REASON}).json()["code"] == "invalid_milling"
    assert h.post(admin, MISSING, {"milling_batch_id": batch.id, "reason": "corto"}).json()["code"] == "reason_required"
    assert not PM.objects.filter(milling_batch=batch).exists()


def test_the_missing_pomace_of_a_milling_of_another_campaign_is_refused(admin):
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    ticket, batch = h.complete(olives="1000.00")
    previous = Campaign.for_date(date(2026, 3, 1))  # 2025/2026: its register is closed
    QueueTicket.objects.filter(pk=ticket.pk).update(campaign=previous)
    AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=D("40.00"))
    assert admin.get(MISSING).json()["count"] == 0
    refused = h.post(admin, MISSING, {"milling_batch_id": batch.id, "reason": h.REASON})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("campaign")) == (
        409, "milling_other_campaign", previous.label)
    assert not PM.objects.filter(milling_batch=batch).exists()


@pytest.mark.parametrize(("path", "add"), [
    ("/api/v1/pomace/movements/", PomaceMovementFactory),
    (INVENTORIES, PomaceInventoryFactory),
    ("/api/v1/pomace/partite/", PomaceMovementFactory),
    ("/api/v1/vegetation-water/movements/", VegetationWaterMovementFactory),
    (MISSING, lambda: h.complete(olives="1000.00")),
])
def test_the_lists_are_paged_as_every_list_and_their_queries_never_grow(office, django_assert_max_num_queries, path, add):
    if path == MISSING:
        AdminPolicy.objects.filter(pk=1).update(sian_pomace_percent=None)
    add()
    with CaptureQueriesContext(connection) as one:
        body = office.get(path).json()
    assert (set(body), body["count"], body["next"]) == ({"count", "next", "previous", "results"}, 1, None)
    for _ in range(4):
        add()
    with django_assert_max_num_queries(len(one)):
        body = office.get(path, {"page_size": 2}).json()
    assert (body["count"], len(body["results"]), body["next"] is not None) == (5, 2, True)
