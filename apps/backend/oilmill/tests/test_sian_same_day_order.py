"""An exit and a classification of the same oil on the same day: the register in the order of the facts (DM 23/12/2013
art. 5 c. 4; docs/specs/limiti-novembre-pareri.md §2, AC2.1-AC2.7). Time fixed on 25/11/2026 Europe/Rome: the T0B of
1,000 kg «in attesa» of C in B1 of 23/11, a T6 of 400 kg on 25/11 at 10:00; kg compared as strings."""

import csv
import io
import json
import zipfile
from datetime import datetime
from types import SimpleNamespace

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, BottlingRun, OilClassification, SianOperation
from oilmill.services import stock
from oilmill.services.sian import (
    CONFIRMED,
    OPEN_STATUSES,
    SENT_STATUSES,
    SianError,
    bodies,
    checks,
    classifications,
    ledger,
    register,
    review,
    sources,
    submissions,
)
from oilmill.tests.bottling_helpers import bottle, bottle_run, request
from oilmill.tests.factories import UserFactory
from oilmill.tests.sian_helpers import (
    NOW,
    ROLES,
    ROME,
    D,
    batch_line,
    deposit,
    line,
    login,
    mark_sent,
    producer,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
URL = "/api/v1/sian/classifications/"
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}
# every warning acknowledged: what these tests read are the blocks and the register
ACK = [code for code, (severity, _fixed) in checks.CHECKS.items() if severity != checks.BLOCK]
END_OF_25 = datetime(2026, 11, 25, 23, 59, 59, 999999, tzinfo=ROME)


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
    loaded = _at(monkeypatch, 10, day=23)
    _ticket, batch = deposit(b1, customer=customer, kg="1000.00", actor=admin, when=loaded)
    _at(monkeypatch, 10)
    withdrawal, _warnings = stock.withdraw(customer=customer, tank=b1, kg=D("400.00"), actor=admin)
    return SimpleNamespace(monkeypatch=monkeypatch, admin=admin, tank=b1, customer=customer, t0b=batch_line(batch, "T0B"),
                           t6_key=sources.movement_key(withdrawal.id), withdrawal=withdrawal)


def _body(oil, **body):
    return {"tank_id": oil.tank.id, "customer_id": oil.customer.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS, **body}


def _classify(oil, **body):
    return classifications.record(_body(oil, **body), actor=oil.admin)


def _confirm(operations, actor):
    rows, _status = review.confirm([operation.id for operation in operations], actor=actor, acknowledge=ACK)
    return {row["id"]: row for row in rows}


def _register(oil) -> dict:
    """``{category: kg}`` of C in B1 in the register of the lines confirmed or sent."""
    rows = ledger.candidate_rows([oil.tank.id], statuses=SENT_STATUSES + (CONFIRMED, "awaiting_second"))
    simulation = ledger.Simulation(ledger.base_stock([oil.tank.id], AdminPolicy.get_current())).run(ledger.effective(rows))
    return {category: str(kg) for category, kg in simulation.present(oil.tank.id, oil.customer.id).items()}


def _file_codes(operations, actor) -> list:
    """The codes of the lines in the order of the file of their export."""
    submission = submissions.export([operation.id for operation in operations], actor=actor)
    with zipfile.ZipFile(io.BytesIO(bytes(submission.content))) as archive:
        rows = list(csv.DictReader(io.StringIO(archive.read("operazioni.csv").decode("utf-8-sig")), delimiter=";"))
    codes = dict(SianOperation.objects.filter(pk__in=[int(row["id_riga"]) for row in rows]).values_list("id", "code__code"))
    # the submission's detail lists its lines as the file does
    assert bodies.submission_body(submission, detail=True)["operation_ids"] == [int(row["id_riga"]) for row in rows]
    return [codes[int(row["id_riga"])] for row in rows]


# --- AC2.1: the exit before the classification ----------------------------------------------------------------------


def test_an_exit_before_the_classification_leaves_in_attesa_and_the_t10_classifies_the_rest(oil):
    moment = _at(oil.monkeypatch, 17)
    item = _classify(oil)
    t6, t10 = line(oil.t6_key), line(sources.classification_key(item.id))
    assert (item.classified_at, str(item.kg)) == (moment, "600.00")
    assert t6.category == "pending"
    assert (t10.code.code, str(t10.oil_kg), t10.category, t10.category_end, t10.fact_at) == ("T10", "600.00", "pending", "evo",
                                                                                              moment)
    assert t6.fact_at == NOW


