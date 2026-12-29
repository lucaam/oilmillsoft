"""ADM-4, the drafts from the facts (docs/specs/amministrazione-sian-pacchetti.md §9.6 ADM4-P01,
P02, P03, P09, P10; amministrazione-parere-ondata-f.md §2: P15, P16, P17, P19, P20, P21, P22 and
the table "Dagli eventi ai codici"). Time fixed on 25/11/2026 10:00 Europe/Rome; kg as strings."""

import re
from datetime import timedelta

import pytest

from oilmill.models import AdminPolicy, AuditEvent, MillingBatch, OilCorrection, SianOperation, TankMovement
from oilmill.services import compliance, molenda, sian_hooks, stock
from oilmill.services import queue as queue_service
from oilmill.services.sian import register
from oilmill.tests.factories import (
    BottlingRunFactory,
    BottlingRunLineFactory,
    DeliveryNoteLineFactory,
    MillingBatchFactory,
    SianOperationFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.sian_helpers import (
    NOW,
    TODAY,
    D,
    Q,
    batch_line,
    complete,
    deposit,
    line,
    mark_sent,
    producer,
    setup_time,
    tank,
)
from oilmill.tests.stock_helpers import price_list

pytestmark = pytest.mark.django_db
TM = TankMovement
DOP = {"certification": "dop", "certification_name": "Terra di Bari"}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


@pytest.fixture
def admin():
    return UserFactory(role="admin")


# --- ADM4-P01: drafts from the facts --------------------------------------------------------------


def test_p01_a_t0a_completion_creates_the_draft_of_the_customer(admin):
    customer = producer()
    ticket, batch = complete(customer=customer, actor=admin,
                             weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY})
    operation = batch_line(batch)
    assert (operation.code.code, operation.status, operation.action, operation.revision) == ("T0A", "draft", "insert", 0)
    assert (operation.customer_id, operation.is_third_party, operation.tank_id, operation.ticket_id) == (customer.id, True, None,
                                                                                                       ticket.id)
    assert (str(operation.olives_kg), str(operation.oil_kg), operation.oil_liters) == ("333.50", "48.00", None)
    assert (operation.operation_date, operation.due_date) == (TODAY, TODAY + timedelta(days=6))
    assert (operation.category, operation.origin_code, operation.is_organic) == ("pending", "1", False)
    assert (operation.document_type, operation.document_number, operation.document_date) == ("customer_ddt", "DDT 7", TODAY)
    assert operation.created_by == admin and operation.registration_seq is None
    event = AuditEvent.objects.get(event_type="sian.draft_created")
    assert event.actor == admin and event.payload["customer_number"] == customer.customer_number
    assert customer.full_name not in str(event.payload) and customer.tax_code not in str(event.payload)
    assert event.payload["oil_kg"] == "48.00"


def test_p01_a_t0b_completion_has_the_tank_and_the_hooks_never_duplicate(admin):
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00", actor=admin)
    operation = batch_line(batch, "T0B")
    assert (operation.code.code, operation.tank_id, str(operation.oil_kg)) == ("T0B", storage.id, "48.00")
    assert not SianOperation.objects.filter(source_key=f"batch:{batch.id}:T0A").exists()
    # the milling_load of the T0B registers nothing of its own
    load = TM.objects.get(kind=TM.KIND_MILLING_LOAD)
    assert not SianOperation.objects.filter(source_key=f"movement:{load.id}").exists()
    for _round in range(2):
        sian_hooks.on_milling_completed(batch, actor=admin)
        sian_hooks.on_tank_movement(load, actor=admin)
    assert SianOperation.objects.count() == 1


def test_p21_no_draft_without_oil_until_the_oil_is_recorded(admin):
    _ticket, batch = complete(kg=None, actor=admin)
    assert not SianOperation.objects.exists()  # decision 2: no draft for a batch without oil
    queue_service.record_oil(batch.id, actor=admin, oil_kg=D("48.00"))
    assert str(batch_line(batch).oil_kg) == "48.00"


