"""The fix round of the SIAN register (wave F, ADM-4): the domain review (B1, A1, A2, A3, M1, M6-M9
and the low ones), the backend review (ALTO 2, MEDIO 3-5, BASSO 7-8), the security review
(formula injection, the outcome file) and the frontend's backend needs (the deadline filter, the
subject code, the SIAN actions of the reconciliation, the partita removed). Also the E2E ADM4-2b
loop: a check that changes nothing publishes nothing. Time fixed on 25/11/2026 10:00 Europe/Rome;
kg as strings."""

import csv
import io
import threading
import zipfile
from datetime import time, timedelta
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection, transaction

from oilmill import oil_categories
from oilmill.models import AdminPolicy, AuditEvent, MillingBatch, OilClassification, SianOperation, SianSubmission
from oilmill.services import molenda, sian_hooks, staff_alerts, stock
from oilmill.services import queue as queue_service
from oilmill.services.sian import SianError, checks, classifications, register, review, submissions
from oilmill.services.sian.adapters.provisional_csv_v0 import OPERATION_COLUMNS, operation_row, quantities
from oilmill.tests.factories import BottlingRunFactory, DeliveryNoteLineFactory, UserFactory
from oilmill.tests.sian_helpers import (
    NOW,
    TODAY,
    D,
    Q,
    batch_line,
    complete,
    confirm_all,
    deposit,
    line,
    login,
    mark_sent,
    patch,
    post,
    producer,
    setup_time,
    tank,
)
from oilmill.tests.stock_helpers import milled, price_list

pytestmark = pytest.mark.django_db
OPS = "/api/v1/sian/operations/"
CLASSIFICATIONS = "/api/v1/sian/classifications/"
DOP = {"certification": "dop", "certification_name": "Terra di Bari"}
DOCUMENT = {"customer_document_number": "DDT 7", "customer_document_date": TODAY}
REASON = "Analisi chimico-fisica e panel test"
# wave G (WG-Q): a classification rests on an analysis (test_quality_classification.py); these tests
# of the register classify with the policy "confirm" and the missing analysis confirmed
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm",
                                            classification_analysis_required_lampante="confirm")


@pytest.fixture
def admin():
    return UserFactory(role="admin")


@pytest.fixture
def listed():
    return price_list()


def _results(operation, actor, *, with_ids=()):
    rows = {row["id"]: row for row in review.check([operation.id, *with_ids], actor=actor)}
    return {result["code"]: result for result in rows[operation.id]["checks"]}


def _stored(operation):
    """The checks of the line as it is stored (no recompute from the source first)."""
    stored = SianOperation.objects.select_related(*review.LINE_RELATED).get(pk=operation.pk)
    return {result["code"]: result for result in checks.run([stored], policy=AdminPolicy.get_current())[stored.id]}


def _zip_rows(submission, name="operazioni.csv"):
    archive = zipfile.ZipFile(io.BytesIO(bytes(submission.content)))
    return list(csv.DictReader(io.StringIO(archive.read(name).decode("utf-8-sig")), delimiter=";"))


def _export(admin_client, lines):
    response = post(admin_client, "/api/v1/sian/submissions/", {"ids": [item.id for item in lines]})
    assert response.status_code == 201, response.content
    return SianSubmission.objects.get(pk=response.json()["id"])


# --- the E2E ADM4-2b loop: check → sian.updated → reload → check ... ------------------------------


def _check_until_quiet(operation, actor, monkeypatch, *, limit=10):
    """A client that checks the line again at every ``sian.updated`` (the confirmation dialog of a
    line reloaded by the event): how many checks before no event comes back."""
    events = []
    monkeypatch.setattr(staff_alerts, "publish", lambda event, **ids: events.append(event))
    rounds = 0
    while rounds < limit:
        events.clear()
        review.check([operation.id], actor=actor)
        rounds += 1
        if "sian.updated" not in events:
            break
    return rounds


def test_a_check_that_changes_nothing_publishes_nothing_so_a_client_rechecking_on_events_stops(admin, monkeypatch):
    """Before the fix every check published ``sian.updated`` for its open lines: the confirmation
    dialog opened from the line's flyout re-ran the check on every reload of the line, the
    backend answered with another event, and the loop starved the single sync thread of daphne
    (E2E ADM4-2b: the confirm never answered, then not even /auth/state/)."""
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin)
    operation = batch_line(batch)
    assert _check_until_quiet(operation, admin, monkeypatch) == 2  # the first stores the results, the second is quiet
    # a check of an unchanged line writes nothing either: not even updated_at
    stamp = SianOperation.objects.get(pk=operation.pk).updated_at
    audits = AuditEvent.objects.count()
    monkeypatch.setattr("django.utils.timezone.now", lambda: NOW + timedelta(minutes=5))
    events = []
    monkeypatch.setattr(staff_alerts, "publish", lambda event, **ids: events.append(event))
    review.check([operation.id], actor=admin)
    assert (events, SianOperation.objects.get(pk=operation.pk).updated_at, AuditEvent.objects.count()) == ([], stamp, audits)
    # with four eyes, the line waiting for the second confirmation: the superuser's dialog checks it
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    (row,), _status = confirm_all([operation], admin, acknowledge=("code_unverified", "establishment_code"))
    assert row["outcome"] == "awaiting_second"
    superuser = UserFactory(role="superuser")
    assert _check_until_quiet(SianOperation.objects.get(pk=operation.pk), superuser, monkeypatch) <= 2
    # a refused confirmation (the same user again) that stores the same results is no event either
    events = []
    monkeypatch.setattr(staff_alerts, "publish", lambda event, **ids: events.append(event))
    rows, status = review.confirm([operation.id], actor=admin, acknowledge=["code_unverified"])
    assert (status, rows[0]["outcome"], events) == (409, "four_eyes_same_user", [])