@pytest.mark.parametrize("order", [("t6", "t10"), ("t10", "t6")])
def test_in_either_order_of_confirmation_the_register_ends_with_the_oil_c_has_and_the_file_has_the_t6_first(oil, order):
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    lines = {"t6": line(oil.t6_key), "t10": line(sources.classification_key(item.id))}
    assert _confirm([oil.t0b], oil.admin)[oil.t0b.id]["outcome"] == "confirmed"
    for name in order:
        assert _confirm([lines[name]], oil.admin)[lines[name].id]["outcome"] == "confirmed", name
    assert _register(oil) == {"evo": "600.00"}
    assert _file_codes([oil.t0b, *lines.values()], oil.admin) == ["T0B", "T6", "T10"]


# --- AC2.2: the classification before the exit ----------------------------------------------------------------------


def _classified_at_nine(oil):
    _at(oil.monkeypatch, 11)
    return _classify(oil, classified_at="2026-11-25T09:00:00")


def test_a_classification_before_the_exit_classifies_all_the_oil_and_the_exit_leaves_extra_vergine(oil):
    # the T6 confirmed first, «in attesa», before the classification was recorded: it keeps its number
    assert {row["outcome"] for row in _confirm([oil.t0b, line(oil.t6_key)], oil.admin).values()} == {"confirmed"}
    first_seq = line(oil.t6_key).registration_seq
    item = _classified_at_nine(oil)
    assert (item.classified_at, str(item.kg)) == (datetime(2026, 11, 25, 9, 0, tzinfo=ROME), "1000.00")
    t6, t10 = line(oil.t6_key), line(sources.classification_key(item.id))
    assert (t6.category, t6.status, t6.registration_seq) == ("evo", "draft", first_seq)
    outcomes = _confirm([t10, t6], oil.admin)
    assert {outcome["outcome"] for outcome in outcomes.values()} == {"confirmed"}
    assert outcomes[t6.id]["registration_seq"] < outcomes[t10.id]["registration_seq"]
    assert _register(oil) == {"evo": "600.00"}
    # the file follows the facts: the T10 first, though the T6 has the lower number
    assert _file_codes([oil.t0b, t6, t10], oil.admin) == ["T0B", "T10", "T6"]


def test_the_lines_confirmed_together_take_their_numbers_in_the_order_of_the_register(oil):
    item = _classified_at_nine(oil)
    _confirm([oil.t0b], oil.admin)
    t6, t10 = line(oil.t6_key), line(sources.classification_key(item.id))
    assert t6.id < t10.id
    outcomes = _confirm([t6, t10], oil.admin)
    assert outcomes[t10.id]["registration_seq"] < outcomes[t6.id]["registration_seq"]


def test_the_t6_confirmed_alone_before_the_t10_of_a_classification_before_it_is_refused(oil):
    _classified_at_nine(oil)
    _confirm([oil.t0b], oil.admin)
    refused = _confirm([line(oil.t6_key)], oil.admin)[line(oil.t6_key).id]
    assert refused["outcome"] == "check_failed"
    (consistent,) = [result for result in refused["checks"] if result["code"] == "category_consistent"]
    assert (consistent["problems"], consistent["expected"]) == (["not_in_stock"], ["pending"])


def test_a_t10_before_a_t6_of_its_day_already_sent_warns_of_the_chronological_order(oil):
    for key in (oil.t0b.source_key, oil.t6_key):
        mark_sent(line(key))
    item = _classified_at_nine(oil)
    t10 = line(sources.classification_key(item.id))
    results = {result["code"]: result for result in checks.run([t10], policy=AdminPolicy.get_current())[t10.id]}
    assert (results["chronological_order"]["passed"], results["chronological_order"]["severity"],
            results["chronological_order"].get("count")) == (False, "warn", 1)


# --- AC2.3: a past day with exits -----------------------------------------------------------------------------------


