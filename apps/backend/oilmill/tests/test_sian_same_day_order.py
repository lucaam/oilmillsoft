"""An exit and a classification of the same oil on the same day: the register in the order of the facts (DM 23/12/2013
art. 5 c. 4; docs/specs/limiti-novembre-pareri.md §2). Time fixed on 25/11/2026 Europe/Rome: the T0B of 1,000 kg «in
attesa» of C in B1 of 23/11, a T6 of 400 kg on 25/11 at 10:00; kg compared as strings."""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, BottlingRun
from oilmill.services import stock
from oilmill.services.sian import (
    CONFIRMED,
    OPEN_STATUSES,
    SENT_STATUSES,
    checks,
    classifications,
    ledger,
    review,
    sources,
)
from oilmill.tests.bottling_helpers import bottle, bottle_run, request
from oilmill.tests.factories import UserFactory
from oilmill.tests.sian_helpers import NOW, ROME, D, batch_line, deposit, line, producer, setup_time, tank

pytestmark = pytest.mark.django_db
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}
# every warning acknowledged: what these tests read are the blocks and the register
ACK = [code for code, (severity, _fixed) in checks.CHECKS.items() if severity != checks.BLOCK]


def _at(monkeypatch, hour, minute=0, *, day=25):
    moment = datetime(2026, 11, day, hour, minute, tzinfo=ROME)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    return moment


@pytest.fixture
def oil(monkeypatch):
    setup_time(monkeypatch)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    admin = UserFactory(role="admin")
    b1, customer = tank(), producer()
    _ticket, batch = deposit(b1, customer=customer, kg="1000.00", actor=admin, when=NOW - timedelta(days=2))
    withdrawal, _warnings = stock.withdraw(customer=customer, tank=b1, kg=D("400.00"), actor=admin)
    return SimpleNamespace(monkeypatch=monkeypatch, admin=admin, tank=b1, customer=customer, t0b=batch_line(batch, "T0B"),
                           t6_key=sources.movement_key(withdrawal.id))


def _classify(oil, **body):
    return classifications.record({"tank_id": oil.tank.id, "customer_id": oil.customer.id, "category_to": "evo", "reason": REASON,
                                   **NO_ANALYSIS, **body}, actor=oil.admin)


def _confirm(operation, actor):
    rows, _status = review.confirm([operation.id], actor=actor, acknowledge=ACK)
    return rows[0]


def _register(oil) -> dict:
    """``{category: kg}`` of C in B1 in the register of the lines confirmed or sent."""
    rows = ledger.candidate_rows([oil.tank.id], statuses=SENT_STATUSES + (CONFIRMED, "awaiting_second"))
    simulation = ledger.Simulation(ledger.base_stock([oil.tank.id], AdminPolicy.get_current())).run(ledger.effective(rows))
    return {category: str(kg) for category, kg in simulation.present(oil.tank.id, oil.customer.id).items()}


# --- how the register reads the day today (characterization) --------------------------------------------------------


def test_today_the_t6_takes_the_category_of_the_classification_recorded_after_it(oil):
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    t6, t10 = line(oil.t6_key), line(sources.classification_key(item.id))
    assert (str(item.kg), t10.code.code, t10.category, t10.category_end) == ("600.00", "T10", "pending", "evo")
    assert t6.category == "evo"


def test_today_the_t6_confirmed_before_the_t10_fails_for_a_category_not_in_stock(oil):
    _at(oil.monkeypatch, 17)
    _classify(oil)
    assert _confirm(oil.t0b, oil.admin)["outcome"] == "confirmed"
    refused = _confirm(line(oil.t6_key), oil.admin)
    assert refused["outcome"] == "check_failed"
    (consistent,) = [result for result in refused["checks"] if result["code"] == "category_consistent"]
    assert consistent["problems"] == ["not_in_stock"]


def test_today_the_t10_confirmed_first_leaves_oil_in_attesa_that_c_no_longer_has(oil):
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    for key in (oil.t0b.source_key, sources.classification_key(item.id), oil.t6_key):
        assert _confirm(line(key), oil.admin)["outcome"] == "confirmed"
    assert _register(oil) == {"pending": "400.00", "evo": "200.00"}


def test_today_a_tl_bottled_before_the_classification_stays_in_attesa_with_no_warning(oil):
    _at(oil.monkeypatch, 11)
    order = request(oil.customer, [(bottle(), 10)])
    run, _warnings = bottle_run(order, oil.tank, "9.16", [(order.lines.get().format, 10)], category="pending",
                                acknowledge=["tl_unclassified"])
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    tl = line(sources.run_key(run.id))
    assert (tl.code.code, tl.category, tl.status in OPEN_STATUSES) == ("TL", "pending", True)
    # its stock is the T0B's «in attesa»: no not_in_stock
    consistent = next(result for result in checks.run([tl], policy=AdminPolicy.get_current())[tl.id]
                      if result["code"] == "category_consistent")
    assert consistent["passed"], consistent
    assert BottlingRun.objects.get(pk=run.pk).category == "evo"
    assert line(sources.lot_classification_key(item.id, run.id)).code.code == "T10"
    assert "lots_register_pending" not in {warning["code"] for warning in item.quality_warnings}
