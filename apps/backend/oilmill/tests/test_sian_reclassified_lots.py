"""The register of a lot of the mill bottled "in attesa" and reclassified with its tank (the O0 of the tank's
kg): its L, and the S lines that follow, must give the lot one category at every moment (guida SIAN v6
§7.1 p. 53). Time fixed on 25/11/2026 10:00 Europe/Rome: the oil bought on that day, the lot an hour
later, the classification of the tank the day after."""

from datetime import timedelta

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, BottlingRun, SianOperation
from oilmill.services import bulk_oil, finished_goods
from oilmill.services.sian import checks, classifications, ledger, sources
from oilmill.tests import own_account_helpers as own
from oilmill.tests.label_helpers import mill_lot
from oilmill.tests.sian_helpers import NOW, line, mark_sent

pytestmark = pytest.mark.django_db
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}
# the lot's own lines that give it a category: its packaging (L, L1, L2), a classification (O0, O1)
PACKAGING_CODES = ("L", "L1", "L2")
CLASSIFICATION_CODES = ("O0", "O1")
UNFIXED = pytest.mark.xfail(
    strict=True, raises=AssertionError,
    reason="the lots reclassified with their tank get no line of their own in litres: "
           "docs/specs/confezionato-lampante-e-attesa.md §3.1",
)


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


@UNFIXED
def test_a_lot_whose_l_was_sent_in_attesa_leaves_with_the_category_the_register_gives_it(monkeypatch):
    run, fmt, _purchase, l_line, _o0 = _reclassified_lot(monkeypatch, l_sent=True)
    movement, _warnings = finished_goods.record_movement(run, fmt, kind="shop_transfer", units=2, occurred_at=None,
                                                         actor=own.office())
    s9 = line(sources.fg_movement_key(movement.id))
    in_register = _lot_category_before(run, s9)
    assert s9.category == in_register, (
        f"the L (status {l_line.status}) gives the lot {in_register!r}, its S9 carries {s9.category!r}")


@UNFIXED
def test_a_lot_whose_l_was_not_sent_keeps_an_l_coherent_with_the_tanks_stock(monkeypatch):
    run, _fmt, purchase, l_line, o0 = _reclassified_lot(monkeypatch, l_sent=False)
    results = checks.run([purchase, l_line, o0], policy=AdminPolicy.get_current())
    consistent = next(result for result in results[l_line.id] if result["code"] == "category_consistent")
    assert consistent["passed"], (
        f"the L of 25/11 is {l_line.category!r} before the O0 of 26/11: {consistent.get('problems')}")
