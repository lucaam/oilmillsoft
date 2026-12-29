"""ADM-4, the checks before the confirmation (docs/specs/amministrazione-sian-pacchetti.md §9.6
ADM4-P05; amministrazione-parere-ondata-f.md §2 "Controlli prima della conferma" and P18). Time
fixed on 25/11/2026 10:00 Europe/Rome; kg as strings."""

from datetime import timedelta

import pytest

from oilmill.models import AdminPolicy, SianOperation, TankMovement
from oilmill.services import sian_hooks, stock
from oilmill.services.sian import SianError, checks, register, review
from oilmill.tests.factories import (
    BottlingRunLineFactory,
    DeliveryNoteLineFactory,
    OilCorrectionFactory,
    PaymentFactory,
    UserFactory,
)
from oilmill.tests.sian_helpers import (
    TODAY,
    D,
    batch_line,
    complete,
    confirm_all,
    deposit,
    line,
    mark_sent,
    producer,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
TM = TankMovement


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


@pytest.fixture
def admin():
    return UserFactory(role="admin")


def _results(operation, actor):
    """The checks through the API's service: the derived fields from the source first."""
    (row,) = review.check([operation.id], actor=actor)
    return {result["code"]: result for result in row["checks"]}


def _raw(operation):
    """The checks of the line as stored (a line changed in the database behind the source's back:
    ``review.check`` would recompute it from the source first, decision 1)."""
    stored = SianOperation.objects.select_related(*review.LINE_RELATED).get(pk=operation.pk)
    return {result["code"]: result for result in checks.run([stored], policy=AdminPolicy.get_current())[stored.id]}


def test_the_check_recomputes_a_field_changed_behind_the_sources_back(admin):
    _ticket, batch = complete(actor=admin)
    operation = batch_line(batch)
    SianOperation.objects.filter(pk=operation.pk).update(olives_kg=D("0"))
    assert _raw(operation)["quantity_positive"]["passed"] is False
    assert _results(operation, admin)["quantity_positive"]["passed"] is True
    operation.refresh_from_db()
    assert str(operation.olives_kg) == "333.50"


def _withdrawn(storage, customer, kg, actor):
    movement, _w = stock.withdraw(customer=customer, tank=storage, kg=D(kg), actor=actor)
    return line(f"movement:{movement.id}")


# --- a clean T0A, and the fixed checks ----------------------------------------------------------


def test_a_clean_draft_passes_every_block_and_warns_only_the_unverified_code(admin):
    _ticket, batch = complete(actor=admin, weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY})
    results = _results(batch_line(batch), admin)
    assert not checks.failed(list(results.values()), checks.BLOCK)
    assert [code for code, result in results.items() if not result["passed"]] == ["code_unverified"]
    assert {"code_valid", "campaign_from_date", "unit_consistency", "quantity_positive", "category_consistent", "origin_required",
            "subject_code", "document_required", "deadline", "needs_review", "establishment_code", "pending_correction",
            "fascicolo"} <= set(results)
    assert "stock_non_negative" not in results  # a T0A moves no stock
    stored = batch_line(batch).check_results
    assert {result["code"] for result in stored} == set(results)


def test_fixed_checks_fail_on_inconsistent_lines(admin):
    _ticket, batch = complete(actor=admin)
    operation = batch_line(batch)
    SianOperation.objects.filter(pk=operation.pk).update(oil_liters=D("10.00"), olives_kg=D("0"))
    operation.refresh_from_db()
    results = checks.run([SianOperation.objects.select_related(*review.LINE_RELATED).get(pk=operation.pk)],
                         policy=AdminPolicy.get_current())[operation.id]
    by_code = {result["code"]: result for result in results}
    assert by_code["unit_consistency"]["passed"] is False and by_code["unit_consistency"]["severity"] == "block"
    assert by_code["quantity_positive"]["passed"] is False


def test_a_code_no_longer_valid_on_the_date_blocks(admin):
    _ticket, batch = complete(actor=admin)
    operation = batch_line(batch)
    code = operation.code
    code.valid_to = TODAY - timedelta(days=1)
    code.save()
    assert _results(operation, admin)["code_valid"]["passed"] is False


# --- ADM4-P05 ------------------------------------------------------------------------------------


def test_p05_a_pending_correction_blocks(admin):
    _ticket, batch = complete(kg=None, liters="41.25", actor=admin)
    correction = OilCorrectionFactory(batch=batch)
    result = _results(batch_line(batch), admin)["pending_correction"]
    assert (result["passed"], result["severity"], result.get("correction_id")) == (False, "block", correction.id)


