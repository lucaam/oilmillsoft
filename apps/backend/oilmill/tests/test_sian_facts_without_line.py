"""The facts of the system with no line to record from (docs/specs/sian-fatti-senza-riga.md §5): the list, its
filters and permissions, the manual entry and the draft of one fact from it, the query budget. Time fixed on
25/11/2026 10:00 Europe/Rome; kg and litres as strings."""

import uuid
from datetime import datetime

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from oilmill.models import AdminPolicy, AuditEvent, SianOperation
from oilmill.services import bottling, finished_goods, stock
from oilmill.services.sian import SianError, register, review
from oilmill.tests.factories import UserFactory
from oilmill.tests.label_helpers import mill_lot, mill_oil
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.sian_helpers import (
    ROLES,
    ROME,
    TODAY,
    D,
    batch_line,
    complete,
    deposit,
    line,
    login,
    mark_sent,
    post,
    producer,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
FACTS = "/api/v1/sian/facts-without-line/"
OPS = "/api/v1/sian/operations/"
MANUAL = "/api/v1/sian/operations/manual/"
REBUILD = "/api/v1/sian/operations/rebuild/"
STAFF = ("superuser", "admin", "office")
ADMINS = ("superuser", "admin")
REASON = "Registrata sul portale durante il guasto"


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


def _milling(**options):
    """A partita milled, its T0A draft written by the hook: ``(batch, key)``."""
    _ticket, batch = complete(**options)
    return batch, f"batch:{batch.id}:T0A"


def _without_lines(key):
    SianOperation.objects.filter(source_key=key).delete()
    return key


def _cancelled_at_sian(key):
    """The registration of ``key`` accepted, then its cancellation accepted."""
    sent = mark_sent(line(key))
    cancel = register._new_line(None, actor=None, revision=1, action="cancel", corrects=sent, base=sent)
    cancel.save()
    mark_sent(cancel, number="2026/000002")
    return key


def _listed(client, **params):
    response = client.get(FACTS, params)
    assert response.status_code == 200, response.content
    return response.json()


def _reasons(client, **params):
    return {row["source_key"]: row["reason"] for row in _listed(client, page_size=200, **params)["results"]}


# --- 1. what the list holds ------------------------------------------------------------------------------


def test_each_case_is_listed_with_its_reason_and_nothing_else(client):
    admin = UserFactory(role="admin")
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=datetime(2026, 11, 1).date())
    _batch, never = _milling()
    _without_lines(never)
    _batch, discarded = _milling()
    review.discard(line(discarded).id, reason="Bozza scritta per errore dall'ufficio", actor=admin)
    _batch, rejected = _milling()
    mark_sent(line(rejected), status="rejected", number="")
    _batch, cancelled = _milling()
    _cancelled_at_sian(cancelled)
    # not listed: an open line, a registration sent, a fact before the start of the register, a manual line, a
    # transfer's declassification with nothing to declassify
    _batch, open_line = _milling()
    _batch, sent = _milling()
    mark_sent(line(sent))
    _batch, before_start = _milling(when=datetime(2026, 10, 20, 10, 0, tzinfo=ROME))
    _without_lines(before_start)
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    manual = review.record_manual({"code": "O0", "operation_date": TODAY.isoformat(), "sian_operation_number": "2026/7",
                                   "reason": REASON, "tank_id": mill_oil("50.00", tank(sian_code="S7"), category="pending").id,
                                   "oil_kg": "10.00", "category": "pending", "category_end": "evo"}, actor=admin)
    movement = _transfer(admin)
    assert register.sources.spec_for(f"declass:{movement.id}:src") is None
    login(client, "office")
    assert _reasons(client) == {never: "none", discarded: "discarded", rejected: "rejected", cancelled: "cancelled_at_sian"}
    assert manual.source_key not in _reasons(client)
    assert _reasons(client, since="2026-10-01") == {never: "none", discarded: "discarded", rejected: "rejected",
                                                    cancelled: "cancelled_at_sian"}