def test_p21_the_oil_recorded_again_updates_the_draft():
    AdminPolicy.objects.filter(pk=1).update(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    _ticket, batch = complete(kg="48.00")
    queue_service.record_oil(batch.id, actor=None, oil_kg=D("47.50"))
    operation = batch_line(batch)
    assert (str(operation.oil_kg), operation.status) == ("47.50", "draft")
    assert AuditEvent.objects.filter(event_type="sian.draft_updated", payload__fields__contains=["oil_kg"]).exists()


def test_the_registry_start_date_keeps_the_older_facts_out():
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY + timedelta(days=1))
    complete()
    assert not SianOperation.objects.exists()
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY)
    complete()
    assert SianOperation.objects.count() == 1


# --- ADM4-P02/P03: the oil corrected before and after the sending --------------------------------


def _correct(batch, liters, actor):
    correction, applied, _warnings = compliance.request_correction(
        batch.id, {"oil_liters": liters, "reason": "Misura rifatta con il contalitri tarato"}, actor=actor)
    if not applied:
        compliance.approve_correction(correction.id, actor=UserFactory(role="admin"))
    return OilCorrection.objects.get(pk=correction.id)


def test_p02_the_correction_before_the_sending_updates_the_draft_and_drops_a_confirmation(admin):
    _ticket, batch = complete(kg=None, liters="41.25", actor=admin)
    operation = batch_line(batch)
    assert str(operation.oil_kg) == "37.79"
    _correct(batch, "39.80", admin)
    operation.refresh_from_db()
    assert (str(operation.oil_kg), operation.status, operation.revision) == ("36.46", "draft", 0)
    # a confirmed line goes back to draft with needs_review
    SianOperation.objects.filter(pk=operation.pk).update(status="confirmed", confirmed_by=admin)
    _correct(batch, "41.25", admin)
    operation.refresh_from_db()
    assert (str(operation.oil_kg), operation.status, operation.needs_review, operation.confirmed_by) == (
        "37.79", "draft", True, None)
    assert AuditEvent.objects.filter(event_type="sian.confirmation_invalidated", target_id=str(operation.id)).exists()


def test_p03_the_correction_after_the_acceptance_creates_a_revision(admin, client):
    _ticket, batch = complete(kg=None, liters="41.25", actor=admin)
    original = mark_sent(batch_line(batch), number="2026/000777")
    correction = _correct(batch, "39.80", admin)
    revision = batch_line(batch)
    original.refresh_from_db()
    assert (revision.revision, revision.corrects_id, revision.action, revision.status) == (1, original.id, "update", "draft")
    assert str(revision.oil_kg) == "36.46" and str(original.oil_kg) == "37.79"
    assert correction.reason in revision.correction_reason
    assert revision.due_date == TODAY + timedelta(days=6)  # decision 6: from the creation
    assert AuditEvent.objects.filter(event_type="sian.rettifica_created", target_id=str(revision.id)).exists()
    # the correction back to the registered value: the revision is no longer needed
    _correct(batch, "41.25", admin)
    revision.refresh_from_db()
    assert revision.status == "cancelled"


# --- ADM4-P09: the destination changed -------------------------------------------------------------


def test_p09_a_change_of_destination_cancels_the_t0b_draft_and_creates_the_t0a(admin):
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00", actor=admin)
    t0b_line = batch_line(batch, "T0B")
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin)
    t0b_line.refresh_from_db()
    assert t0b_line.status == "cancelled" and t0b_line.content_snapshot is None
    t0a_line = batch_line(batch, "T0A")
    assert (t0a_line.code.code, t0a_line.status, t0a_line.tank_id) == ("T0A", "draft", None)
    # back to T0B: the cancelled draft comes back (never sent), the T0A goes
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin)
    t0b_line.refresh_from_db()
    t0a_line.refresh_from_db()
    assert (t0b_line.status, t0a_line.status) == ("draft", "cancelled")