def test_p05_a_tank_without_its_sian_code_blocks(admin):
    storage = tank(sian_code="")
    _ticket, batch = deposit(storage, actor=admin)
    result = _results(batch_line(batch, "T0B"), admin)["tank_code"]
    assert (result["passed"], result["missing"]) == (False, ["tank_sian_code"])


def test_p05_a_passed_deadline_warns(admin):
    _ticket, batch = complete(actor=admin)
    operation = batch_line(batch)
    SianOperation.objects.filter(pk=operation.pk).update(due_date=TODAY - timedelta(days=2))
    result = _results(operation, admin)["deadline"]
    assert (result["passed"], result["severity"], result["days_late"], result["reason_codes"]) == (
        False, "warn", 2, ["sian_malfunction", "other"])


def test_p05_a_payment_without_document_of_the_same_partita_changes_nothing(admin):
    ticket, batch = complete(actor=admin)
    before = _results(batch_line(batch), admin)
    PaymentFactory(customer=ticket.customer, fiscal_document=None)
    assert _results(batch_line(batch), admin) == before


def test_without_a_cuaa_the_subject_blocks(admin):
    customer = producer(cuaa="")
    _ticket, batch = complete(customer=customer, actor=admin)
    result = _results(batch_line(batch), admin)["subject_code"]
    assert (result["passed"], result["has_cuaa"], result["has_subject_code"]) == (False, False, False)


def test_the_policy_changes_the_severity_of_a_configurable_check(admin):
    _ticket, batch = complete(customer=producer(cuaa=""), actor=admin)
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"subject_code": "warn", "code_unverified": "block"})
    results = _results(batch_line(batch), admin)
    assert (results["subject_code"]["severity"], results["code_unverified"]["severity"]) == ("warn", "block")
    # a fixed check ignores the policy
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"code_valid": "warn"})
    assert _results(batch_line(batch), admin)["code_valid"]["severity"] == "block"


def test_establishment_code_warns_and_blocks_with_an_official_adapter(admin):
    from oilmill.services.sian import adapters
    from oilmill.services.sian.adapters.provisional_csv_v0 import ProvisionalCsvV0

    _ticket, batch = complete(actor=admin)
    AdminPolicy.objects.filter(pk=1).update(sian_establishment_code="")
    assert _results(batch_line(batch), admin)["establishment_code"]["severity"] == "warn"

    class Official(ProvisionalCsvV0):
        code, official = "official_test", True

    adapters.register(Official())
    try:
        AdminPolicy.objects.filter(pk=1).update(sian_export_adapter="official_test")
        result = _results(batch_line(batch), admin)["establishment_code"]
        assert (result["passed"], result["severity"]) == (False, "block")
    finally:
        adapters.unregister("official_test")


def test_fascicolo_is_only_a_warning_with_the_explicit_message(admin):
    from oilmill.models import CustomerCampaignProfile

    customer = producer()
    CustomerCampaignProfile.objects.filter(customer=customer).update(fascicolo_status="absent", oil_destination="sale_own")
    _ticket, batch = complete(customer=customer, kg="400.00", olives="2500.00", actor=admin)
    result = _results(batch_line(batch), admin)["fascicolo"]
    assert (result["passed"], result["severity"]) == (False, "warn")
    assert result["message"] == ("Il produttore non ha il fascicolo aziendale per la campagna: la registrazione resta dovuta, "
                                 "verifica il fascicolo prima di inviare.")


def test_fascicolo_warns_when_the_legal_threshold_is_missing(admin):
    from oilmill.models import RegulatoryThreshold

    _ticket, batch = complete(actor=admin)
    RegulatoryThreshold.objects.filter(code="FASCICOLO_SELF_USE_MAX").delete()
    result = _results(batch_line(batch), admin)["fascicolo"]
    assert (result["passed"], result["threshold_missing"]) == (False, True)


# --- P18: the register view of the stock ------------------------------------------------------------


def test_p18_a_t6_confirmed_alone_while_its_t0b_is_a_draft_blocks_together_it_passes(admin):
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00", actor=admin)
    t0b = batch_line(batch, "T0B")
    t6 = _withdrawn(storage, customer, "10.00", admin)
    (alone,), _status = confirm_all([t6], admin, acknowledge=("code_unverified", "document_required"))
    assert alone["outcome"] == "check_failed"
    failed = {result["code"]: result for result in alone["checks"]}
    assert (failed["stock_non_negative"]["available_kg"], failed["stock_non_negative"]["required_kg"]) == ("0.00", "10.00")
    rows, _status = confirm_all([t0b, t6], admin, acknowledge=("code_unverified", "document_required"))
    assert [row["outcome"] for row in rows] == ["confirmed", "confirmed"]