# --- B1: no T16/M2 for the DOP/IGP oil -----------------------------------------------------------------


def test_b1_a_dop_line_with_a_code_forbidden_for_the_dop_is_blocked(admin):
    _ticket, batch = complete(weighing_fields={**DOP, **DOCUMENT}, actor=admin)
    operation = batch_line(batch)
    SianOperation.objects.filter(pk=operation.pk).update(code=register.code_row("T16", TODAY))
    result = _stored(operation)["code_valid"]
    assert (result["passed"], result["severity"], result["dop_forbidden"]) == (False, "block", True)
    assert "DOP/IGP" in result["message"]


def test_b1_rebuild_creates_the_declassification_before_the_transfer(admin):
    source, dop_tank = tank(), tank()
    customer, dop_owner = producer(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(dop_tank, customer=dop_owner, kg="50.00", actor=admin, weighing_fields=DOP)
    movements, _w = stock.transfer(from_tank=source, to_tank=dop_tank, owner=customer, kg=D("10.00"),
                                   reason="Travaso nella botte del DOP", actor=admin, acknowledge=["tank_mixed_origin"])
    keys = [f"declass:{movements[0].id}:dst:{dop_owner.id}", f"movement:{movements[0].id}"]
    SianOperation.objects.filter(source_key__in=keys).delete()
    register.rebuild(actor=admin)
    first, second = (line(key) for key in keys)
    assert (first.code.code, second.code.code) == ("T11", "T12") and first.id < second.id
    # the transfer reversed: both lines go
    stock.reverse(movements[0], reason="Travaso registrato per errore", actor=admin)
    assert {line(key).status for key in keys} == {"cancelled"}


# --- A1: the classification of the oil (T10/O0, T11/O1) --------------------------------------------------


ACK = ("code_unverified", "document_required", "older_drafts_pending")


def _pending_tank(admin, *, kg="100.00"):
    storage = tank(sian_code="S1")
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg=kg, actor=admin)
    return storage, customer, batch_line(batch, "T0B")


def _tl(customer, storage, admin, kg="40.00"):
    run = BottlingRunFactory(order__customer=customer, tank=storage, category="evo", bulk_kg=D(kg), liters_obtained=D("43.60"))
    sian_hooks.on_bottling_run(run, actor=admin)
    return line(f"run:{run.id}")


def test_a1_a_classification_makes_the_pending_oil_extra_vergine_and_the_tl_of_evo_passes(client, admin):
    # without a classification a TL of extra vergine from the oil of a T0B is blocked
    unclassified, other, other_t0b = _pending_tank(admin)
    assert other_t0b.category == "pending"
    before = _results(_tl(other, unclassified, admin), admin, with_ids=[other_t0b.id])["category_consistent"]
    assert not before["passed"] and "not_in_stock" in before["problems"]
    # classified first: T10, then the TL passes
    storage, customer, t0b = _pending_tank(admin)
    office = login(client, "office")
    response = post(office, CLASSIFICATIONS, {"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo",
                                              "analysis_ref": "RdP 2026/118", "reason": REASON, **NO_ANALYSIS})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["kind"], body["category_from"], body["category_to"], body["kg"], body["is_mill"]) == (
        "classification", "pending", "evo", "100.00", False)
    assert body["operation"]["code"] == "T10" and body["owner"]["customer_number"] == customer.customer_number
    t10 = line(f"classification:{body['id']}")
    assert (t10.code.code, t10.customer_id, t10.tank_id, str(t10.oil_kg), t10.category, t10.category_end) == (
        "T10", customer.id, storage.id, "100.00", "pending", "evo")
    assert t10.operation_date == TODAY and "RdP 2026/118" in t10.notes
    rows, _status = confirm_all([t0b, t10], admin, acknowledge=ACK)
    assert {row["outcome"] for row in rows} == {"confirmed"}, rows
    after = _results(_tl(customer, storage, admin), admin)
    assert after["category_consistent"]["passed"] and after["stock_non_negative"]["passed"]
    event = AuditEvent.objects.get(event_type="sian.classification_recorded")
    assert event.payload["customer_number"] == customer.customer_number and customer.full_name not in str(event.payload)
    assert office.get(CLASSIFICATIONS, {"tank_id": storage.id}).json()["results"][0]["id"] == body["id"]


