"""The register of a lot bottled "in attesa" and reclassified with its tank: its L stays "in attesa", its own O0
(T10 a customer's lot) in litres carries the change, and every line of the lot gives it one category at every
moment (guida SIAN v6 §7.1 p. 53; docs/specs/confezionato-lampante-e-attesa.md §3.1). Time fixed on 25/11/2026
10:00 Europe/Rome: the oil bought on that day, the lot an hour later, the classification of the tank the day after."""

from datetime import datetime, timedelta

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, BottlingRun, SianOperation
from oilmill.services import bottling, bulk_oil, finished_goods
from oilmill.services.sian import checks, classifications, ledger, register, sources
from oilmill.tests import own_account_helpers as own
from oilmill.tests.bottling_helpers import criteria_lot, ddt, mill_data
from oilmill.tests.factories import UserFactory
from oilmill.tests.label_helpers import mill_lot
from oilmill.tests.sian_helpers import NOW, ROME, line, mark_sent, setup_time

pytestmark = pytest.mark.django_db
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}
# the lot's own lines that give it a category: its packaging (L, L1, L2), a classification (O0, O1)
PACKAGING_CODES = ("L", "L1", "L2")
CLASSIFICATION_CODES = ("O0", "O1")


def _at(monkeypatch, moment):
    monkeypatch.setattr(timezone, "now", lambda: moment)


def _reclassified_lot(monkeypatch, *, l_sent):
    """A tank of the mill loaded with oil "in attesa" bought on 25/11 (a C0), a lot of 10 bottles bottled
    from it an hour later (its L, sent with ``l_sent``), the tank classified extra vergine on 26/11 (its O0):
    ``(run, fmt, purchase_line, l_line, o0_line)``."""
    own.setup(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    storage = own.tank()
    purchase, _warnings = bulk_oil.record_oil_purchase({"supplier_id": own.supplier("IT").id, "tank_id": storage.id, "kg": "1000.00",
                                                        "category": "pending"}, actor=own.office())
    _at(monkeypatch, NOW + timedelta(hours=1))
    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, category="pending", acknowledge=["tl_unclassified"])
    if l_sent:
        mark_sent(line(sources.run_key(run.id)))
    _at(monkeypatch, NOW + timedelta(days=1))
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=own.office())
    run = BottlingRun.objects.get(pk=run.pk)
    if run.category != "evo":
        raise RuntimeError(f"the classification of the tank did not reach the lot ({run.category})")
    return (run, fmt, line(sources.movement_key(purchase.load_movement_id)), line(sources.run_key(run.id)),
            line(sources.classification_key(item.id)))


def _lot_category_before(run, operation):
    """The category the lot's own lines give it before ``operation`` in the register's order."""
    rows = ledger.effective(SianOperation.objects.filter(bottling_run_id=run.id).select_related("code"))
    category = ""
    for row in sorted(rows, key=ledger.order_key):
        if ledger.order_key(row) >= ledger.order_key(operation):
            break
        if ledger.code_of(row) in PACKAGING_CODES:
            category = row.category
        elif ledger.code_of(row) in CLASSIFICATION_CODES:
            category = row.category_end
    return category


def test_a_lot_whose_l_was_sent_in_attesa_leaves_with_the_category_the_register_gives_it(monkeypatch):
    run, fmt, _purchase, l_line, _o0 = _reclassified_lot(monkeypatch, l_sent=True)
    movement, _warnings = finished_goods.record_movement(run, fmt, kind="shop_transfer", units=2, occurred_at=None,
                                                         actor=own.office())
    s9 = line(sources.fg_movement_key(movement.id))
    in_register = _lot_category_before(run, s9)
    assert s9.category == in_register, (
        f"the L (status {l_line.status}) gives the lot {in_register!r}, its S9 carries {s9.category!r}")