def test_p09_after_the_sending_the_change_of_destination_is_a_cancellation(admin):
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00", actor=admin)
    sent = mark_sent(batch_line(batch, "T0B"))
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin)
    cancellation = batch_line(batch, "T0B")
    assert (cancellation.revision, cancellation.action, cancellation.corrects_id, str(cancellation.oil_kg)) == (
        1, "cancel", sent.id, "48.00")
    assert cancellation.tank_id == storage.id and "Destinazione" in cancellation.correction_reason
    assert batch_line(batch, "T0A").status == "draft"


# --- P15, P16, P17: molenda, withdrawals and the undo of a delivery ---------------------------------


@pytest.fixture
def listed():
    return price_list()


def test_p15_a_t0a_with_the_molenda_in_the_mills_tank(admin, listed):
    mill_tank = tank(code="M1")
    ticket, batch = complete(kg="48.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)  # the list's 10 %: 4.80 kg
    t0a = batch_line(batch)
    load = TM.objects.get(kind=TM.KIND_MOLENDA_LOAD)
    c4 = line(f"movement:{load.id}")
    assert (t0a.code.code, str(t0a.oil_kg), t0a.tank_id) == ("T0A", "48.00", None)  # all the oil, molenda included
    assert (c4.code.code, str(c4.oil_kg), c4.tank_id, c4.customer_id, c4.is_third_party) == ("C4", "4.80", mill_tank.id, None, False)
    assert (c4.document_type, c4.ticket_id, c4.category) == ("see_notes", ticket.id, "pending")
    assert SianOperation.objects.count() == 2


def test_p16_a_t0b_delivery_with_molenda_and_withdrawal(admin, listed):
    storage, mill_tank = tank(), tank()
    customer = producer()
    ticket, batch = deposit(storage, customer=customer, kg="37.79", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id, withdraw_kg=D("10.00"))
    unload = TM.objects.get(kind=TM.KIND_MOLENDA_UNLOAD)
    withdrawal = TM.objects.get(kind=TM.KIND_RETURN_BULK)
    load = TM.objects.get(kind=TM.KIND_MOLENDA_LOAD)
    molenda_t6, bulk_t6, c4 = line(f"movement:{unload.id}"), line(f"movement:{withdrawal.id}"), line(f"movement:{load.id}")
    assert (molenda_t6.code.code, str(molenda_t6.oil_kg), molenda_t6.customer_id, molenda_t6.document_type) == (
        "T6", "3.78", customer.id, "see_notes")
    assert "acquisto diretto del frantoio" in molenda_t6.notes and molenda_t6.category == "pending"
    assert (bulk_t6.code.code, str(bulk_t6.oil_kg), bulk_t6.tank_id) == ("T6", "10.00", storage.id)
    assert (c4.code.code, str(c4.oil_kg), c4.tank_id, c4.customer_id) == ("C4", "3.78", mill_tank.id, None)
    # exactly the T0B, two T6 and the C4: nothing for the milling_load or a correction
    assert sorted(SianOperation.objects.values_list("code__code", flat=True)) == ["C4", "T0B", "T6", "T6"]
    assert batch_line(batch, "T0B").tank_id == storage.id


def test_p17_the_undo_after_the_export_cancels_with_the_original_kg(admin, listed):
    storage, mill_tank = tank(), tank()
    ticket, _batch = deposit(storage, kg="37.79", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id, withdraw_kg=D("10.00"))
    sent = {movement.kind: mark_sent(line(f"movement:{movement.id}"), status="exported")
            for movement in TM.objects.filter(kind__in=[TM.KIND_MOLENDA_UNLOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_RETURN_BULK])}
    molenda.undo(ticket.id, actor=admin)
    for kind, original in sent.items():
        cancellation = line(original.source_key)
        assert (cancellation.revision, cancellation.action, cancellation.corrects_id, cancellation.status) == (
            1, "cancel", original.id, "draft"), kind
        assert cancellation.oil_kg == original.oil_kg and cancellation.oil_kg > 0  # never 0 kg
        assert "Movimento stornato" in cancellation.correction_reason


def test_a_delivery_undone_before_the_export_cancels_the_drafts(admin, listed):
    storage, mill_tank = tank(), tank()
    ticket, _batch = deposit(storage, kg="37.79", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    molenda.undo(ticket.id, actor=admin)
    assert set(SianOperation.objects.exclude(code__code="T0B").values_list("status", flat=True)) == {"cancelled"}


def test_a_molenda_without_tank_is_a_c4_that_the_tank_check_blocks(admin, listed):
    AdminPolicy.objects.filter(pk=1).update(molenda_tank_required=False)
    ticket, _batch = complete(kg="48.00", actor=admin)
    settlement, _movements, _warnings = molenda.record(ticket.id, actor=admin, payment_mode="oil",
                                                       acknowledge=["molenda_without_tank"])
    c4 = line(f"settlement:{settlement.id}:c4")
    assert (c4.code.code, c4.tank_id, str(c4.oil_kg)) == ("C4", None, str(settlement.molenda_kg))
    from oilmill.services.sian import review

    (result,) = review.check([c4.id], actor=admin)
    assert {"code": "tank_code", "severity": "block", "passed": False} == {
        key: value for key, value in next(item for item in result["checks"] if item["code"] == "tank_code").items()
        if key in ("code", "severity", "passed")}
    molenda.undo(ticket.id, actor=admin)
    c4.refresh_from_db()
    assert c4.status == "cancelled"


# --- P19, P20: losses and transfers ------------------------------------------------------------------


def test_p19_a_loss_of_the_mills_oil_is_sp_of_a_customers_tp1(admin, listed):
    storage, mill_tank = tank(), tank()
    customer = producer()
    ticket, _batch = deposit(storage, customer=customer, kg="100.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id, withdraw_kg=D("10.00"))
    own, _w = stock.record_loss(tank=mill_tank, owner=None, kg=D("1.00"), reason="Perdita dal rubinetto della botte", actor=admin)
    theirs, _w = stock.record_loss(tank=storage, owner=customer, kg=D("2.00"), reason="Perdita durante il travaso", actor=admin)
    sp, tp1 = line(f"movement:{own.id}"), line(f"movement:{theirs.id}")
    assert (sp.code.code, sp.customer_id, sp.is_third_party, str(sp.oil_kg)) == ("SP", None, False, "1.00")
    assert (tp1.code.code, tp1.customer_id, tp1.is_third_party, str(tp1.oil_kg)) == ("TP1", customer.id, True, "2.00")
    assert tp1.notes == "Perdita durante il travaso" and tp1.category == "pending"


def test_p20_a_transfer_into_a_tank_with_dop_oil_is_t11_on_the_dop_oil_then_t12(admin):
    """B1 (guida v6 §11.2 pp. 104-105: T16 and M2 are not usable for DOP/IGP): the DOP oil of the
    destination leaves the circuit first (T11 of its owner), then the transfer is a T12."""
    source, dop_tank, empty = tank(), tank(), tank()
    customer, dop_owner = producer(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(dop_tank, customer=dop_owner, kg="50.00", actor=admin, weighing_fields=DOP)
    movements, _w = stock.transfer(from_tank=source, to_tank=empty, owner=customer, kg=D("10.00"),
                                   reason="Travaso in una botte vuota", actor=admin)
    t12 = line(f"movement:{movements[0].id}")
    assert (t12.code.code, t12.tank_id, t12.tank_to_id, str(t12.oil_kg)) == ("T12", source.id, empty.id, "10.00")
    assert (t12.category, t12.category_end) == ("pending", "pending")
    assert not SianOperation.objects.filter(source_key=f"movement:{movements[1].id}").exists()  # keyed on the out
    assert not SianOperation.objects.filter(source_key__startswith="declass:").exists()  # nothing DOP was mixed
    movements, _w = stock.transfer(from_tank=source, to_tank=dop_tank, owner=customer, kg=D("10.00"),
                                   reason="Travaso nella botte del DOP", actor=admin, acknowledge=["tank_mixed_origin"])
    out = movements[0]
    t12 = line(f"movement:{out.id}")
    t11 = line(f"declass:{out.id}:dst:{dop_owner.id}")
    assert (t12.code.code, t12.origin_code, t12.origin_code_end, t12.certification) == ("T12", "1", "1", "")
    assert (t11.code.code, t11.customer_id, t11.tank_id, str(t11.oil_kg)) == ("T11", dop_owner.id, dop_tank.id, "50.00")
    assert (t11.certification, t11.origin_code, t11.origin_specific) == ("dop", "13", "Terra di Bari")
    assert (t11.origin_code_end, t11.origin_specific_end, t11.category, t11.category_end) == ("1", "", "pending", "pending")
    assert t11.id < t12.id  # the change of origin comes first in the register
    assert t11.notes == f"Cambio di origine: olio DOP Terra di Bari fuori dal circuito DOP/IGP per il travaso dalla botte {source.code}."
    assert not SianOperation.objects.filter(code__code__in=["T16", "M2"]).exists()


def test_p20_the_dop_oil_moved_into_other_oil_is_declassified_in_its_own_tank(admin):
    dop_source, plain = tank(), tank()
    dop_owner = producer()
    deposit(dop_source, customer=dop_owner, kg="80.00", actor=admin, weighing_fields=DOP)
    deposit(plain, kg="30.00", actor=admin)
    movements, _w = stock.transfer(from_tank=dop_source, to_tank=plain, owner=dop_owner, kg=D("20.00"),
                                   reason="Travaso del DOP in altra botte", actor=admin, acknowledge=["tank_mixed_origin"])
    out = movements[0]
    t11 = line(f"declass:{out.id}:src")
    t12 = line(f"movement:{out.id}")
    assert (t11.code.code, t11.tank_id, t11.customer_id, str(t11.oil_kg)) == ("T11", dop_source.id, dop_owner.id, "20.00")
    assert (t11.origin_code, t11.origin_code_end) == ("13", "1")
    assert (t12.code.code, t12.certification, t12.origin_code, t12.origin_code_end) == ("T12", "", "1", "1")


def test_p20_the_mills_transfer_into_a_tank_with_dop_oil_is_the_owners_t11_then_m1(admin, listed):
    """The mill's oil into a tank with a customer's DOP oil: T11 of the customer's oil, then M1;
    the mill's own DOP oil gives an N (guida v6 p. 104: "N-Cambio designazione origine")."""
    mill_a, dop_tank = tank(), tank()
    ticket, _batch = complete(kg="48.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_a.id)
    dop_owner = producer()
    deposit(dop_tank, customer=dop_owner, kg="50.00", actor=admin, weighing_fields=DOP)
    movements, _w = stock.transfer(from_tank=mill_a, to_tank=dop_tank, owner=None, kg=D("2.00"), reason="Travaso olio del frantoio",
                                   actor=admin, acknowledge=["tank_mixed_origin"])
    m1 = line(f"movement:{movements[0].id}")
    assert (m1.code.code, m1.customer_id, m1.is_third_party) == ("M1", None, False)
    assert line(f"declass:{movements[0].id}:dst:{dop_owner.id}").code.code == "T11"
    # the mill's DOP oil (its molenda of a DOP partita) moved into the plain tank: N, then M1
    dop_mill = tank()
    dop_ticket, _batch = complete(kg="48.00", actor=admin, weighing_fields=DOP)
    molenda.record(dop_ticket.id, actor=admin, payment_mode="oil", tank_id=dop_mill.id)
    movements, _w = stock.transfer(from_tank=dop_mill, to_tank=mill_a, owner=None, kg=D("1.00"), reason="Travaso olio del frantoio",
                                   actor=admin, acknowledge=["tank_mixed_origin"])
    n = line(f"declass:{movements[0].id}:src")
    assert (n.code.code, n.customer_id, n.tank_id, n.origin_code, n.origin_code_end) == ("N", None, dop_mill.id, "13", "1")
    assert line(f"movement:{movements[0].id}").code.code == "M1"
    assert not SianOperation.objects.filter(code__code__in=["T16", "M2"]).exists()


def test_a_transfer_reversed_cancels_its_draft(admin):
    source, target = tank(), tank()
    customer = producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    movements, _w = stock.transfer(from_tank=source, to_tank=target, owner=customer, kg=D("10.00"), reason="Travaso di prova",
                                   actor=admin)
    stock.reverse(movements[0], reason="Travaso registrato per errore", actor=admin)
    assert line(f"movement:{movements[0].id}").status == "cancelled"


# --- the mix of provenance (B5) ----------------------------------------------------------------------


def test_a_confirmed_mix_is_a_draft_whose_code_is_chosen_by_hand(admin, client):
    storage = tank()
    customer = producer()
    deposit(storage, customer=customer, kg="100.00", actor=admin, weighing_fields=DOP)
    _ticket, batch = complete(customer=customer, kg="20.00", actor=admin)
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin, acknowledge=["tank_mixed_origin"])
    load = TM.objects.filter(kind=TM.KIND_MILLING_LOAD, ticket_id=batch.ticket_id).latest("id")
    mix = line(f"mix:{load.id}")
    assert (mix.code, mix.needs_code, mix.customer_id, mix.tank_id, str(mix.oil_kg)) == (None, True, customer.id, storage.id, "120.00")
    # the DOP is lost in the mix: the change goes from the DOP oil "atto a divenire" to the macro-area (M9: both ends)
    assert (mix.certification, mix.origin_code, mix.origin_specific) == ("dop", "13", "Terra di Bari")
    assert (mix.origin_code_end, mix.origin_specific_end, mix.is_organic_end) == ("1", "", False)
    assert "T16" not in mix.notes and "T11" in mix.notes  # B1: T16 is never a code for the DOP/IGP oil
    assert mix.notes == (f"Miscela nella botte {storage.code}, ora olio non biologico: codice da scegliere (terzi T11; frantoio N "
                         "per l'origine, O1 per la qualifica).")
    from oilmill.services.sian import review

    (result,) = review.check([mix.id], actor=admin)
    code_valid = next(item for item in result["checks"] if item["code"] == "code_valid")
    assert (code_valid["passed"], code_valid["suggested_code"]) == (False, "T11")
    review.patch(mix.id, {"code": "T11", "reason": "Cambio di origine per la miscela"}, actor=admin)
    mix.refresh_from_db()
    assert (mix.code.code, mix.needs_code) == ("T11", False)
    sian_hooks.on_tank_movement(load, actor=admin)  # a later sync keeps the code chosen
    mix.refresh_from_db()
    assert mix.code.code == "T11"


# --- TL and T9 (ADM-3 through the hooks) ---------------------------------------------------------------


def test_p01_a_tl_and_the_t9_of_its_ddt(admin):
    run_line = BottlingRunLineFactory(run__category="extravergine", run__is_organic=False)
    run = run_line.run
    sian_hooks.on_bottling_run(run, actor=admin)
    tl = line(f"run:{run.id}")
    assert (tl.code.code, str(tl.oil_kg), str(tl.oil_liters), tl.bottling_run_id, tl.tank_id) == ("TL", "137.40", "150.00", run.id,
                                                                                               run.tank_id)
    assert (tl.category, tl.customer_id, tl.operation_date) == ("evo", run.owner_id, run.performed_on)
    note_line = DeliveryNoteLineFactory(run=run, format=run_line.format, note__customer=run.owner, units=10)
    note = note_line.note
    sian_hooks.on_delivery_note(note, actor=admin)
    t9 = line(f"ddt:{note.id}:run:{run.id}")
    assert (t9.code.code, str(t9.oil_liters), t9.oil_kg, t9.delivery_note_id) == ("T9", "50.00", None, note.id)
    assert (t9.document_type, t9.document_number, t9.document_date) == ("ddt", f"{note.number}/{note.year}", note.issued_on)
    # the DDT voided and the lot reversed: both drafts are cancelled
    note.status = "voided"
    note.save()
    sian_hooks.on_delivery_note_voided(note, actor=admin)
    run.reversed_at = NOW
    run.save()
    sian_hooks.on_bottling_run_reversed(run, actor=admin)
    assert {line(f"ddt:{note.id}:run:{run.id}").status, line(f"run:{run.id}").status} == {"cancelled"}


def test_a_tl1_when_the_run_is_not_labelled(admin):
    run = BottlingRunFactory(labelled=False, category="")
    sian_hooks.on_bottling_run(run, actor=admin)
    assert line(f"run:{run.id}").code.code == "TL1"


def test_the_bulk_line_of_a_ddt_gives_the_t6_its_document(admin):
    storage = tank()
    customer = producer()
    deposit(storage, customer=customer, kg="100.00", actor=admin)
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=admin)
    t6 = line(f"movement:{withdrawal.id}")
    assert (t6.code.code, t6.document_type) == ("T6", "")
    note_line = DeliveryNoteLineFactory(bulk=True, note__customer=customer, tank_movement=withdrawal, kg=D("10.00"))
    sian_hooks.on_delivery_note(note_line.note, actor=admin)
    t6.refresh_from_db()
    assert (t6.document_type, t6.document_number) == ("ddt", f"{note_line.note.number}/{note_line.note.year}")
    note_line.note.status = "voided"
    note_line.note.save()
    sian_hooks.on_delivery_note_voided(note_line.note, actor=admin)
    t6.refresh_from_db()
    assert (t6.document_type, t6.document_number, t6.status) == ("", "", "draft")


# --- P22: the milling back to the queue never hits the PROTECT of the partita ---------------------------


def test_p22_a_reopened_milling_drops_its_drafts_and_goes_back_to_the_queue(admin, client):
    AdminPolicy.objects.filter(pk=1).update(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    ticket, batch = complete(kg="48.00", actor=admin)
    assert batch_line(batch) is not None
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=admin)
    assert not SianOperation.objects.filter(ticket=ticket).exists()
    assert AuditEvent.objects.filter(event_type="sian.draft_deleted").exists()
    queue_service.record_oil(batch.id, actor=admin, oil_kg=D("0"))
    queue_service.transition(ticket.id, Q.STATUS_QUEUED, actor=admin)
    queue_service.remove(ticket.id, actor=admin)
    assert not Q.objects.filter(pk=ticket.id).exists()


def test_p22_a_batch_without_oil_with_a_line_goes_back_to_the_queue_with_a_200(client):
    from oilmill.tests.sian_helpers import login, post

    batch = MillingBatchFactory()
    operation = SianOperationFactory(milling_batch=batch, ticket=batch.ticket, customer=batch.ticket.customer)
    office = login(client, "office")
    response = post(office, f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "queued"})
    assert response.status_code == 200, response.content
    operation.refresh_from_db()
    assert operation.milling_batch_id is None and operation.ticket_id == batch.ticket_id
    assert not MillingBatch.objects.filter(pk=batch.pk).exists()


def test_the_lines_sent_stay_when_the_milling_is_reopened(admin):
    AdminPolicy.objects.filter(pk=1).update(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)
    ticket, batch = complete(kg="48.00", actor=admin)
    sent = mark_sent(batch_line(batch))
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=admin)
    assert SianOperation.objects.filter(pk=sent.pk, status="accepted").exists()
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=admin)
    assert batch_line(batch).pk == sent.pk  # the same oil: nothing to correct


