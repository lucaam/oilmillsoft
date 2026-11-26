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
from oilmill.tests.adm3_helpers import bottle_run, can, deposit, request
from oilmill.tests.factories import UserFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.sian_helpers import producer, setup_time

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