def test_a1_the_unloads_follow_the_classification_and_a_declassification_is_t11(admin):
    storage, customer, t0b = _pending_tank(admin)
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS},
                                  actor=admin)
    t10 = line(f"classification:{item.id}")
    assert (item.kg, t10.category_end) == (D("100.00"), "evo")
    rows, _status = confirm_all([t0b, t10], admin, acknowledge=ACK)
    assert {row["outcome"] for row in rows} == {"confirmed"}, rows
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=admin)
    t6 = line(f"movement:{withdrawal.id}")
    assert t6.category == "evo"  # the register's stock of the tank is extra vergine now
    run = BottlingRunFactory(order__customer=customer, tank=storage, category="evo", bulk_kg=D("40.00"))
    sian_hooks.on_bottling_run(run, actor=admin)
    tl = _results(line(f"run:{run.id}"), admin, with_ids=[t6.id])
    assert tl["category_consistent"]["passed"] and tl["stock_non_negative"]["passed"]
    later = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "virgin",
                                    "reason": "Perdita dei requisiti dell'extra vergine", **NO_ANALYSIS}, actor=admin)
    t11 = line(f"classification:{later.id}")
    assert (later.category_from, t11.code.code, t11.category, t11.category_end, str(t11.oil_kg)) == (
        "evo", "T11", "evo", "virgin", "50.00")


def test_a1_the_mills_oil_is_classified_with_o0(admin, listed):
    mill_tank = tank(sian_code="M9")
    ticket, _batch = complete(kg="48.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    item = classifications.record({"tank_id": mill_tank.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=admin)
    o0 = line(f"classification:{item.id}")
    assert (o0.code.code, o0.customer_id, o0.is_third_party, str(o0.oil_kg), o0.category_end) == ("O0", None, False, "4.80", "evo")
    assert (o0.code.verified, o0.code.source.startswith("Guida rapida registro olio SIAN v6.0")) == (False, True)


def test_a1_the_classification_validations_and_roles(client, admin):
    storage, customer, _t0b = _pending_tank(admin)
    office = login(client, "office")
    body = {"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON}
    assert post(office, CLASSIFICATIONS, {**body, "category_to": "pending"}).json()["code"] == "invalid_category"
    assert post(office, CLASSIFICATIONS, {**body, "category_from": "evo"}).json()["code"] == "category_unchanged"
    assert post(office, CLASSIFICATIONS, {**body, "reason": "corto"}).json()["code"] == "reason_required"
    future = post(office, CLASSIFICATIONS, {**body, "classified_on": (TODAY + timedelta(days=1)).isoformat()})
    assert (future.status_code, future.json()["code"], future.json()["field"]) == (400, "date_in_future", "classified_on")
    empty = post(office, CLASSIFICATIONS, {**body, "tank_id": tank().id})
    assert (empty.status_code, empty.json()["code"]) == (409, "no_stock")
    assert post(office, CLASSIFICATIONS, {**body, "tank_id": 999999}).status_code == 404
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY)
    early = post(office, CLASSIFICATIONS, {**body, "classified_on": (TODAY - timedelta(days=1)).isoformat()})
    assert early.json()["code"] == "before_registry_start"
    for role in ("tablet", "forklift", "viewer"):
        user = login(client, role)
        assert user.get(CLASSIFICATIONS).status_code == 403
        assert post(user, CLASSIFICATIONS, body).status_code == 403
    client.logout()
    assert client.get(CLASSIFICATIONS).status_code in (401, 403)
    assert not OilClassification.objects.exists()


def test_a1_the_reversal_is_for_the_admins_and_cancels_the_line(client, admin):
    storage, customer, _t0b = _pending_tank(admin)
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS},
                                  actor=admin)
    url = f"{CLASSIFICATIONS}{item.id}/reverse/"
    office = login(client, "office")
    assert post(office, url, {"reason": "Analisi del campione sbagliato"}).status_code == 403
    admin_client = login(client, "admin")
    assert post(admin_client, url, {"reason": "corto"}).json()["code"] == "reason_required"
    response = post(admin_client, url, {"reason": "Analisi del campione sbagliato"})
    assert response.status_code == 200 and response.json()["reversed"] is True
    assert line(f"classification:{item.id}").status == "cancelled"
    assert post(admin_client, url, {"reason": "Analisi del campione sbagliato"}).json()["code"] == "already_reversed"
    assert AuditEvent.objects.filter(event_type="sian.classification_reversed").count() == 1
    assert admin_client.get(f"{CLASSIFICATIONS}{item.id}/").json()["operation"]["status"] == "cancelled"


