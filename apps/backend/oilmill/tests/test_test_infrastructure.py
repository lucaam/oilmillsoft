"""The shared test infrastructure: conftest (the seeds after a flush, the fixtures), the factories'
numbers, lock_helpers.run_concurrently."""

import json
import re
import threading
import time
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache
from django.db import connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from oilmill import realtime
from oilmill.models import AdminPolicy, BottlingRun, Counter, Cultivar, DeliveryNote, UserProfile
from oilmill.services import bottling, delivery_notes, numbering, receipts
from oilmill.services.einvoicing import issue
from oilmill.tests import lock_helpers
from oilmill.tests.factories import (
    BottlingRunFactory,
    DeliveryNoteFactory,
    DeliveryReceiptFactory,
    EInvoiceFactory,
    NonConformityFactory,
)

R = UserProfile
ROME = ZoneInfo("Europe/Rome")


def _rows():
    """The rows as serialize_db_to_string writes them, the datetimes to the millisecond: its JSON
    keeps no more, so the seeds loaded back have no microseconds below it."""
    text = connection.creation.serialize_db_to_string()
    return json.loads(re.sub(r"(T\d\d:\d\d:\d\d)(?:\.(\d+))?Z", lambda m: f"{m[1]}.{(m[2] or '').ljust(3, '0')[:3]}Z", text))


# --- the seeds after a flush -------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_the_flush_of_a_transactional_test_gives_back_the_rows_of_the_migrations():
    seeded = _rows()
    assert {"oilmill.cultivar", "oilmill.regulatorythreshold", "oilmill.sianoperationcode"} <= {row["model"] for row in seeded}
    Cultivar.objects.create(name="Cultivar di passaggio")
    Cultivar.objects.filter(name="Coratina").delete()

    TransactionTestCase(methodName="__init__")._fixture_teardown()  # the teardown of every transactional test

    assert _rows() == seeded


# --- fixtures ---------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_role_clients_are_logged_in_as_new_users_of_their_role(superuser, admin, office, tablet, forklift, viewer):
    clients = {R.ROLE_SUPERUSER: superuser, R.ROLE_ADMIN: admin, R.ROLE_OFFICE: office, R.ROLE_TABLET: tablet,
               R.ROLE_FORKLIFT: forklift, R.ROLE_VIEWER: viewer}
    for role, client in clients.items():
        assert UserProfile.objects.get(user=client.user).role == role
        assert client.session["_auth_user_id"] == str(client.user.pk)
    assert len({client.user.pk for client in clients.values()}) == len(clients)


@pytest.mark.django_db
def test_login_without_a_role_gives_an_anonymous_client(login):
    client = login(None)
    assert client.user is None and "_auth_user_id" not in client.session
    assert client.get("/api/v1/weighings/").status_code == 403