def test_a_classification_of_a_past_day_with_exits_asks_where_it_stands_and_writes_nothing(oil):
    _at(oil.monkeypatch, 10, day=27)
    with pytest.raises(SianError) as refused:
        _classify(oil, classified_on="2026-11-25")
    assert (refused.value.status, refused.value.code) == (409, "classification_time_required")
    assert refused.value.extra["exits"] == [{"movement_id": oil.withdrawal.id, "code": "T6", "moment": "2026-11-25T10:00:00+01:00",
                                             "kg": "400.00"}]
    assert not OilClassification.objects.exists()
    assert not SianOperation.objects.filter(source_key__startswith="classification:").exists()
    assert not AuditEvent.objects.filter(event_type="sian.classification_recorded").exists()
    assert line(oil.t6_key).category == "pending"


def test_the_409_of_a_past_day_with_exits_names_them_over_the_api(client, oil):
    _at(oil.monkeypatch, 10, day=27)
    client.force_login(oil.admin)
    response = client.post(URL, json.dumps(_body(oil, classified_on="2026-11-25")), content_type="application/json")
    assert response.status_code == 409, response.content
    body = response.json()
    assert (body["code"], body["customer_id"], body["tank_id"]) == ("classification_time_required", oil.customer.id, oil.tank.id)
    assert [(item["code"], item["moment"], item["kg"]) for item in body["exits"]] == [("T6", "2026-11-25T10:00:00+01:00", "400.00")]
    assert not OilClassification.objects.exists()


@pytest.mark.parametrize(("when", "moment", "kg", "t6"), [
    ({"classified_at": "2026-11-25T09:00"}, datetime(2026, 11, 25, 9, 0, tzinfo=ROME), "1000.00", "evo"),
    ({"classified_on": "2026-11-25", "order_in_day": "before_exits"}, datetime(2026, 11, 25, 9, 59, 59, tzinfo=ROME), "1000.00", "evo"),
    ({"classified_on": "2026-11-25", "order_in_day": "after_exits"}, END_OF_25, "600.00", "pending"),
])
def test_the_time_or_the_order_among_the_exits_places_a_classification_of_a_past_day(oil, when, moment, kg, t6):
    _at(oil.monkeypatch, 10, day=27)
    item = _classify(oil, **when)
    assert (item.classified_on.isoformat(), item.classified_at, str(item.kg)) == ("2026-11-25", moment, kg)
    assert line(oil.t6_key).category == t6
    assert str(line(sources.classification_key(item.id)).oil_kg) == kg


def test_before_the_exits_is_refused_when_the_first_exit_is_at_the_start_of_the_day(oil):
    stock.withdraw(customer=oil.customer, tank=oil.tank, kg=D("50.00"), occurred_on=datetime(2026, 11, 24, 0, 0, tzinfo=ROME),
                   reason="Ritiro registrato il giorno dopo", actor=oil.admin)
    with pytest.raises(SianError) as refused:
        _classify(oil, classified_on="2026-11-24", order_in_day="before_exits")
    assert (refused.value.status, refused.value.code, refused.value.extra["field"]) == (400, "invalid_value", "order_in_day")
    assert not OilClassification.objects.exists()
    # the time, or after the exits, still place it
    assert _classify(oil, classified_on="2026-11-24", order_in_day="after_exits").classified_at == datetime(
        2026, 11, 24, 23, 59, 59, 999999, tzinfo=ROME)


def test_the_classification_body_gives_its_moment(client, oil):
    _at(oil.monkeypatch, 10, day=27)
    client.force_login(oil.admin)
    response = client.post(URL, json.dumps(_body(oil, classified_at="2026-11-25T09:00:00+01:00")), content_type="application/json")
    assert response.status_code == 201, response.content
    assert (response.json()["classified_on"], response.json()["classified_at"], response.json()["kg"]) == (
        "2026-11-25", "2026-11-25T09:00:00+01:00", "1000.00")