def test_a1_a_line_recorded_by_hand_without_a_fact(client, admin):
    storage, customer, t0b = _pending_tank(admin)
    mark_sent(t0b)  # a line recorded by hand passes the blocking checks of a confirmation: the oil it classifies is there
    admin_client = login(client, "admin")
    body = {"code": "T10", "operation_date": TODAY.isoformat(), "sian_operation_number": "2026/T10-1",
            "reason": "Classificazione inserita sul portale", "tank_id": storage.id, "customer_id": customer.id,
            "oil_kg": "100.00", "category": "pending", "category_end": "evo"}
    response = post(admin_client, f"{OPS}manual/", body)
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["status"], data["manual_entry"], data["source"]["kind"], data["code"]["code"]) == ("accepted", True, "manual", "T10")
    assert data["source_key"].startswith("manual:")
    run = BottlingRunFactory(order__customer=customer, tank=storage, category="evo", bulk_kg=D("40.00"))
    sian_hooks.on_bottling_run(run, actor=admin)
    assert _results(line(f"run:{run.id}"), admin, with_ids=[t0b.id])["category_consistent"]["passed"]
    assert post(admin_client, f"{OPS}manual/", {**body, "code": "T6"}).json()["code"] == "invalid_code"
    assert post(admin_client, f"{OPS}manual/", {**body, "code": "O0"}).json()["field"] == "customer_id"  # O0 is the mill's
    assert post(admin_client, f"{OPS}manual/", {**body, "code": "Z", "notes": ""}).json()["code"] == "notes_required"
    assert post(admin_client, f"{OPS}manual/", {**body, "oil_kg": "0"}).json()["code"] == "invalid_quantity"
    future = post(admin_client, f"{OPS}manual/", {**body, "operation_date": (TODAY + timedelta(days=1)).isoformat()})
    assert (future.status_code, future.json()["code"], future.json()["field"]) == (400, "date_in_future", "operation_date")
    malformed = post(admin_client, f"{OPS}manual/", {**body, "operation_date": "31/12/2026"})
    assert (malformed.status_code, malformed.json()["code"], malformed.json()["field"]) == (400, "invalid_date", "operation_date")
    assert post(login(client, "office"), f"{OPS}manual/", body).status_code == 403


def test_a1_the_checks_of_a_classification(admin):
    storage, customer, _t0b = _pending_tank(admin)
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS},
                                  actor=admin)
    t10 = line(f"classification:{item.id}")
    SianOperation.objects.filter(pk=t10.pk).update(category="virgin")
    result = _stored(t10)["category_consistent"]
    assert "classification_from_pending" in result["problems"]


def test_a1_o0_is_seeded_by_0085_and_its_reverse_keeps_it_when_used():
    import importlib

    from django.apps import apps as django_apps

    from oilmill.models import SianOperationCode

    seed = importlib.import_module("oilmill.migrations.0085_sian_fix_seed_code_o0")
    assert SianOperationCode.objects.filter(code="O0").count() == 1
    seed.seed(django_apps, None)  # idempotent
    code = SianOperationCode.objects.get(code="O0")
    assert (code.unit, code.requires_tank, code.requires_category_end, code.third_party, code.verified) == ("kg", True, True, False,
                                                                                                         False)
    assert "§8.11.4, pp. 69-70" in code.source
    seed.unseed(django_apps, None)
    assert not SianOperationCode.objects.filter(code="O0").exists()
    seed.seed(django_apps, None)
    assert SianOperationCode.objects.filter(code="O0").exists()


# --- A2: the due date of a new registration after a rejection ------------------------------------------


def test_a2_a_registration_again_after_a_rejection_is_due_from_the_day_of_the_fact(admin):
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin, when=NOW - timedelta(days=3))
    original = batch_line(batch)
    assert original.due_date == TODAY + timedelta(days=3)
    mark_sent(original, status="rejected", number="")
    (revision,) = register.sync_keys([original.source_key], actor=admin, reason="Respinta dal SIAN: recipiente sconosciuto")
    assert (revision.revision, revision.action, revision.due_date) == (1, "insert", TODAY + timedelta(days=3))


# --- A3: the fields of the DOP/IGP oil -------------------------------------------------------------------


def test_a3_the_dop_fields_known_are_filled_the_others_warn_and_may_block(client, admin):
    _ticket, batch = complete(weighing_fields={**DOP, **DOCUMENT, "harvest_date": TODAY - timedelta(days=1)}, actor=admin)
    t0a = batch_line(batch)
    assert (t0a.milling_date, t0a.milling_time, t0a.vintage, t0a.harvest_date, t0a.harvest_time) == (
        TODAY, time(8, 0), 2026, TODAY - timedelta(days=1), None)
    result = _results(t0a, admin)["dop_fields_required"]
    assert (result["passed"], result["severity"], result["missing"], result["message"]) == (
        False, "warn", ["harvest_time"], "Partita DOP/IGP: completare i campi.")
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"dop_fields_required": "block"})
    assert _results(t0a, admin)["dop_fields_required"]["severity"] == "block"
    office = login(client, "office")
    response = patch(office, f"{OPS}{t0a.id}/", {"harvest_time": "07:30", "collar_series_from": "A0001", "reason": REASON})
    assert response.status_code == 200, response.content
    assert response.json()["dop"]["harvest_time"] == "07:30" and "harvest_time" in response.json()["editable_fields"]
    assert _results(t0a, admin)["dop_fields_required"]["passed"]
    assert patch(office, f"{OPS}{t0a.id}/", {"harvest_time": "25:00", "reason": REASON}).json()["code"] == "invalid_value"
    assert patch(office, f"{OPS}{t0a.id}/", {"package_capacity_liters": "0.7505", "reason": REASON}).json()["code"] == "invalid_value"
    event = AuditEvent.objects.filter(event_type="sian.draft_edited").latest("id")
    assert event.after == {"harvest_time": "07:30:00", "has_collar_series_from": True}
    # a conventional partita has none of them
    _ticket, plain = complete(weighing_fields=DOCUMENT, actor=admin)
    assert "dop_fields_required" not in _results(batch_line(plain), admin)