@pytest.mark.django_db
def test_ws_events_holds_what_is_sent_after_the_commit(ws_events, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        realtime.publish_after_commit(("operations", "staff"), {"event": "queue.updated", "id": 7, "full_name": "Mario Rossi"})
        assert ws_events == []
    assert ws_events == [("operations", {"event": "queue.updated", "id": 7}), ("staff", {"event": "queue.updated", "id": 7})]


@pytest.mark.django_db
def test_broken_channel_layer_refuses_every_send_and_counts_the_attempts(broken_channel_layer,
                                                                         django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        realtime.publish_after_commit(("operations", "staff"), {"event": "queue.updated", "id": 7})
    assert broken_channel_layer == [(), ()]
    with pytest.raises(ConnectionError):
        realtime.send("operations", {"event": "queue.updated", "id": 7})
    assert len(broken_channel_layer) == 3


@pytest.fixture
def _cache_left_by_another_test():
    cache.set("left_by_another_test", 1)


def test_clean_cache_starts_from_an_empty_cache(_cache_left_by_another_test, clean_cache):
    assert cache.get("left_by_another_test") is None


@pytest.mark.django_db
def test_sian_time_fixes_the_clock_and_the_establishment_code(sian_time):
    assert sian_time == timezone.now() == datetime(2026, 11, 25, 10, 0, tzinfo=ROME)
    assert AdminPolicy.get_current().sian_establishment_code == "IT123"


# --- the factories' numbers ----------------------------------------------------------------------


@pytest.mark.django_db
def test_a_factory_note_and_the_service_never_give_the_same_number():
    first = DeliveryNoteFactory()
    allocated = delivery_notes.allocate_number(first.issued_on)
    DeliveryNote.objects.create(year=first.year, number=allocated, issued_on=first.issued_on, customer=first.customer,
                                issued_by=first.issued_by)  # as the service saves it
    last = DeliveryNoteFactory()
    assert (first.number, allocated, last.number) == (1, 2, 3)


@pytest.mark.django_db
def test_the_lot_of_the_factory_takes_its_year_and_number_from_the_day_it_is_made(sian_time):
    run = BottlingRunFactory()
    assert (run.lot_year, run.lot_number, run.lot_code) == (2026, 1, "L26-0001")
    assert numbering.allocate(bottling.lot_key(2026), floor=0) == 2
    later = BottlingRunFactory(performed_at=datetime(2027, 1, 2, 9, 0, tzinfo=ROME))
    assert (later.lot_year, later.lot_number, later.lot_code) == (2027, 1, "L27-0001")
    assert BottlingRun.objects.count() == 2


@pytest.mark.django_db
def test_the_receipts_the_invoices_and_the_non_conformities_of_the_factories_advance_their_counters():
    receipt, invoice, nc = DeliveryReceiptFactory(), EInvoiceFactory(generated=True), NonConformityFactory()
    assert (receipt.number, invoice.number, nc.year, nc.number) == (1, 1, 2026, 1)
    assert Counter.objects.get(key=receipts.receipt_key(receipt.campaign)).value == 1
    assert Counter.objects.get(key=issue.series_key(invoice.series, invoice.year)).value == 1
    assert Counter.objects.get(key="nonconformity:2026").value == 1


# --- run_concurrently ----------------------------------------------------------------------------


@pytest.mark.django_db
def test_run_concurrently_starts_the_calls_together_each_on_its_own_connection():
    together = threading.Barrier(3, timeout=10)  # passes only while the three calls run at once

    def call(index):
        if index == 2:
            raise ValueError("la terza chiamata")
        together.wait()
        return lock_helpers.backend_pid()

    answers, errors = lock_helpers.run_concurrently(4, call)
    assert answers[2] is None and len({answers[0], answers[1], answers[3]}) == 3
    assert lock_helpers.backend_pid() not in answers
    assert [(index, str(exc)) for index, exc in errors] == [(2, "la terza chiamata")]


# --- interleave ----------------------------------------------------------------------------------


def _two_rows():
    return Cultivar.objects.create(name="Riga del leader"), Cultivar.objects.create(name="Riga del follower")


def _locking(rows):
    """A module stand-in whose ``lock`` is the lock point: ``lock(*rows)`` holds them FOR UPDATE, by id."""

    class Points:
        @staticmethod
        def lock(*locked):
            list(Cultivar.objects.select_for_update().filter(pk__in=[row.pk for row in locked]).order_by("id"))

    def step(*locked):
        def call():
            with transaction.atomic():
                for row in locked:
                    Points.lock(row)

        return call

    return Points, step


@pytest.mark.django_db(transaction=True)
def test_interleave_sees_a_follower_waiting_at_its_first_lock(monkeypatch):
    leader_row, _follower_row = rows = _two_rows()
    points, step = _locking(rows)
    result = lock_helpers.interleave(monkeypatch, ("leader", step(leader_row), [(points, "lock")]),
                                     ("follower", step(leader_row), [(points, "lock")]))
    assert result == {"outcomes": {"leader": "ok", "follower": "ok"}, "errors": [], "overlap": "follower_waiting"}


@pytest.mark.django_db(transaction=True)
def test_interleave_sees_both_locked_when_the_follower_waits_only_at_its_next_lock(monkeypatch):
    """The follower takes its own row, then waits for the leader's, while the leader reads the lock
    manager: it held its first lock together with the leader's."""
    leader_row, follower_row = rows = _two_rows()
    points, step = _locking(rows)
    asked, real_is_blocked = threading.Event(), lock_helpers.is_blocked

    def is_blocked_once_the_follower_waits(pid):
        asked.set()  # the leader found no first lock of the follower yet: now the follower goes on
        for _attempt in range(2000):
            if real_is_blocked(pid):
                return True
            time.sleep(0.005)
        raise AssertionError("the follower never waited for the leader's row")

    def follower():
        assert asked.wait(10)
        step(follower_row, leader_row)()

    monkeypatch.setattr(lock_helpers, "is_blocked", is_blocked_once_the_follower_waits)
    result = lock_helpers.interleave(monkeypatch, ("leader", step(leader_row), [(points, "lock")]),
                                     ("follower", follower, [(points, "lock")]))
    assert result == {"outcomes": {"leader": "ok", "follower": "ok"}, "errors": [], "overlap": "both_locked"}