# --- ADM4-P10: rebuild ------------------------------------------------------------------------------------


def _old_milling(days_ago, kg="40.00"):
    from oilmill.tests.stock_helpers import milled

    ticket, batch = milled(customer=producer(), kg=kg)
    moment = NOW - timedelta(days=days_ago)
    MillingBatch.objects.filter(pk=batch.pk).update(completed_at=moment, started_at=moment - timedelta(hours=1))
    WeighingFactory(customer=ticket.customer, queue_ticket=ticket, occurred_at=moment - timedelta(hours=3))
    return batch


def test_p10_rebuild_creates_only_the_missing_drafts_from_the_start_date(admin):
    batches = [_old_milling(days) for days in (40, 30, 20, 3, 1)]
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY - timedelta(days=24))
    counts = register.rebuild(actor=admin)
    assert (counts["created"], counts["existing"]) == (3, 0)
    assert sorted(SianOperation.objects.values_list("milling_batch_id", flat=True)) == sorted(batch.id for batch in batches[2:])
    assert register.rebuild(actor=admin)["created"] == 0  # idempotent
    discarded = batch_line(batches[2])
    from oilmill.services.sian import review

    review.discard(discarded.id, reason="Registrata a mano altrove", actor=admin)
    assert register.rebuild(actor=admin)["created"] == 0  # a discarded head never comes back
    discarded.refresh_from_db()
    assert discarded.status == "cancelled"
    sian_hooks.on_oil_recorded(batches[2], actor=admin)  # neither does a hook
    discarded.refresh_from_db()
    assert discarded.status == "cancelled"
    assert AuditEvent.objects.filter(event_type="sian.rebuilt").count() == 3