def test_a3_the_file_has_the_dop_columns(client, admin):
    admin_client = login(client, "admin")
    AdminPolicy.objects.filter(pk=1).update(sian_rettifica_four_eyes=False)
    _ticket, batch = complete(weighing_fields={**DOP, **DOCUMENT}, actor=admin)
    t0a = batch_line(batch)
    confirm_all([t0a], admin, acknowledge=("code_unverified", "dop_fields_required"))
    (row,) = _zip_rows(_export(admin_client, [t0a]))
    assert (row["dop_igp"], row["annata"], row["data_molitura"], row["ora_molitura"], row["ora_raccolta"]) == (
        "DOP", "2026", TODAY.isoformat(), "08:00", "")
    assert (row["origine_macroarea"], row["origine_specifica"]) == ("13", "Terra di Bari")


# --- M6, M7: the molenda's T6 and C4 ----------------------------------------------------------------------


def test_m6_m7_the_molenda_lines_date_their_document_and_the_t6_needs_the_invoice(client, admin, listed):
    storage, mill_tank = tank(), tank()
    ticket, _batch = deposit(storage, kg="37.79", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    unload = stock.TM.objects.get(kind=stock.TM.KIND_MOLENDA_UNLOAD)
    load = stock.TM.objects.get(kind=stock.TM.KIND_MOLENDA_LOAD)
    t6, c4 = line(f"movement:{unload.id}"), line(f"movement:{load.id}")
    assert (t6.document_type, t6.document_date, c4.document_type, c4.document_date) == ("see_notes", TODAY, "see_notes", TODAY)
    result = _results(t6, admin)["document_required"]
    assert (result["passed"], result["invoice_reference_missing"]) == (False, True)
    notes = t6.notes.replace("riferimento alla fattura d'acquisto: da indicare", "fattura d'acquisto n. 12 del 25/11/2026")
    assert patch(login(client, "office"), f"{OPS}{t6.id}/", {"notes": notes, "reason": REASON}).status_code == 200
    assert _results(t6, admin)["document_required"]["passed"]


# --- M8, M9 and the low ones: the provisional file ------------------------------------------------------


def test_m8_a_loss_is_an_unload_in_the_file():
    for code in ("SP", "TP1"):
        operation = SianOperation(code=register.code_row(code, TODAY), oil_kg=D("1.50"))
        columns = quantities(operation)
        assert (columns["kg_olio_scarico"], columns["kg_perdite_cali"], columns["kg_olio_carico"]) == ("1.50", "", "")


def test_m9_the_file_has_both_ends_of_a_transfer_the_organic_flags_and_no_origin_for_the_lampante(admin):
    source, target = tank(sian_code="SA"), tank(sian_code="SB")
    customer = producer()
    deposit(source, customer=customer, kg="100.00", actor=admin, weighing_fields={"is_organic": True})
    deposit(target, kg="30.00", actor=admin)
    movements, _w = stock.transfer(from_tank=source, to_tank=target, owner=customer, kg=D("10.00"), reason="Travaso di prova",
                                   actor=admin, acknowledge=["tank_mixed_origin"])
    t12 = SianOperation.objects.select_related(*review.LINE_RELATED).get(pk=line(f"movement:{movements[0].id}").pk)
    row = operation_row(t12)
    assert set(row) == set(OPERATION_COLUMNS)
    assert (row["categoria_inizio"], row["categoria_fine"], row["origine_macroarea"], row["origine_macroarea_fine"]) == (
        "pending", "pending", "1", "1")
    assert (row["biologico"], row["biologico_fine"], row["in_conversione"]) == ("S", "N", "N")  # BIO lost in the mix
    t12.category = "lampante"
    t12.category_end = "lampante"
    row = operation_row(t12)
    assert (row["origine_macroarea"], row["origine_specifica"], row["origine_macroarea_fine"]) == ("", "", "")


def test_the_origin_rules_of_the_guide(admin):
    _ticket, batch = complete(weighing_fields={**DOP, **DOCUMENT}, actor=admin)
    operation = batch_line(batch)
    for origin_code, specific, passed in (("12", "Terra di Bari", True), ("14", "Kalamata", True), ("1", "", False),
                                          ("13", "", False)):
        SianOperation.objects.filter(pk=operation.pk).update(origin_code=origin_code, origin_specific=specific)
        assert _stored(operation)["origin_required"]["passed"] is passed, origin_code
    _ticket, plain_batch = complete(weighing_fields=DOCUMENT, actor=admin)
    plain = batch_line(plain_batch)
    for origin_code, specific, problem in (("2", "", "specific_missing"), ("2", "Spagna", None), ("13", "Bari", "not_certified")):
        SianOperation.objects.filter(pk=plain.pk).update(origin_code=origin_code, origin_specific=specific)
        assert _stored(plain)["origin_required"].get("problem") == problem, origin_code
    SianOperation.objects.filter(pk=plain.pk).update(category="lampante", origin_code="")
    assert "origin_required" not in _stored(plain)


def test_a_c4_follows_the_category_of_its_t0a_while_both_are_drafts(client, admin, listed):
    mill_tank = tank()
    ticket, batch = complete(kg="48.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    c4 = line(f"movement:{stock.TM.objects.get(kind=stock.TM.KIND_MOLENDA_LOAD).id}")
    assert c4.category == "pending"
    t0a = batch_line(batch)
    assert patch(login(client, "office"), f"{OPS}{t0a.id}/", {"category": "lampante", "reason": REASON}).status_code == 200
    c4.refresh_from_db()
    assert c4.category == "lampante"


def test_m1_the_policy_lists_the_shared_vocabulary(client):
    body = login(client, "office").get("/api/v1/admin-policy/sian/").json()
    assert [(item["code"], item["label"]) for item in body["categories"]] == list(oil_categories.LABELS.items())
    assert body["manual_codes"] == ["O0", "O1", "T10", "T11", "Z"]


# --- ALTO 2: back after a cancellation accepted ------------------------------------------------------------


def test_alto2_a_fact_back_after_its_cancellation_was_accepted_is_registered_again(admin):
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00", actor=admin)
    key = f"batch:{batch.id}:T0B"
    original = mark_sent(line(key), number="2026/000100")
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin)
    cancellation = line(key)
    assert (cancellation.revision, cancellation.action) == (1, "cancel")
    mark_sent(cancellation, number="2026/000100")
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin)
    again = line(key)
    assert (again.revision, again.action, again.status, again.corrects_id) == (2, "insert", "draft", cancellation.id)
    assert again.oil_kg == original.oil_kg and again.due_date == again.operation_date + timedelta(days=6)
    # the same once more through a revision cancelled by the system in between
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin)
    assert line(key).status == "cancelled"
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin)
    latest = line(key)
    assert (latest.revision, latest.action, latest.status) == (3, "insert", "draft")