def test_a_lot_whose_l_was_not_sent_keeps_an_l_coherent_with_the_tanks_stock(monkeypatch):
    run, _fmt, purchase, l_line, o0 = _reclassified_lot(monkeypatch, l_sent=False)
    results = checks.run([purchase, l_line, o0], policy=AdminPolicy.get_current())
    consistent = next(result for result in results[l_line.id] if result["code"] == "category_consistent")
    assert consistent["passed"], (
        f"the L of 25/11 is {l_line.category!r} before the O0 of 26/11: {consistent.get('problems')}")


def _checks(operation):
    results = checks.run([operation], policy=AdminPolicy.get_current())[operation.id]
    return {result["code"]: result["passed"] for result in results}


def test_a_lot_reclassified_with_its_tank_gets_its_own_o0_in_litres_from_in_attesa(monkeypatch):
    run, _fmt, _purchase, l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=False)
    lot_o0 = line(sources.lot_classification_key(tank_o0.source_key.split(":")[1], run.id))
    assert lot_o0 is not None
    assert (lot_o0.code.code, lot_o0.bottling_run_id, lot_o0.tank_id, lot_o0.customer_id, lot_o0.is_third_party) == (
        "O0", run.id, None, None, False)
    assert (str(lot_o0.oil_liters), lot_o0.oil_kg, lot_o0.category, lot_o0.category_end) == ("7.50", None, "pending", "evo")
    assert lot_o0.operation_date.isoformat() == "2026-11-26"
    assert lot_o0.notes.startswith(f"Classificazione del lotto {run.lot_code}: Olio extra vergine di oliva, con l'olio della botte ")
    assert l_line.category == "pending"
    passed = _checks(lot_o0)
    assert {code: passed[code] for code in ("unit_consistency", "quantity_positive", "lot_ddt_linked", "category_consistent")} == {
        "unit_consistency": True, "quantity_positive": True, "lot_ddt_linked": True, "category_consistent": True}
    assert "tank_code" not in passed


def test_the_lot_o0_classifies_the_litres_left_before_the_classification_and_the_exits_keep_their_side(monkeypatch):
    own.setup(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    storage = own.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier("IT").id, "tank_id": storage.id, "kg": "1000.00",
                                  "category": "pending"}, actor=own.office())
    _at(monkeypatch, NOW + timedelta(hours=1))
    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, category="pending", acknowledge=["tl_unclassified"])
    _at(monkeypatch, NOW + timedelta(hours=2))
    broken, _warnings = finished_goods.record_movement(run, fmt, kind="breakage", units=1, occurred_at=None, actor=own.office(),
                                                       reason="Bottiglia caduta dal bancale")
    _at(monkeypatch, NOW + timedelta(days=1))
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=own.office())
    _at(monkeypatch, NOW + timedelta(days=1, hours=1))
    gift, _warnings = finished_goods.record_movement(BottlingRun.objects.get(pk=run.pk), fmt, kind="gift", units=2,
                                                     occurred_at=None, actor=own.office())
    key = sources.lot_classification_key(item.id, run.id)
    register.sync_keys([key, sources.fg_movement_key(broken.id)], actor=None)
    # 10 bottles of 0.75 L, one broken before the classification: 6.75 L classified, the gift after it takes them
    assert str(line(key).oil_liters) == "6.75"
    assert (line(sources.fg_movement_key(broken.id)).category, line(sources.fg_movement_key(gift.id)).category) == ("pending", "evo")


def test_the_reversal_of_the_tanks_classification_cancels_the_lots_o0_and_leaves_its_l_in_attesa(monkeypatch):
    run, _fmt, _purchase, l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=False)
    item_id = int(tank_o0.source_key.split(":")[1])
    key = sources.lot_classification_key(item_id, run.id)
    classifications.reverse(item_id, reason="Classificazione registrata per errore", actor=UserFactory(role="admin"))
    assert BottlingRun.objects.get(pk=run.pk).category == "pending"
    assert (line(key).status, line(key).revision) == ("cancelled", 0)
    l_line.refresh_from_db()
    assert (l_line.status, l_line.category) == ("draft", "pending")