def test_p10_rebuild_of_one_partita(admin):
    batch, other = _old_milling(2), _old_milling(2)
    counts = register.rebuild(actor=admin, ticket_id=batch.ticket_id)
    assert counts["created"] == 1 and counts["ticket_ids"] == [batch.ticket_id]
    assert batch_line(batch) is not None and batch_line(other) is None


def test_two_hooks_of_the_same_fact_at_once_create_one_line(admin):
    """The (source key, revision) unique constraint and the retry of ``sync``: the second writer
    finds the line of the first and updates it."""
    batch = _old_milling(1)
    spec = register.sources.spec_for(f"batch:{batch.id}:T0A")
    SianOperation.objects.create(source_key=spec["source_key"], operation_date=TODAY, campaign=batch.ticket.campaign,
                                 due_date=TODAY, is_third_party=True, code=register.code_row("T0A", TODAY),
                                 customer_id=spec["customer_id"], oil_kg=D("1.00"))
    changed = register.sync(spec["source_key"], actor=admin)
    assert [str(item.oil_kg) for item in changed] == ["40.00"]
    assert SianOperation.objects.filter(source_key=spec["source_key"]).count() == 1


def test_the_notes_of_the_new_lines_are_short_and_cite_no_internal_question_nor_the_guide():
    from oilmill.services.sian import sources

    notes = [*sources.POMACE_DESTINATION_NOTES.values(), sources.CUSTOMER_POMACE_NOTE,
             *(note.format(lot="L26-0001") for note in sources.FG_NOTES.values()),
             sources.BIO_LOST_NOTE.format(tank="B1", source="B2", code="T11")]
    for note in notes:
        assert len(note) <= 120, note
        assert not re.search(r"ICQRF|\bQ-|guida|§|\bp\. \d|domanda", note, re.IGNORECASE), note