# --- MEDIO 3: the detail says which revision a line sent takes -----------------------------------------


def test_medio3_the_detail_offers_the_update_while_the_fact_is_there_the_cancel_once_it_is_gone(client, admin):
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00", actor=admin)
    sent = mark_sent(batch_line(batch, "T0B"), number="2026/000500")
    admin_client = login(client, "admin")
    body = admin_client.get(f"{OPS}{sent.id}/").json()
    assert (body["source_present"], body["rettifica_actions"]) == (True, ["update"])
    refused = post(admin_client, f"{OPS}{sent.id}/rettifica/", {"reason": "Registrazione da annullare", "action": "cancel"})
    assert (refused.status_code, refused.json()["code"]) == (409, "source_present")
    # the fact is gone behind the hooks' back (the T0B is not the destination any more)
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode="t0a", storage_tank=None)
    body = admin_client.get(f"{OPS}{sent.id}/").json()
    assert (body["source_present"], body["rettifica_actions"]) == (False, ["cancel"])
    created = post(admin_client, f"{OPS}{sent.id}/rettifica/", {"reason": "Registrazione da annullare", "action": "cancel"})
    assert (created.status_code, created.json()["action"], created.json()["oil_kg"]) == (201, "cancel", "48.00")


# --- MEDIO 4: the DDT voided after the confirmation or the sending --------------------------------------


def _t6_with_ddt(admin):
    storage = tank()
    customer = producer()
    deposit(storage, customer=customer, kg="100.00", actor=admin)
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=admin)
    note_line = DeliveryNoteLineFactory(bulk=True, note__customer=customer, tank_movement=withdrawal, kg=D("10.00"))
    sian_hooks.on_delivery_note(note_line.note, actor=admin)
    return line(f"movement:{withdrawal.id}"), note_line.note


def _void(note, admin):
    note.status = "voided"
    note.save()
    sian_hooks.on_delivery_note_voided(note, actor=admin)


def test_medio4_a_voided_ddt_leaves_a_confirmed_or_sent_t6(admin):
    confirmed, note = _t6_with_ddt(admin)
    assert confirmed.document_number == f"{note.number}/{note.year}"
    SianOperation.objects.filter(pk=confirmed.pk).update(status="confirmed", confirmed_by=admin)
    _void(note, admin)
    confirmed.refresh_from_db()
    assert (confirmed.status, confirmed.needs_review, confirmed.document_type, confirmed.document_number) == ("draft", True, "", "")
    assert AuditEvent.objects.filter(event_type="sian.confirmation_invalidated", target_id=str(confirmed.id)).exists()
    sent, other_note = _t6_with_ddt(admin)
    mark_sent(sent, number="2026/000200")
    _void(other_note, admin)
    revision = line(sent.source_key)
    sent.refresh_from_db()
    assert (revision.revision, revision.action, revision.document_number) == (1, "update", "")
    assert sent.document_number == f"{other_note.number}/{other_note.year}"  # the line sent never changes


# --- MEDIO 5: a revision leaves only after the line it corrects has its number -----------------------