@pytest.mark.parametrize(("four_eyes", "expected"), [
    ({}, {"none": False, "discarded": False, "rejected": False, "cancelled_at_sian": False}),
    # a revision of a line the SIAN holds: only the fact whose registration was sent, then cancelled
    ({"sian_rettifica_four_eyes": True}, {"none": False, "discarded": False, "rejected": False, "cancelled_at_sian": True}),
    ({"sian_four_eyes": True}, {"none": True, "discarded": True, "rejected": True, "cancelled_at_sian": True}),
])
def test_each_fact_says_whether_its_entry_by_hand_waits_for_a_second_user_as_the_entry_then_does(client, four_eyes, expected):
    admin = UserFactory(role="admin")
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=False, sian_rettifica_four_eyes=False)
    facts = {"none": _without_lines(_milling()[1])}
    _batch, facts["discarded"] = _milling()
    review.discard(line(facts["discarded"]).id, reason="Bozza scritta per errore dall'ufficio", actor=admin)
    _batch, facts["rejected"] = _milling()
    mark_sent(line(facts["rejected"]), status="rejected", number="")
    facts["cancelled_at_sian"] = _cancelled_at_sian(_milling()[1])
    AdminPolicy.objects.filter(pk=1).update(**four_eyes)
    login(client, "admin")
    rows = {row["source_key"]: row["four_eyes_required"] for row in _listed(client, page_size=200)["results"]}
    assert {reason: rows[key] for reason, key in facts.items()} == expected
    for number, (reason, key) in enumerate(facts.items(), start=1):
        response = post(client, MANUAL, {"source_key": key, "sian_operation_number": f"2026/00070{number}",
                                         "operation_date": TODAY.isoformat(), "reason": REASON})
        assert response.status_code == 201, response.content
        assert response.json()["status"] == ("awaiting_second" if expected[reason] else "accepted"), reason


def _transfer(actor):
    """10 kg of a customer's oil moved into an empty tank: its T12, no declassification."""
    source, customer = tank(), producer()
    deposit(source, customer=customer, kg="100.00", actor=actor)
    movements, _warnings = stock.transfer(from_tank=source, to_tank=tank(), owner=customer, kg=D("10.00"),
                                          reason="Travaso nella botte vuota", actor=actor)
    return movements[0]


def test_a_declassification_discarded_is_listed_though_its_transfer_has_a_line(client):
    admin = UserFactory(role="admin")
    source, dop_tank, customer, dop_owner = tank(), tank(), producer(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(dop_tank, customer=dop_owner, kg="50.00", actor=admin,
            weighing_fields={"certification": "dop", "certification_name": "Terra di Bari"})
    movements, _warnings = stock.transfer(from_tank=source, to_tank=dop_tank, owner=customer, kg=D("10.00"),
                                          reason="Travaso nella botte del DOP", actor=admin, acknowledge=["tank_mixed_origin"])
    key = f"declass:{movements[0].id}:dst:{dop_owner.id}"
    assert line(f"movement:{movements[0].id}").status == "draft"  # the transfer has its line
    review.discard(line(key).id, reason="Declassamento da rifare sul portale", actor=admin)
    assert _reasons(login(client, "office"), kind="declass") == {key: "discarded"}


def test_the_list_starts_with_the_current_campaign_and_filters_by_period_kind_reason_and_text(client):
    _batch, june = _milling(when=datetime(2026, 6, 20, 10, 0, tzinfo=ROME))  # the campaign 2025/26
    _without_lines(june)
    customer = producer()
    _batch, november = _milling(customer=customer)
    _without_lines(november)
    _batch, rejected = _milling()
    mark_sent(line(rejected), status="rejected", number="")
    run, _warnings, _fmt = mill_lot()
    lot = _without_lines(f"run:{run.id}")
    login(client, "office")
    assert set(_reasons(client)) == {november, rejected, lot}
    assert set(_reasons(client, since="2026-06-01", until="2026-06-30")) == {june}
    assert set(_reasons(client, kind="run")) == {lot}
    assert set(_reasons(client, kind="batch,run", reason="none")) == {november, lot}
    assert set(_reasons(client, q=run.lot_code.lower())) == {lot}
    assert set(_reasons(client, q=customer.customer_number)) == {november}


def test_a_fact_in_words_is_the_source_of_the_line_it_makes(client):
    _batch, milling = _milling()
    run, _warnings, _fmt = mill_lot()
    movement = _transfer(UserFactory(role="admin"))
    keys = [_without_lines(milling), _without_lines(f"run:{run.id}"), _without_lines(f"movement:{movement.id}")]
    login(client, "admin")
    listed = {row["source_key"]: row for row in _listed(client, page_size=200)["results"]}
    assert set(listed) == set(keys)
    assert listed[keys[1]]["source"] == {"kind": "run", "bottling_run_id": run.id, "lot_code": run.lot_code, "order_id": None,
                                         "labelling": False}
    assert (listed[keys[1]]["code"], listed[keys[1]]["oil_liters"], listed[keys[1]]["lot"]["lot_code"]) == ("L", "90.00", run.lot_code)
    assert post(client, REBUILD).status_code == 202
    for key in keys:
        detail = client.get(f"{OPS}{line(key).id}/").json()
        assert listed[key]["source"] == detail["source"], key
        assert (listed[key]["customer"], listed[key]["tank"], listed[key]["oil_kg"]) == (
            detail["customer"], detail["tank"], detail["oil_kg"]), key


# --- 3. and 4. the actions ----------------------------------------------------------------------------------


def test_registered_by_hand_from_the_list_the_fact_leaves_it_and_the_activity_keeps_the_reason(client):
    _batch, key = _milling()
    _without_lines(key)
    login(client, "admin")
    response = post(client, MANUAL, {"source_key": key, "sian_operation_number": "2026/000123", "operation_date": TODAY.isoformat(),
                                     "reason": REASON})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["status"], body["manual_entry"], body["sian_operation_number"]) == ("accepted", True, "2026/000123")
    assert key not in _reasons(client)
    event = AuditEvent.objects.get(event_type="sian.manual_recorded")
    assert (event.actor_id, event.payload["source_key"], event.payload["reason"]) == (client.user.id, key, REASON)