def test_the_reversal_of_the_tanks_classification_after_the_lots_o0_was_sent_gives_its_cancellation(monkeypatch):
    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    item_id = int(tank_o0.source_key.split(":")[1])
    key = sources.lot_classification_key(item_id, run.id)
    mark_sent(line(key))
    classifications.reverse(item_id, reason="Classificazione registrata per errore", actor=UserFactory(role="admin"))
    cancel = line(key)
    assert (cancel.revision, cancel.action, cancel.status, str(cancel.oil_liters)) == (1, "cancel", "draft", "7.50")


def test_a_lot_reversed_after_its_classification_loses_its_o0(monkeypatch):
    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=False)
    key = sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id)
    assert line(key).status == "draft"
    bottling.reverse_run(run.id, reason="Lotto registrato due volte", actor=UserFactory(role="admin"))
    assert line(key).status == "cancelled"


def test_rebuild_gives_back_the_lots_o0_and_never_twice(monkeypatch):
    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=False)
    key = sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id)
    SianOperation.objects.filter(source_key=key).delete()
    admin = UserFactory(role="admin")
    register.rebuild(actor=admin)
    assert SianOperation.objects.filter(source_key=key).count() == 1
    assert register.rebuild(actor=admin)["created"] == 0


def test_a_tl1_lot_labelled_in_attesa_keeps_its_l2_in_attesa_after_the_classification(monkeypatch):
    own.setup(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    storage = own.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier("IT").id, "tank_id": storage.id, "kg": "1000.00",
                                  "category": "pending"}, actor=own.office())
    _at(monkeypatch, NOW + timedelta(hours=1))
    run, _warnings, _fmt = mill_lot(storage, kg="6.87", units=10, category="pending", labelled=False,
                                    acknowledge=["tl_unclassified"])
    _at(monkeypatch, NOW + timedelta(hours=2))
    bottling.record_labelling(run.id, actor=own.office())
    _at(monkeypatch, NOW + timedelta(days=1))
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=own.office())
    l2 = line(sources.labelling_key(run.id))
    assert (l2.code.code, l2.category, l2.operation_date.isoformat()) == ("L2", "pending", "2026-11-25")
    assert line(sources.lot_classification_key(item.id, run.id)).category_end == "evo"


def test_a_customers_lot_reclassified_with_its_oil_gets_a_t10_and_its_earlier_t9_stays_in_attesa(monkeypatch):
    setup_time(monkeypatch)
    mill_data()
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    customer, storage, _order, run, five, _one = criteria_lot(category="pending", acknowledge=["tl_unclassified"])
    note, _warnings, _closed = ddt(customer, [(run, five, 2)])
    _at(monkeypatch, NOW + timedelta(days=1))
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON,
                                   **NO_ANALYSIS}, actor=UserFactory(role="office"))
    t10 = line(sources.lot_classification_key(item.id, run.id))
    # 150.00 L, 10.00 L given back before the classification
    assert (t10.code.code, t10.customer_id, t10.is_third_party, str(t10.oil_liters), t10.category, t10.category_end) == (
        "T10", customer.id, True, "140.00", "pending", "evo")
    register.sync_keys([sources.ddt_key(note.id, run.id)], actor=None)
    assert (line(sources.run_key(run.id)).category, line(sources.ddt_key(note.id, run.id)).category) == ("pending", "pending")
    note.refresh_from_db()
    assert sources.spec_for(sources.ddt_key(note.id, run.id))["moment"] == note.created_at  # the DDT's creation


def _day_26(hour, minute=0):
    return datetime(2026, 11, 26, hour, minute, tzinfo=ROME)