@pytest.mark.parametrize(("when", "code", "field"), [
    ({"classified_at": "2026-11-25T09:00", "order_in_day": "after_exits"}, "invalid_value", "order_in_day"),
    ({"classified_on": "2026-11-25", "order_in_day": "at_noon"}, "invalid_value", "order_in_day"),
    ({"classified_on": "2026-11-24", "classified_at": "2026-11-25T09:00"}, "invalid_date", "classified_at"),
    ({"classified_at": "2026-11-27T10:05"}, "date_in_future", "classified_at"),
    ({"classified_at": "ieri alle nove"}, "invalid_date", "classified_at"),
    # a date alone is a day, not a moment: it would be midnight and skip the question on the exits
    ({"classified_at": "2026-11-25"}, "invalid_date", "classified_at"),
])
def test_a_wrong_time_of_the_classification_is_refused_and_writes_nothing(client, oil, when, code, field):
    _at(oil.monkeypatch, 10, day=27)
    client.force_login(oil.admin)
    response = client.post(URL, json.dumps(_body(oil, **when)), content_type="application/json")
    assert response.status_code == 400, response.content
    assert (response.json()["code"], response.json()["field"]) == (code, field)
    assert not OilClassification.objects.exists()


@pytest.mark.parametrize("role", ROLES)
def test_only_the_staff_records_a_classification_with_its_time(client, oil, role):
    _at(oil.monkeypatch, 10, day=27)
    login(client, role)
    response = client.post(URL, json.dumps(_body(oil, classified_at="2026-11-25T09:00")), content_type="application/json")
    assert response.status_code == (201 if role in ("superuser", "admin", "office") else 403), response.content
    assert OilClassification.objects.filter(classified_at=datetime(2026, 11, 25, 9, 0, tzinfo=ROME)).exists() == (
        role in ("superuser", "admin", "office"))


def test_the_classification_is_not_anonymous(client, oil):
    response = client.post(URL, json.dumps(_body(oil, classified_at="2026-11-25T09:00")), content_type="application/json")
    assert response.status_code in (401, 403), response.content
    assert not OilClassification.objects.exists()


# --- AC2.4: a past day without exits --------------------------------------------------------------------------------


def test_a_classification_of_a_past_day_without_exits_stands_at_its_end_with_the_kg_of_the_day(oil):
    item = _classify(oil, classified_on="2026-11-24")
    assert (item.classified_at, str(item.kg)) == (datetime(2026, 11, 24, 23, 59, 59, 999999, tzinfo=ROME), "1000.00")
    assert line(oil.t6_key).category == "evo"


# --- AC2.5: a TL before the classification --------------------------------------------------------------------------


def test_a_tl_before_the_classification_stays_in_attesa_and_the_lot_gets_its_own_t10_named_to_review(oil):
    _at(oil.monkeypatch, 11)
    order = request(oil.customer, [(bottle(), 10)])
    run, _warnings = bottle_run(order, oil.tank, "9.16", [(order.lines.get().format, 10)], category="pending",
                                acknowledge=["tl_unclassified"])
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    tl = line(sources.run_key(run.id))
    assert (tl.code.code, tl.category, tl.status in OPEN_STATUSES) == ("TL", "pending", True)
    assert BottlingRun.objects.get(pk=run.pk).category == "evo"  # scelta 50: the lot takes the category
    lot_t10 = line(sources.lot_classification_key(item.id, run.id))
    assert (lot_t10.code.code, lot_t10.status, str(lot_t10.oil_liters), lot_t10.oil_kg, lot_t10.category, lot_t10.category_end) == (
        "T10", "draft", "10.00", None, "pending", "evo")
    assert {"code": "lot_classification_drafted", "severity": "info", "run_ids": [run.id], "operation_ids": [lot_t10.id]} in (
        item.quality_warnings)
    assert "lots_register_pending" not in {warning["code"] for warning in item.quality_warnings}
    assert str(item.kg) == "590.84"  # the T6 and the TL before it
    assert classifications.body(item)["warnings"] == item.quality_warnings


def test_a_lot_bottled_after_a_classification_recorded_later_takes_its_category_and_no_lot_t10(oil):
    _at(oil.monkeypatch, 11)
    order = request(oil.customer, [(bottle(), 10)])
    run, _warnings = bottle_run(order, oil.tank, "9.16", [(order.lines.get().format, 10)], category="pending",
                                acknowledge=["tl_unclassified"])
    _at(oil.monkeypatch, 17)
    item = _classify(oil, classified_at="2026-11-25T09:00")
    assert line(sources.run_key(run.id)).category == "evo"
    assert sources.spec_for(sources.lot_classification_key(item.id, run.id)) is None
    assert "lot_classification_drafted" not in {warning["code"] for warning in item.quality_warnings}


# --- AC2.6: the reversal --------------------------------------------------------------------------------------------