def test_medio5_an_update_is_exported_only_once_its_original_is_registered(client, admin):
    AdminPolicy.objects.filter(pk=1).update(sian_rettifica_four_eyes=False)
    admin_client = login(client, "admin")
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin)
    original = batch_line(batch)
    mark_sent(original, status="exported")  # in a file, no outcome (no SIAN number) yet
    MillingBatch.objects.filter(pk=batch.pk).update(oil_kg=D("45.00"))
    sian_hooks.on_oil_recorded(MillingBatch.objects.get(pk=batch.pk), actor=admin)
    revision = line(original.source_key)
    assert (revision.revision, revision.action, str(revision.oil_kg)) == (1, "update", "45.00")
    confirm_all([revision], admin, acknowledge=("code_unverified",))
    response = post(admin_client, "/api/v1/sian/submissions/", {"ids": [revision.id]})
    assert (response.status_code, response.json()["code"]) == (409, "export_check_failed")
    (failure,) = response.json()["failures"]
    assert [item["code"] for item in failure["checks"]] == ["original_registered"]
    assert failure["checks"][0]["original_status"] == "exported"
    SianOperation.objects.filter(pk=original.pk).update(status="accepted", sian_operation_number="2026/000300")
    (row,) = _zip_rows(_export(admin_client, [revision]))
    assert (row["azione"], row["numero_operazione_sian_originale"], row["kg_olio_carico"]) == ("M", "2026/000300", "45.00")


# --- BASSO 8: the reason of a revision restored; the manual entry under a concurrent hook ---------------


def test_basso8_a_revision_after_a_rejection_keeps_its_reason_through_a_system_cancellation(admin):
    storage = tank()
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin)
    key = f"batch:{batch.id}:T0A"
    mark_sent(batch_line(batch), status="rejected", number="")
    (revision,) = register.sync_keys([key], actor=admin, reason="Respinta dal SIAN: recipiente sconosciuto")
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin)
    revision.refresh_from_db()
    assert revision.status == "cancelled"
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin)
    revision.refresh_from_db()
    assert (revision.status, revision.correction_reason) == ("draft", "Respinta dal SIAN: recipiente sconosciuto")


@pytest.mark.django_db(transaction=True)
def test_basso8_a_manual_entry_racing_a_hook_on_a_new_key_is_a_409_not_a_500(monkeypatch):
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    _ticket, batch = milled(customer=producer(), kg="40.00")  # no hook: the key has no line yet
    key = f"batch:{batch.id}:T0A"
    spec = register.sources.spec_for(key)
    inserted, done, errors = threading.Event(), threading.Event(), []

    def hook():
        try:
            with transaction.atomic():
                register._new_line(spec, actor=None).save()
                inserted.set()
                done.wait(timeout=1.0)  # the manual entry is waiting on the unique index meanwhile
        except Exception as exc:  # pragma: no cover - reported by the assert below
            errors.append(exc)
            inserted.set()
        finally:
            close_old_connections()

    thread = threading.Thread(target=hook)
    thread.start()
    inserted.wait(timeout=5)
    timer = threading.Timer(0.3, done.set)
    timer.start()
    with pytest.raises(SianError) as refused:
        review.record_manual({"source_key": key, "sian_operation_number": "2026/9", "operation_date": TODAY.isoformat(),
                              "reason": "Inserita sul portale durante il guasto"}, actor=admin)
    thread.join(timeout=5)
    assert not errors
    assert (refused.value.status, refused.value.code) == (409, "concurrent_change")
    assert SianOperation.objects.filter(source_key=key).count() == 1
    connection.close()


# --- security: formula injection in the file, the outcome file -------------------------------------------


def test_the_free_texts_of_the_file_cannot_run_as_formulas(client, admin):
    admin_client = login(client, "admin")
    customer = producer(full_name='=HYPERLINK("http://example.test","clic")')
    _ticket, batch = complete(customer=customer, weighing_fields={"customer_document_number": "=1+1",
                                                                  "customer_document_date": TODAY}, actor=admin)
    t0a = batch_line(batch)
    confirm_all([t0a], admin)
    submission = _export(admin_client, [t0a])
    (row,) = _zip_rows(submission)
    assert row["denominazione_soggetto"].startswith("'=HYPERLINK") and row["numero_documento"] == "'=1+1"
    (subject,) = _zip_rows(submission, "soggetti.csv")
    assert subject["denominazione"].startswith("'=")
    readme = zipfile.ZipFile(io.BytesIO(bytes(submission.content))).read("LEGGIMI.txt").decode("utf-8")
    assert "UTF-8 con BOM" in readme and "apostrofo" in readme


@pytest.fixture
def uploaded(client, admin):
    admin_client = login(client, "admin")
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin)
    t0a = batch_line(batch)
    confirm_all([t0a], admin)
    submission = _export(admin_client, [t0a])
    submissions.mark_uploaded(submission.id, actor=admin)
    return admin_client, submission, t0a


def _upload(admin_client, submission, data):
    return admin_client.post(f"/api/v1/sian/submissions/{submission.id}/outcome/",
                             {"file": SimpleUploadedFile("esiti.csv", data, content_type="text/csv")})