def test_p18_the_t0b_confirmed_earlier_counts_for_the_t6(admin):
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00", actor=admin)
    confirm_all([batch_line(batch, "T0B")], admin, acknowledge=("code_unverified", "document_required"))
    t6 = _withdrawn(storage, customer, "10.00", admin)
    (row,), _status = confirm_all([t6], admin, acknowledge=("code_unverified", "document_required"))
    assert row["outcome"] == "confirmed"


def test_the_base_of_the_register_counts_the_opening_balances(admin):
    storage = tank()
    customer = producer()
    stock.opening_balance(tank=storage, owner=customer, kg=D("30.00"), reason="Giacenza di avvio del registro", actor=admin)
    t6 = _withdrawn(storage, customer, "20.00", admin)
    assert t6.category == ""  # no category known in the register: only the base
    results = _results(t6, admin)
    assert results["stock_non_negative"]["passed"] is True
    assert results["category_consistent"]["problems"] == ["missing"]
    # the office may give the category of an unload whose stock has none
    review.patch(t6.id, {"category": "evo", "reason": "Categoria della giacenza di avvio"}, actor=admin)
    assert _results(line(t6.source_key), admin)["category_consistent"]["passed"] is True


def test_an_unload_takes_the_category_of_the_stock_and_follows_it(admin):
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00", actor=admin)
    t6 = _withdrawn(storage, customer, "10.00", admin)
    assert t6.category == "pending"
    review.patch(batch_line(batch, "T0B").id, {"category": "lampante", "reason": "Analisi del laboratorio: lampante"}, actor=admin)
    t6.refresh_from_db()
    assert t6.category == "lampante"
    with pytest.raises(SianError) as refused:  # an unload's category is derived
        review.patch(t6.id, {"category": "virgin", "reason": "Prova di modifica dello scarico"}, actor=admin)
    assert (refused.value.status, refused.value.code) == (400, "field_derived")


def test_a_sent_t6_without_its_t0b_sent_goes_negative_at_the_cancellation(admin):
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00", actor=admin)
    mark_sent(batch_line(batch, "T0B"))
    mark_sent(_withdrawn(storage, customer, "40.00", admin))
    # a cancellation of the T0B while its oil is out at the SIAN: the register would go negative
    from oilmill.services.sian import register

    cancellation = register.sync(f"batch:{batch.id}:T0B", actor=admin, spec=None)[0]
    assert cancellation.action == "cancel"
    result = _results(cancellation, admin)["stock_non_negative"]
    assert result["passed"] is False


# --- origin, category, documents, lots ----------------------------------------------------------------


def test_origin_of_a_dop_partita_is_13_with_the_denomination(admin):
    _ticket, batch = complete(actor=admin, weighing_fields={"certification": "dop", "certification_name": "Terra di Bari"})
    operation = batch_line(batch)
    assert (operation.certification, operation.origin_code, operation.origin_specific) == ("dop", "13", "Terra di Bari")
    assert _results(operation, admin)["origin_required"]["passed"] is True
    SianOperation.objects.filter(pk=operation.pk).update(origin_specific="")
    assert _raw(operation)["origin_required"]["passed"] is False


def test_document_required_blocks_a_t9_and_warns_a_t6(admin):
    storage = tank()
    customer = producer()
    deposit(storage, customer=customer, kg="48.00", actor=admin)
    t6 = _withdrawn(storage, customer, "5.00", admin)
    result = _results(t6, admin)["document_required"]
    assert (result["passed"], result["severity"]) == (False, "warn")
    review.patch(t6.id, {"document_type": "see_notes", "reason": "Ritiro senza DDT, vedi note"}, actor=admin)
    assert _results(line(t6.source_key), admin)["document_required"]["passed"] is False  # see_notes needs the notes
    review.patch(t6.id, {"notes": "Ritiro con ricevuta interna n. 12", "reason": "Ritiro senza DDT, vedi note"}, actor=admin)
    assert _results(line(t6.source_key), admin)["document_required"]["passed"] is True
    note_line = DeliveryNoteLineFactory()
    sian_hooks.on_delivery_note(note_line.note, actor=admin)
    t9 = line(f"ddt:{note_line.note_id}:run:{note_line.run_id}")
    SianOperation.objects.filter(pk=t9.pk).update(document_number="")
    result = _raw(t9)["document_required"]
    assert (result["passed"], result["severity"]) == (False, "block")