def test_a_classification_at_17_puts_a_breakage_of_10_before_it_and_a_transfer_of_18_after_it(monkeypatch):
    own.setup(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    storage = own.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier("IT").id, "tank_id": storage.id, "kg": "1000.00",
                                  "category": "pending"}, actor=own.office())
    _at(monkeypatch, NOW + timedelta(hours=1))
    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, category="pending", acknowledge=["tl_unclassified"])
    _at(monkeypatch, _day_26(17))
    item = classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=own.office())
    _at(monkeypatch, _day_26(17, 30))  # recorded after the classification, it happened before it
    broken, _warnings = finished_goods.record_movement(BottlingRun.objects.get(pk=run.pk), fmt, kind="breakage", units=1,
                                                       occurred_at=_day_26(10), actor=own.office(),
                                                       reason="Bottiglia caduta dal bancale")
    _at(monkeypatch, _day_26(18))
    shop, _warnings = finished_goods.record_movement(BottlingRun.objects.get(pk=run.pk), fmt, kind="shop_transfer", units=2,
                                                     occurred_at=None, actor=own.office())
    spec = sources.spec_for(sources.lot_classification_key(item.id, run.id))
    assert (timezone.localtime(spec["moment"]), str(spec["oil_liters"])) == (_day_26(17), "6.75")
    assert timezone.localtime(sources.spec_for(sources.classification_key(item.id))["moment"]) == _day_26(17)
    assert (line(sources.fg_movement_key(broken.id)).category, line(sources.fg_movement_key(shop.id)).category) == ("pending", "evo")


def _breakage_before(monkeypatch, run, fmt):
    """A bottle broken at 10:00 of the classification's day, recorded after it."""
    _at(monkeypatch, NOW + timedelta(days=1, hours=2))
    movement, _warnings = finished_goods.record_movement(BottlingRun.objects.get(pk=run.pk), fmt, kind="breakage", units=1,
                                                         occurred_at=_day_26(8), actor=own.office(),
                                                         reason="Bottiglia caduta dal bancale")
    return movement


@pytest.mark.parametrize("sent", [False, True])
def test_a_breakage_dated_before_the_classification_resyncs_the_lots_o0(monkeypatch, sent):
    run, fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    key = sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id)
    assert str(line(key).oil_liters) == "7.50"
    if sent:
        mark_sent(line(key))
    _breakage_before(monkeypatch, run, fmt)
    head = line(key)
    assert (head.revision, head.action, str(head.oil_liters)) == ((1, "update", "6.75") if sent else (0, "insert", "6.75"))


def test_the_reversal_of_a_movement_before_the_classification_gives_its_litres_back_to_the_lots_o0(monkeypatch):
    run, fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    key = sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id)
    broken = _breakage_before(monkeypatch, run, fmt)
    assert str(line(key).oil_liters) == "6.75"
    finished_goods.reverse_movement(broken.id, {"reason": "Bottiglia registrata per errore"}, actor=own.office())
    assert str(line(key).oil_liters) == "7.50"


def test_a_ddt_voided_before_the_classification_gives_its_litres_back_to_the_lots_t10(monkeypatch):
    from oilmill.services import delivery_notes

    setup_time(monkeypatch)
    mill_data()
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    customer, storage, _order, run, five, _one = criteria_lot(category="pending", acknowledge=["tl_unclassified"])
    note, _warnings, _closed = ddt(customer, [(run, five, 2)])
    _at(monkeypatch, NOW + timedelta(days=1))
    item = classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "reason": REASON,
                                   **NO_ANALYSIS}, actor=UserFactory(role="office"))
    key = sources.lot_classification_key(item.id, run.id)
    assert str(line(key).oil_liters) == "140.00"
    delivery_notes.void(note.id, reason="DDT emesso per errore", actor=UserFactory(role="admin"))
    assert str(line(key).oil_liters) == "150.00"


def _check(lines, code):
    results = checks.run(lines, policy=AdminPolicy.get_current())
    return {line.id: next(result for result in results[line.id] if result["code"] == code) for line in lines}