def test_the_draft_of_one_fact_is_created_once_and_no_other_fact_gets_one(client):
    _batch, key = _milling()
    _batch, other = _milling()
    _without_lines(key)
    _without_lines(other)
    login(client, "admin")
    first = post(client, REBUILD, {"source_key": key})
    assert first.status_code == 202, first.content
    assert {name: first.json()[name] for name in ("created", "existing", "skipped")} == {"created": 1, "existing": 0, "skipped": 0}
    assert (line(key).status, line(key).revision) == ("draft", 0)
    assert not SianOperation.objects.filter(source_key=other).exists()
    again = post(client, REBUILD, {"source_key": key})
    assert {name: again.json()[name] for name in ("created", "existing", "skipped")} == {"created": 0, "existing": 1, "skipped": 0}
    assert SianOperation.objects.filter(source_key=key).count() == 1
    events = AuditEvent.objects.filter(event_type="sian.rebuilt").order_by("id")
    assert [(event.payload["source_key"], event.payload["created"]) for event in events] == [(key, 1), (key, 0)]


def test_the_draft_of_a_fact_cancelled_at_the_sian_registers_it_again_and_a_discarded_one_gets_none(client):
    admin = UserFactory(role="admin")
    _batch, cancelled = _milling()
    _cancelled_at_sian(cancelled)
    _batch, discarded = _milling()
    review.discard(line(discarded).id, reason="Bozza scritta per errore dall'ufficio", actor=admin)
    login(client, "admin")
    assert post(client, REBUILD, {"source_key": cancelled}).json()["created"] == 1
    again = line(cancelled)
    assert (again.revision, again.action, again.status) == (2, "insert", "draft")
    assert post(client, REBUILD, {"source_key": discarded}).json()["created"] == 0
    assert line(discarded).status == "cancelled"
    # a rejected line is corrected or recorded by hand, never drafted again from the list
    _batch, rejected = _milling()
    mark_sent(line(rejected), status="rejected", number="")
    assert post(client, REBUILD, {"source_key": rejected}).json()["created"] == 0
    assert SianOperation.objects.filter(source_key=rejected).count() == 1
    assert _reasons(client) == {discarded: "discarded", rejected: "rejected"}