def test_tl_t9_balance_blocks_more_litres_returned_than_packaged(admin):
    run_line = BottlingRunLineFactory(run__category="evo")
    run = run_line.run
    sian_hooks.on_bottling_run(run, actor=admin)
    first = DeliveryNoteLineFactory(run=run, format=run_line.format, note__customer=run.owner, units=20)  # 100.00 L
    second = DeliveryNoteLineFactory(run=run, format=run_line.format, note__customer=run.owner, units=20)  # 100.00 L
    sian_hooks.on_delivery_note(first.note, actor=admin)
    sian_hooks.on_delivery_note(second.note, actor=admin)
    t9 = line(f"ddt:{second.note_id}:run:{run.id}")
    result = _results(t9, admin)["tl_t9_balance"]
    assert (result["passed"], result["severity"], result["tl_liters"], result["t9_liters"]) == (False, "block", "150.00", "200.00")
    assert _results(line(f"run:{run.id}"), admin)["tl_t9_balance"]["passed"] is False


def test_a_lot_reversed_fails_lot_ddt_linked(admin):
    run_line = BottlingRunLineFactory()
    run = run_line.run
    sian_hooks.on_bottling_run(run, actor=admin)
    tl = line(f"run:{run.id}")
    from django.utils import timezone

    run.reversed_at = timezone.now()
    run.save()
    assert _results(tl, admin)["lot_ddt_linked"]["passed"] is False


def test_older_drafts_and_chronological_order_warn(admin):
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00", actor=admin)
    older = batch_line(batch, "T0B")
    SianOperation.objects.filter(pk=older.pk).update(operation_date=TODAY - timedelta(days=2))
    t6 = _withdrawn(storage, customer, "5.00", admin)
    result = _results(t6, admin)["older_drafts_pending"]
    assert (result["passed"], result["operation_ids"]) == (False, [older.id])
    sent = mark_sent(_withdrawn(storage, customer, "5.00", admin))
    SianOperation.objects.filter(pk=sent.pk).update(operation_date=TODAY + timedelta(days=1))
    assert _results(t6, admin)["chronological_order"]["passed"] is False


def test_density_out_of_range_warns_for_oil_measured_in_litres(admin):
    _ticket, batch = complete(kg=None, liters="41.25", actor=admin)
    from oilmill.models import MillingBatch

    MillingBatch.objects.filter(pk=batch.pk).update(oil_density_kg_per_l=D("0.9500"))
    result = _results(batch_line(batch), admin)["density_range"]
    assert (result["passed"], result["density"]) == (False, "0.9500")


def test_a_transfer_may_change_category_a_change_of_origin_may_not(admin):
    """M9 (guida v6 pp. 69, 79): T12 and M1/M2 may change the category from the start to the end;
    N changes the origin only, so a change of category needs T10/T11 (terzi), O0/O1 (frantoio)."""
    source, target = tank(), tank()
    customer = producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    movements, _w = stock.transfer(from_tank=source, to_tank=target, owner=customer, kg=D("10.00"), reason="Travaso di prova",
                                   actor=admin)
    transfer = line(f"movement:{movements[0].id}")
    SianOperation.objects.filter(pk=transfer.pk).update(category_end="evo")
    result = _raw(transfer)["category_consistent"]
    assert result["passed"] and "problems" not in result
    SianOperation.objects.filter(pk=transfer.pk).update(code=register.code_row("N", TODAY), customer=None, is_third_party=False)
    result = _raw(line(transfer.source_key))["category_consistent"]
    assert "change_requires_code" in result["problems"]
    assert result["message"] == "Un cambio di categoria richiede T10/T11 (terzi), O0/O1 (frantoio)."


def test_the_catalogue_lists_fixed_and_configurable_checks():
    catalogue = {row["code"]: row for row in checks.catalogue(AdminPolicy.get_current())}
    assert catalogue["code_valid"]["fixed"] and not catalogue["stock_non_negative"]["fixed"]
    assert catalogue["tl_t9_balance"]["default"] == "block"  # the opinion: a block, not a warning
    assert catalogue["document_required"]["default"] == "by_code"
    assert set(checks.CONFIGURABLE) | set(checks.FIXED) == set(checks.CHECKS)