def test_an_o0_of_more_litres_than_the_lot_holds_fails_stock_non_negative(monkeypatch):
    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    lot_o0 = line(sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id))
    assert _check([lot_o0], "stock_non_negative")[lot_o0.id]["passed"]
    SianOperation.objects.filter(pk=lot_o0.pk).update(oil_liters="8.00")
    lot_o0.refresh_from_db()
    result = _check([lot_o0], "stock_non_negative")[lot_o0.id]
    assert (result["passed"], result["bottling_run_id"], result["category"], result["available_liters"], result["required_liters"]) == (
        False, run.id, "pending", "7.50", "8.00")


def test_an_evo_exit_of_a_lot_before_its_o0_fails_category_consistent(monkeypatch):
    run, fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    movement, _warnings = finished_goods.record_movement(run, fmt, kind="shop_transfer", units=2, occurred_at=None, actor=own.office())
    s9 = line(sources.fg_movement_key(movement.id))
    lot_o0 = line(sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id))
    assert _check([lot_o0, s9], "category_consistent")[s9.id]["passed"]
    SianOperation.objects.filter(pk=s9.pk).update(operation_date=NOW.date())  # the day of the L, before the O0
    s9.refresh_from_db()
    result = _check([lot_o0, s9], "category_consistent")[s9.id]
    assert (result["passed"], result["problems"], result["expected"]) == (False, ["not_in_stock"], ["pending"])


def test_the_lots_o0_keeps_its_own_warning_when_the_code_o0_is_verified(monkeypatch):
    from oilmill.models import SianOperationCode
    from oilmill.services.sian import review

    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    SianOperationCode.objects.filter(code="O0").update(verified=True)  # verified for the tanks
    lot_o0 = line(sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id))
    results = {result["code"]: result for result in checks.run([lot_o0], policy=AdminPolicy.get_current())[lot_o0.id]}
    assert results["code_unverified"]["passed"]
    assert (results["lot_form_unverified"]["passed"], results["lot_form_unverified"]["severity"]) == (False, "warn")
    assert "lot_form_unverified" not in {result["code"] for result in checks.run([tank_o0], policy=AdminPolicy.get_current())[tank_o0.id]}
    (row,), _status = review.confirm([lot_o0.id], actor=UserFactory(role="admin"), acknowledge=["deadline"])
    assert (row["outcome"], [warning["code"] for warning in row["warnings"]]) == ("confirmation_required", ["lot_form_unverified"])


@pytest.mark.django_db(transaction=True)
def test_an_entry_by_hand_of_the_lots_o0_racing_the_lots_reversal_never_deadlocks(monkeypatch):
    """The O0 of a lot has no tank: the entry locks the lot (11) before the line (12), as the reversal does."""
    from oilmill.services import stock
    from oilmill.services.sian import SianError, review
    from oilmill.tests.lock_helpers import interleave

    run, _fmt, _purchase, _l_line, tank_o0 = _reclassified_lot(monkeypatch, l_sent=True)
    key = sources.lot_classification_key(int(tank_o0.source_key.split(":")[1]), run.id)
    admin = UserFactory(role="admin")
    body = {"source_key": key, "sian_operation_number": "2026/9", "operation_date": timezone.localdate().isoformat(),
            "reason": "Registrata a mano sul portale", "acknowledge": ["deadline"],
            "deadline_reason": {"code": "other", "text": "Registrazione fatta sul portale in ritardo"}}
    reverse = ("reverse", lambda: bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin),
               [(stock, "lock_tanks")])
    manual = ("manual", lambda: review.record_manual(body, actor=admin), [(finished_goods, "lock_runs"), (register, "lock_key")])
    result = interleave(monkeypatch, reverse, manual, refusals=(SianError,))
    assert result["errors"] == [], result
    rows = list(SianOperation.objects.filter(source_key=key).order_by("revision").values_list("status", "action", "manual_entry"))
    # the entry first, then its cancellation with the lot reversed; or the lot reversed first and nothing to enter
    assert rows in ([("accepted", "insert", True), ("draft", "cancel", False)], [("cancelled", "insert", False)]), rows
