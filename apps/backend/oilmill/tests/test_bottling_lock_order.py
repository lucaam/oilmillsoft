"""The lock order of docs/specs/amministrazione-sian-pacchetti.md §1.4 (the tanks, then the
requests, the lots and the DDTs, the SIAN lines, the counters) against the TL and the reversals
(ADM-3, ADM-4). The foreign keys are deferred: a row that references a tank takes the tank's row
at the commit, so a path that holds other rows and writes such a row locks the tank first, as the
TL (the tank, then the request) and the reversals do. Every race is a forced interleaving
(oilmill.tests.lock_helpers): before the fix the two paths held opposite rows and Postgres aborted
one of them (DeadlockDetected); now the second one waits at the tank. The labelling is in
test_sian_tl2_bio."""

import pytest
from django.db import connection

from oilmill.models import BottlingOrder
from oilmill.services import bottling, stock
from oilmill.services.sian import SianError, register, review
from oilmill.tests.adm3_helpers import bottle_run, can, criteria_lot, deposit, request
from oilmill.tests.factories import UserFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.sian_helpers import TODAY, line, mark_sent, producer, setup_time

LOCKS = ((stock, "lock_tanks"), (bottling, "_lock_order"))  # the first lock of a bottling path


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["tl", "update"])
def test_a_request_given_its_preferred_tank_while_a_tl_unloads_that_tank_never_deadlocks(monkeypatch, first):
    """``update_order`` with a new ``preferred_tank_id``: the request references the tank, so the
    tank is locked before the request (before the fix the request first, its key checked at the
    commit against the TL holding the tank and waiting for the request)."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    customer = producer()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 10)], actor=admin)
    tl = ("tl", lambda: bottle_run(order, storage, "18.32", [(five, 4)], actor=admin), LOCKS)
    update = ("update", lambda: bottling.update_order(order.id, {"preferred_tank_id": storage.id}, actor=admin), LOCKS)
    leader, follower = (tl, update) if first == "tl" else (update, tl)
    result = interleave(monkeypatch, leader, follower, refusals=(bottling.BottlingError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the tank
    assert result["outcomes"] == {"tl": "ok", "update": "ok"}
    order = BottlingOrder.objects.get(pk=order.pk)
    assert (order.preferred_tank_id, order.runs.count()) == (storage.id, 1)
    connection.close()


# --- the SIAN register: a revision written under the lock of the key's rows ----------------------

REFUSALS = (bottling.BottlingError, stock.StockError)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["reverse", "rettifica"])
def test_a_rettifica_of_a_sent_tl_racing_the_lot_reversal_never_deadlocks(monkeypatch, first):
    """A rettifica of a line sent writes its revision, which references the tank, under the lock of
    the key's rows. Before the fix it locked the rows only and met the reversal of the lot holding
    the tank and waiting for those rows (the SIAN lines after the tanks, §1.4); now it locks the
    tanks of the key first."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    _c, _s, _o, run, _f, _b = criteria_lot(producer(), actor=admin)
    sent = mark_sent(line(f"run:{run.id}"))
    rettifica = ("rettifica", lambda: review.rettifica(sent.id, reason="Litri del lotto da rivedere", actor=admin),
                 ((stock, "lock_tanks"), (register, "lock_keys")))
    reverse = ("reverse", lambda: bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin), LOCKS)
    leader, follower = (reverse, rettifica) if first == "reverse" else (rettifica, reverse)
    result = interleave(monkeypatch, leader, follower, refusals=(*REFUSALS, SianError))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    expected = {"reverse": "ok", "rettifica": "rettifica_exists" if first == "reverse" else "ok"}
    assert result["outcomes"] == expected
    head = line(f"run:{run.id}")
    assert (head.revision, head.action, head.status, head.corrects_id) == (1, "cancel", "draft", sent.id)
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["reverse", "manual"])
def test_a_manual_entry_after_a_rejection_racing_the_lot_reversal_never_deadlocks(monkeypatch, first):
    """The manual entry of a TL rejected by the SIAN writes a new revision (it references the
    tank) under the lock of the key's rows: the same cycle as the rettifica before the fix."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    _c, _s, _o, run, _f, _b = criteria_lot(producer(), actor=admin)
    rejected = mark_sent(line(f"run:{run.id}"), status="rejected")
    body = {"source_key": f"run:{run.id}", "sian_operation_number": "2026/9", "operation_date": TODAY.isoformat(),
            "reason": "Registrata a mano sul portale"}
    manual = ("manual", lambda: review.record_manual(body, actor=admin), ((stock, "lock_tanks"), (register, "lock_key")))
    reverse = ("reverse", lambda: bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin), LOCKS)
    leader, follower = (reverse, manual) if first == "reverse" else (manual, reverse)
    result = interleave(monkeypatch, leader, follower, refusals=(*REFUSALS, SianError))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    head = line(f"run:{run.id}")
    if first == "reverse":  # the fact is gone: nothing to enter, and the rejected line stays as it is
        assert result["outcomes"] == {"reverse": "ok", "manual": "source_unknown"}
        assert (head.id, head.status) == (rejected.id, "rejected")
    else:  # the line entered by hand, then its cancellation
        assert result["outcomes"] == {"manual": "ok", "reverse": "ok"}
        assert (head.revision, head.action, head.status) == (2, "cancel", "draft")
        assert line(f"run:{run.id}", revision=1).manual_entry
    connection.close()