@pytest.mark.parametrize(("body", "code"), [
    ({"source_key": "batch:abc:T0A"}, "invalid_source_key"),
    ({"source_key": f"manual:{uuid.uuid4().hex}"}, "invalid_source_key"),
    ({"source_key": 12}, "invalid_source_key"),
    ({"source_key": "run:1", "since": "2026-11-01"}, "invalid_value"),
])
def test_the_draft_of_one_fact_refuses_a_key_that_names_none(client, body, code):
    login(client, "admin")
    response = post(client, REBUILD, body)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not SianOperation.objects.exists()
    assert not AuditEvent.objects.filter(event_type="sian.rebuilt").exists()


def test_the_draft_of_a_fact_gone_is_skipped(client):
    login(client, "admin")
    response = post(client, REBUILD, {"source_key": "run:999999"})
    assert (response.status_code, response.json()["skipped"], response.json()["created"]) == (202, 1, 0)


@pytest.mark.parametrize(("params", "code", "field"), [
    ({"since": "2026-13-01"}, "invalid_date", "since"),
    ({"since": "2026-11-10", "until": "2026-11-01"}, "invalid_filters", "until"),
    ({"kind": "batch,manual"}, "invalid_filters", "kind"),
    ({"reason": "open"}, "invalid_filters", "reason"),
    ({"q": "x" * 61}, "invalid_filters", "q"),
])
def test_the_list_refuses_a_wrong_filter(client, params, code, field):
    login(client, "office")
    response = client.get(FACTS, params)
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, code, field)


# --- 5. who sees and who acts ---------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_the_list_is_read_by_the_staff_only(client, role):
    _batch, key = _milling()
    _without_lines(key)
    login(client, role)
    response = client.get(FACTS)
    assert response.status_code == (200 if role in STAFF else 403), (role, response.status_code)
    if role in STAFF:
        assert [row["source_key"] for row in response.json()["results"]] == [key]


def test_the_list_is_not_anonymous(client):
    assert client.get(FACTS).status_code == 403


@pytest.mark.parametrize(("confirm_roles", "expected"), [("admins", 403), ("staff", 201)])
def test_the_office_records_by_hand_only_when_the_policy_lets_it_confirm(client, confirm_roles, expected):
    AdminPolicy.objects.filter(pk=1).update(sian_confirm_roles=confirm_roles)
    _batch, key = _milling()
    _without_lines(key)
    login(client, "office")
    response = post(client, MANUAL, {"source_key": key, "sian_operation_number": "2026/000123", "operation_date": TODAY.isoformat(),
                                     "reason": REASON})
    assert response.status_code == expected, response.content
    assert SianOperation.objects.filter(source_key=key).exists() == (expected == 201)


@pytest.mark.parametrize("role", ROLES)
def test_only_the_administrators_create_the_draft_of_a_fact(client, role):
    _batch, key = _milling()
    _without_lines(key)
    login(client, role)
    response = post(client, REBUILD, {"source_key": key})
    assert response.status_code == (202 if role in ADMINS else 403), (role, response.status_code)
    assert SianOperation.objects.filter(source_key=key).exists() == (role in ADMINS)


# --- the query budget -----------------------------------------------------------------------------------------


# the facts of the period, the one query of their lines, the millings and the transfers of the candidates, then the
# fact of the page read and rendered, with the lines of the page's facts (the four eyes of their entry by hand)
QUERY_BUDGET = 36


def _queries(client):
    with CaptureQueriesContext(connection) as captured:
        body = _listed(client)
    return len(captured), body["count"]


def test_the_millings_with_their_lines_cost_no_query_and_never_reach_their_fact(client, django_assert_max_num_queries, monkeypatch):
    _batch, key = _milling()
    _without_lines(key)
    _milling()
    login(client, "office")
    read = []
    original = register.sources.spec_for
    monkeypatch.setattr(register.sources, "spec_for", lambda source_key, **kwargs: read.append(source_key) or original(source_key, **kwargs))
    few, count = _queries(client)
    assert (count, read) == (1, [key])
    for _ in range(12):
        _milling()
    read.clear()
    many, count = _queries(client)
    assert (count, read) == (1, [key])
    assert many == few
    with django_assert_max_num_queries(QUERY_BUDGET):
        _listed(client)


