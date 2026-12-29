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

from oilmill.models import BottlingOrder, DeliveryNote, TankMovement
from oilmill.services import bottling, delivery_notes, numbering, stock
from oilmill.services.sian import SianError, register, review
from oilmill.tests.bottling_helpers import D, bottle_run, can, criteria_lot, ddt, deposit, mill_data, request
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


# --- the DDT: its lots' and its bulk's tanks before the requests -----------------------------------

# the first lock of a DDT: the tanks now; before the fix the bulk movements' rows, held when the
# issue takes its number, or the requests of the void
ISSUE_LOCKS = ((stock, "lock_tanks"), (numbering, "allocate"))
VOID_LOCKS = ((stock, "lock_tanks"), (bottling, "lock_orders"))


def _withdrawal(customer, storage, admin):
    """A bulk withdrawal of ``customer`` from ``storage`` (10.00 kg), its T6 drafted by the hook."""
    movement, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), reason="Ritiro dello sfuso", actor=admin)
    return movement


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["reverse", "ddt"])
def test_a_ddt_of_a_withdrawal_whose_t6_is_sent_racing_its_reversal_never_deadlocks(monkeypatch, first):
    """The DDT of a withdrawal whose T6 is already sent writes the T6 revision with the document,
    which references the tank. Before the fix the DDT locked the movement's row (never its tank)
    and met the reversal holding the tank and waiting for the movement; now it locks the tank
    first, and the second of the two is refused (409) once the first committed."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    mill_data()
    customer = producer()
    storage = deposit(customer)
    movement = _withdrawal(customer, storage, admin)
    mark_sent(line(f"movement:{movement.id}"))
    issue = ("ddt", lambda: ddt(customer, [movement], actor=admin), ISSUE_LOCKS)
    reverse = ("reverse", lambda: stock.reverse(movement, reason="Ritiro registrato per errore", actor=admin), LOCKS)
    leader, follower = (reverse, issue) if first == "reverse" else (issue, reverse)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the tank
    t6 = line(f"movement:{movement.id}")
    if first == "reverse":
        assert result["outcomes"] == {"reverse": "ok", "ddt": "movement_reversed"}
        assert not DeliveryNote.objects.exists() and (t6.revision, t6.action) == (1, "cancel")
    else:
        assert result["outcomes"] == {"ddt": "ok", "reverse": "movement_in_ddt"}
        assert not TankMovement.objects.filter(reverses=movement).exists()
        assert (t6.revision, t6.action, t6.document_type) == (1, "update", "ddt")
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["tl", "void"])
def test_a_ddt_voided_racing_a_tl_of_its_request_from_its_bulk_tank_never_deadlocks(monkeypatch, first):
    """Voiding a DDT of a lot and of a withdrawal whose T6 was sent with it writes the T6 revision
    without the document (it references the tank). Before the fix the void held the request of
    the lot without the tank and met a TL of that request from that tank (the tank, then the
    request)."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    mill_data()
    customer, storage, order, run, five, _one = criteria_lot(producer(), actor=admin)
    movement = _withdrawal(customer, storage, admin)
    note, _w, _closed = ddt(customer, [(run, five, 2), movement], actor=admin)
    mark_sent(line(f"movement:{movement.id}"))
    void = ("void", lambda: delivery_notes.void(note.id, reason="DDT emesso per errore", actor=admin), VOID_LOCKS)
    tl = ("tl", lambda: bottle_run(order, storage, "4.58", [(five, 1)], actor=admin), LOCKS)
    leader, follower = (tl, void) if first == "tl" else (void, tl)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"void": "ok", "tl": "ok"}
    assert DeliveryNote.objects.get(pk=note.pk).status == DeliveryNote.STATUS_VOIDED
    assert BottlingOrder.objects.get(pk=order.pk).runs.filter(reversed_at__isnull=True).count() == 2
    t6 = line(f"movement:{movement.id}")
    assert (t6.revision, t6.action, t6.document_type) == (1, "update", "")  # the document removed
    connection.close()


# --- the classification of the lots "in attesa": the tank, then the lots ----------------------------


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["reclassify", "gift"])
def test_the_reclassification_of_a_lot_racing_its_gift_never_deadlocks(monkeypatch, first):
    """The reclassification holds the tank (the classification's lock) and then the lots; a gift holds
    the lot only. Whoever is first, the gift that read the lot "in attesa" is refused and the lot ends
    classified, with no deadlock."""
    from oilmill.models import BottlingRun, FinishedGoodsMovement
    from oilmill.services import finished_goods
    from oilmill.tests.label_helpers import mill_lot, mill_oil
    from oilmill.tests.retail_helpers import reseed

    setup_time(monkeypatch)
    reseed()
    admin = UserFactory(role="admin")
    storage = mill_oil(category="pending")
    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, category="pending", acknowledge=["tl_unclassified"], actor=admin)
    reclassify = ("reclassify", lambda: bottling.reclassify_pending_lots(storage.id, "evo", actor=admin, classified_at=TODAY),
                  ((stock, "lock_tanks"),))
    gift = ("gift", lambda: finished_goods.record_movement(run.id, fmt, kind="gift", units=1, occurred_at=None, actor=admin),
            ((finished_goods, "lock_runs"),))
    leader, follower = (reclassify, gift) if first == "reclassify" else (gift, reclassify)
    result = interleave(monkeypatch, leader, follower, refusals=(bottling.BottlingError, finished_goods.FinishedGoodsError))
    assert not result["errors"], result
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"reclassify": "ok", "gift": "category_unclassified_sale"}
    assert BottlingRun.objects.get(pk=run.id).category == "evo"
    assert not FinishedGoodsMovement.objects.filter(run_id=run.id, kind="gift").exists()
    connection.close()