def test_the_outcome_file_errors_are_400s(uploaded):
    admin_client, submission, t0a = uploaded
    header = b"id_riga;revisione;esito;numero_operazione_sian;messaggio\n"
    huge = header + f"{t0a.id};0;ACQUISITA;1;{'x' * 140000}\n".encode()
    for data in (huge, header + f"{t0a.id};0;ACQUISITA;1;ok\x00\n".encode(), "id_riga;è\n".encode("latin-1"),
                 b"x" * (2 * 1024 * 1024 + 1)):
        response = _upload(admin_client, submission, data)
        assert (response.status_code, response.json()["code"]) == (400, "invalid_outcome_file"), data[:60]
    response = post(admin_client, f"/api/v1/sian/submissions/{submission.id}/outcome/",
                    {"lines": [{"operation_id": t0a.id, "outcome": "rejected", "message": "Errore\x00"}]})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_outcome")
    t0a.refresh_from_db()
    assert t0a.status == "exported"
    assert admin_client.get("/api/v1/sian/submissions/").json()["results"][0]["id"] == submission.id


# --- the frontend's backend needs -----------------------------------------------------------------------------


def test_the_list_filters_the_deadlines_as_the_dashboard_counts(client):
    from oilmill.tests.factories import SianOperationFactory, SianSubmissionFactory

    for due_in, status in ((0, "draft"), (2, "confirmed"), (-1, "awaiting_second"), (3, "draft"), (-5, "accepted"),
                           (-2, "exported"), (-5, "cancelled")):
        extra = {"submission": SianSubmissionFactory()} if status in ("accepted", "exported") else {}
        SianOperationFactory(due_date=TODAY + timedelta(days=due_in), status=status, **extra)
    office = login(client, "office")
    counts = office.get("/api/v1/sian/deadlines/").json()
    for state, count in (("overdue", "overdue"), ("soon", "due_soon")):
        body = office.get(OPS, {"due_state": state}).json()
        assert body["count"] == counts[count], state
    assert (counts["overdue"], counts["due_soon"]) == (2, 2)
    response = office.get(OPS, {"due_state": "late"})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_filters")


def test_the_subject_code_is_read_by_the_office_only(client):
    customer = producer()
    customer.sian_subject_code = "SOG123"
    customer.save(update_fields=["sian_subject_code"])
    office = login(client, "office")
    body = office.get(f"/api/v1/customers/{customer.id}/").json()
    assert body["sian_subject_code"] == "SOG123"
    response = office.patch(f"/api/v1/customers/{customer.id}/", {"sian_subject_code": "ALTRO"}, content_type="application/json",
                            HTTP_IF_MATCH=f'"{body["version"]}"')
    customer.refresh_from_db()
    assert customer.sian_subject_code == "SOG123" and response.status_code in (200, 400, 412)
    tablet = login(client, "tablet")
    assert "sian_subject_code" not in tablet.get(f"/api/v1/customers/{customer.id}/").json()
    ticket, _batch = complete(customer=customer)
    rows = tablet.get("/api/v1/queue-tickets/", {"page_size": 200}).json()["results"]
    (row,) = [item for item in rows if item["id"] == ticket.id]
    assert row["customer"]["customer_number"] == customer.customer_number and "sian_subject_code" not in row["customer"]
    office = login(client, "office")  # one test client: the session is the last login's
    office_rows = office.get("/api/v1/queue-tickets/", {"page_size": 200}).json()["results"]
    (office_row,) = [item for item in office_rows if item["id"] == ticket.id]
    assert office_row["customer"]["sian_subject_code"] == "SOG123"


def test_the_reconciliation_csv_has_the_kg_of_the_sian(client, admin):
    _ticket, batch = complete(weighing_fields=DOCUMENT, actor=admin)
    mark_sent(batch_line(batch), number="2026/000400")
    response = login(client, "office").get("/api/v1/reconciliation/partite/export.csv")
    assert response.status_code == 200
    rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig")), delimiter=";"))
    column = rows[0].index("SIAN kg")
    assert rows[1][column] == "48,00"


def test_a_partita_with_a_line_sent_is_not_removed_with_a_500(admin):
    AdminPolicy.objects.filter(pk=1).update(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    ticket, batch = complete(kg="48.00", actor=admin)
    mark_sent(batch_line(batch))
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=admin)
    queue_service.record_oil(batch.id, actor=admin, oil_kg=D("0"))
    queue_service.transition(ticket.id, Q.STATUS_QUEUED, actor=admin)
    with pytest.raises(queue_service.QueueError) as refused:
        queue_service.remove(ticket.id, actor=admin)
    assert (refused.value.status, refused.value.code) == (409, "sian_line_sent")
    assert refused.value.detail == "La partita ha righe già inviate al registro SIAN: non si può togliere dalla coda."
    assert Q.objects.filter(pk=ticket.id).exists()


def test_kg_are_two_decimal_strings_in_the_classification_body(admin):
    storage, customer, _t0b = _pending_tank(admin, kg="12.34")
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "lampante",
                                   "reason": REASON, **NO_ANALYSIS}, actor=admin)
    body = classifications.body(item)
    assert body["kg"] == "12.34" and isinstance(item.kg, Decimal)
    assert line(f"classification:{item.id}").origin_code_end == ""  # the lampante has no origin