def test_the_facts_without_a_line_are_read_for_the_page_only(client, monkeypatch):
    keys = [_without_lines(_milling()[1])]
    login(client, "office")
    read = []
    original = register.sources.spec_for
    monkeypatch.setattr(register.sources, "spec_for", lambda source_key, **kwargs: read.append(source_key) or original(source_key, **kwargs))

    def page():
        read.clear()
        with CaptureQueriesContext(connection) as captured:
            response = client.get(FACTS, {"page_size": 1})
        assert response.status_code == 200, response.content
        return len(captured), response.json()["count"], [row["source_key"] for row in response.json()["results"]]

    few, count, rows = page()
    assert (count, rows, read) == (1, keys, keys)
    keys.extend(_without_lines(_milling()[1]) for _ in range(5))
    many, count, rows = page()
    assert (count, rows, read) == (6, keys[:1], keys[:1])
    assert many == few


# --- 7. two entries by hand of the same fact ----------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize(("fact", "refusal"), [("t0a", "concurrent_change"), ("t0b", "already_sent")])
def test_two_entries_by_hand_of_the_same_fact_leave_one_line_and_a_409(monkeypatch, fact, refusal):
    setup_time(monkeypatch)
    if fact == "t0a":  # no tank: the two meet on the key's unique index
        _batch, key = _milling()
    else:  # a tank: the second waits for it, then finds the fact registered
        storage = tank()
        _ticket, batch = deposit(storage, customer=producer())
        key = batch_line(batch, "T0B").source_key
    _without_lines(key)
    first, second = UserFactory(role="admin"), UserFactory(role="admin")

    def record(actor, number):
        return lambda: review.record_manual({"source_key": key, "sian_operation_number": number, "operation_date": TODAY.isoformat(),
                                             "reason": REASON}, actor=actor)

    points = [(stock, "lock_tanks"), (register, "lock_key")]
    result = interleave(monkeypatch, ("first", record(first, "2026/1"), points), ("second", record(second, "2026/2"), points),
                        refusals=(SianError,))
    assert result["errors"] == []
    assert sorted(result["outcomes"].values()) == sorted(["ok", refusal])
    assert SianOperation.objects.filter(source_key=key).count() == 1


@pytest.mark.django_db(transaction=True)
def test_the_draft_of_a_lot_racing_its_reversal_never_deadlocks_nor_leaves_a_draft_of_a_lot_gone(monkeypatch):
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    run, _warnings, _fmt = mill_lot(actor=admin)
    key = _without_lines(f"run:{run.id}")
    reverse = ("reverse", lambda: bottling.reverse_run(run.id, reason="Lotto registrato due volte", actor=admin), [(stock, "lock_tanks")])
    draft = ("draft", lambda: register.rebuild(actor=admin, source_key=key), [(stock, "lock_tanks"), (register, "lock_key")])
    result = interleave(monkeypatch, reverse, draft, refusals=(SianError,))
    assert (result["errors"], result["outcomes"], result["overlap"]) == ([], {"reverse": "ok", "draft": "ok"}, "follower_waiting")
    assert not SianOperation.objects.filter(source_key=key).exclude(status="cancelled").exists()


def test_a_gift_of_a_lot_has_no_tank_and_is_listed_in_litres(client):
    run, _warnings, fmt = mill_lot()
    gift, _warnings = finished_goods.record_movement(run, fmt, kind="gift", units=2, occurred_at=None, actor=UserFactory(role="office"))
    key = _without_lines(f"fg_movement:{gift.id}")
    login(client, "office")
    (row,) = [row for row in _listed(client)["results"] if row["source_key"] == key]
    assert {name: row[name] for name in ("kind", "reason", "occurred_at", "code", "tank", "oil_kg", "oil_liters", "actions")} == {
        "kind": "fg_movement", "reason": "none", "occurred_at": "2026-11-25", "code": "S6", "tank": None, "oil_kg": None,
        "oil_liters": "1.50", "actions": ["manual", "rebuild"]}