def test_the_reversal_of_a_classification_before_the_exit_puts_the_draft_t6_back_in_attesa(oil):
    item = _classified_at_nine(oil)
    assert line(oil.t6_key).category == "evo"
    classifications.reverse(item.id, reason="Classificazione registrata per errore", actor=oil.admin)
    t6 = line(oil.t6_key)
    assert (t6.status, t6.category) == ("draft", "pending")
    assert line(sources.classification_key(item.id)).status == "cancelled"


# --- R2.5: only the drafts after the classification -----------------------------------------------------------------


def test_a_classification_recomputes_only_the_open_lines_after_its_moment(oil):
    # a draft before the classification holding a category the register would not give it now: left as it is
    SianOperation.objects.filter(source_key=oil.t6_key).update(category="virgin")
    _at(oil.monkeypatch, 17)
    _classify(oil)
    assert line(oil.t6_key).category == "virgin"
    _at(oil.monkeypatch, 17, 30)
    later = _classify(oil, category_to="virgin", reason="Perdita dei requisiti dell'extra vergine")  # a T11 after the first
    assert line(sources.classification_key(later.id)).code.code == "T11"
    assert line(oil.t6_key).category == "virgin"


def _backfill():
    import importlib

    from django.apps import apps as django_apps

    importlib.import_module("oilmill.migrations.0164_sian_operation_fact_at_data").forward(django_apps, None)


def test_the_lines_sent_before_the_moment_existed_get_it_from_their_fact_without_a_revision_nor_an_event(oil):
    item = _classified_at_nine(oil)
    t10_key = sources.classification_key(item.id)
    for key in (oil.t0b.source_key, t10_key):
        mark_sent(line(key))
    SianOperation.objects.update(fact_at=None)  # the lines as 0162 found them
    SianOperation.objects.filter(source_key=oil.t6_key).update(category="pending")
    register.sync_keys([oil.t6_key], actor=oil.admin)
    # a T10 sent without its moment stands at the end of its day: the T6 of 10:00 is read before it
    assert line(oil.t6_key).category == "pending"
    sent = {row["id"]: row for row in SianOperation.objects.filter(status="accepted").values()}
    events, count = AuditEvent.objects.count(), SianOperation.objects.count()
    _backfill()
    assert (AuditEvent.objects.count(), SianOperation.objects.count()) == (events, count)
    after = {row["id"]: row for row in SianOperation.objects.filter(pk__in=list(sent)).values()}
    assert {pk: row.pop("fact_at") for pk, row in after.items()} == {
        oil.t0b.id: datetime(2026, 11, 23, 10, 0, tzinfo=ROME), line(t10_key).id: datetime(2026, 11, 25, 9, 0, tzinfo=ROME)}
    assert after == {pk: {name: value for name, value in row.items() if name != "fact_at"} for pk, row in sent.items()}
    register.sync_keys([oil.t6_key], actor=oil.admin)
    t6, t10 = line(oil.t6_key), line(t10_key)
    assert t6.category == "evo"
    assert ledger.order_key(t10) < ledger.order_key(t6)


def test_a_sync_writes_the_moment_of_an_open_line_without_a_revision_nor_an_event(oil):
    SianOperation.objects.filter(source_key=oil.t6_key).update(fact_at=None)  # a draft written before the field
    events = AuditEvent.objects.count()
    register.sync_keys([oil.t6_key], actor=oil.admin)
    t6 = line(oil.t6_key)
    assert (t6.fact_at, t6.revision, t6.status) == (NOW, 0, "draft")
    assert AuditEvent.objects.count() == events


# --- AC2.7: nothing sent changes ------------------------------------------------------------------------------------


def test_a_line_sent_before_the_moment_existed_is_never_written_by_a_sync(oil):
    for key in (oil.t0b.source_key, oil.t6_key):
        mark_sent(line(key))
    SianOperation.objects.update(fact_at=None)  # as the migration leaves the lines sent before it
    before = {row["id"]: row for row in SianOperation.objects.values()}
    _at(oil.monkeypatch, 17)
    _classify(oil)
    register.rebuild(actor=oil.admin)
    register.sync_keys([oil.t0b.source_key, oil.t6_key], actor=oil.admin)
    assert {row["id"]: row for row in SianOperation.objects.filter(pk__in=list(before)).values()} == before
    assert not SianOperation.objects.filter(source_key__in=[oil.t0b.source_key, oil.t6_key], revision__gt=0).exists()


# --- the moment of a line: a line by hand, the list -----------------------------------------------------------------


def _manual_t10(oil, **fields):
    return review.record_manual_without_fact({
        "code": "T10", "operation_date": "2026-11-25", "sian_operation_number": "2026/T10-1",
        "reason": "Classificazione inserita sul portale", "tank_id": oil.tank.id, "customer_id": oil.customer.id, "oil_kg": "100.00",
        "category": "pending", "category_end": "evo", **fields}, actor=oil.admin)


@pytest.mark.parametrize(("day", "moment"), [("2026-11-25", NOW), ("2026-11-24", datetime(2026, 11, 24, 23, 59, 59, 999999, tzinfo=ROME))])
def test_a_line_by_hand_without_a_fact_stands_at_its_recording_within_its_day(oil, day, moment):
    mark_sent(oil.t0b)
    assert _manual_t10(oil, operation_date=day).fact_at == moment


def test_a_classification_by_hand_of_a_past_day_with_exits_asks_where_it_stands_and_writes_nothing(oil):
    mark_sent(oil.t0b)
    _at(oil.monkeypatch, 10, day=27)
    with pytest.raises(SianError) as refused:
        _manual_t10(oil)
    assert (refused.value.status, refused.value.code) == (409, "classification_time_required")
    assert [(item["code"], item["moment"], item["kg"]) for item in refused.value.extra["exits"]] == [
        ("T6", "2026-11-25T10:00:00+01:00", "400.00")]
    assert not SianOperation.objects.filter(source_key__startswith="manual:").exists()
    assert not AuditEvent.objects.filter(event_type="sian.manual_recorded").exists()


@pytest.mark.parametrize(("when", "moment"), [
    ({"fact_at": "2026-11-25T09:00"}, datetime(2026, 11, 25, 9, 0, tzinfo=ROME)),
    ({"order_in_day": "before_exits"}, datetime(2026, 11, 25, 9, 59, 59, tzinfo=ROME)),
    ({"order_in_day": "after_exits"}, END_OF_25),
])
def test_the_time_or_the_order_among_the_exits_places_a_classification_by_hand_of_a_past_day(oil, when, moment):
    mark_sent(oil.t0b)
    _at(oil.monkeypatch, 10, day=27)
    assert _manual_t10(oil, **when).fact_at == moment


@pytest.mark.parametrize(("when", "code"), [
    ({"fact_at": "2026-11-25"}, "invalid_date"),
    ({"fact_at": "2026-11-24T09:00"}, "invalid_date"),
    ({"fact_at": "2026-11-25T09:00", "order_in_day": "after_exits"}, "invalid_value"),
])
def test_a_wrong_time_of_a_line_by_hand_is_refused_over_the_api(client, oil, when, code):
    mark_sent(oil.t0b)
    _at(oil.monkeypatch, 10, day=27)
    login(client, "admin")
    body = {"code": "T10", "operation_date": "2026-11-25", "sian_operation_number": "2026/T10-1",
            "reason": "Classificazione inserita sul portale", "tank_id": oil.tank.id, "customer_id": oil.customer.id,
            "oil_kg": "100.00", "category": "pending", "category_end": "evo", **when}
    response = client.post("/api/v1/sian/operations/manual/", json.dumps(body), content_type="application/json")
    assert response.status_code == 400, response.content
    assert response.json()["code"] == code
    assert not SianOperation.objects.filter(source_key__startswith="manual:").exists()


def test_the_register_list_orders_the_lines_of_a_day_by_the_moment_of_their_fact(client, oil):
    _at(oil.monkeypatch, 17)
    item = _classify(oil)
    client.force_login(oil.admin)
    response = client.get("/api/v1/sian/operations/", {"tank_id": oil.tank.id, "ordering": "operation_date,fact_at"})
    assert response.status_code == 200, response.content
    rows = [(row["code"]["code"], row["fact_at"]) for row in response.json()["results"]]
    assert rows == [("T0B", "2026-11-23T10:00:00+01:00"), ("T6", "2026-11-25T10:00:00+01:00"), ("T10", "2026-11-25T17:00:00+01:00")]
    assert item.classified_at == datetime(2026, 11, 25, 17, 0, tzinfo=ROME)
