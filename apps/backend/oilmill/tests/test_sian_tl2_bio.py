"""The completion of wave F on the SIAN register (ADM-4): the TL2 of a TL1 lot labelled later
(domain review M4, guida v6 §8.13.9 p. 80), the DOP/IGP lots with origin 13 and their own
denomination (``certification_name``), and the open point "BIO lost in a transfer": the organic
oil already in the destination of a transfer that makes it not organic gets a line whose code the
administrator chooses. Time fixed on 25/11/2026 10:00 Europe/Rome; kg and litres as strings."""

from datetime import timedelta

import pytest
from django.db import connection
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, SianOperation
from oilmill.services import bottling, delivery_notes, molenda, sian_hooks, staff_alerts, stock
from oilmill.services.sian import register, review
from oilmill.tests.bottling_helpers import bottle_run, can, certified_deposit, criteria_lot, ddt, mill_data, request
from oilmill.tests.factories import BottlingRunFactory, UserFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.sian_helpers import (
    NOW,
    TODAY,
    D,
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
from oilmill.tests.stock_helpers import price_list

pytestmark = pytest.mark.django_db
OPS = "/api/v1/sian/operations/"
LABELLED = "/api/v1/bottling/runs/{}/labelled/"
DOP = {"certification": "dop", "certification_name": "Terra di Bari"}
BIO = {"is_organic": True}
MIXED = ["tank_mixed_origin"]


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


@pytest.fixture
def admin():
    return UserFactory(role="admin")


def _results(operation, actor):
    (row,) = review.check([operation.id], actor=actor)
    return {result["code"]: result for result in row["checks"]}


def _tl1(actor, **options):
    """A TL1 lot of a producer (150.00 L: 29 cans of 5 L and 5 bottles of 1 L, 137.40 kg) through
    services.bottling, so the SIAN hooks run as in production."""
    return criteria_lot(producer(), labelled=False, actor=actor, **options)


# --- 1. the TL2 of a TL1 lot -----------------------------------------------------------------------------


def test_tl2_a_tl1_lot_labelled_later_gives_its_tl2_draft_in_litres(admin):
    customer, storage, _order, run, _five, _one = _tl1(admin)
    tl1 = line(f"run:{run.id}")
    assert (tl1.code.code, tl1.status, str(tl1.oil_kg), str(tl1.oil_liters)) == ("TL1", "draft", "137.40", "150.00")
    assert line(f"run:{run.id}:TL2") is None  # not labelled yet
    bottling.record_labelling(run.id, actor=admin)
    tl2 = line(f"run:{run.id}:TL2")
    assert (tl2.code.code, tl2.status, tl2.action, tl2.revision, tl2.needs_code) == ("TL2", "draft", "insert", 0, False)
    # litres only (the unit of the code), the lot, its tank, the owner
    assert (tl2.oil_kg, str(tl2.oil_liters), tl2.bottling_run_id, tl2.tank_id) == (None, "150.00", run.id, storage.id)
    assert (tl2.customer_id, tl2.is_third_party, tl2.tank_movement_id) == (customer.id, True, None)
    assert (tl2.operation_date, tl2.due_date, tl2.campaign.label) == (TODAY, TODAY + timedelta(days=6), tl1.campaign.label)
    assert (tl2.category, tl2.certification, tl2.is_organic, tl2.origin_code, tl2.origin_specific) == ("evo", "", False, "1", "")
    assert (tl2.document_type, tl2.document_number, tl2.document_date, tl2.notes) == ("", "", None, "")  # as the TL
    tl1.refresh_from_db()
    assert (tl1.code.code, tl1.status, tl1.revision) == ("TL1", "draft", 0)  # the packaging stays a TL1
    event = AuditEvent.objects.get(event_type="sian.draft_created", payload__source_key=f"run:{run.id}:TL2")
    assert event.actor == admin and event.target_id == str(tl2.id)
    assert (event.payload["code"], event.payload["oil_liters"], event.payload["customer_number"]) == (
        "TL2", "150.00", customer.customer_number)
    assert customer.full_name not in str(event.payload) and customer.tax_code not in str(event.payload)
    results = _results(tl2, admin)
    for code in ("code_valid", "unit_consistency", "quantity_positive", "lot_ddt_linked", "category_consistent",
                 "origin_required", "subject_code"):
        assert results[code]["passed"], (code, results[code])
    # no tank code required by TL2, and it moves no bulk oil in the register's stock
    assert "tank_code" not in results and "stock_non_negative" not in results


def test_tl2_a_late_labelling_is_dated_its_day_and_due_from_it(admin):
    _c, _s, _o, run, _f, _b = _tl1(admin, performed_at=TODAY - timedelta(days=10), reason="Registrazione dimenticata in ufficio")
    day = TODAY - timedelta(days=8)
    bottling.record_labelling(run.id, labelled_on=day, reason="Etichette applicate in ritardo", actor=admin)
    tl2 = line(f"run:{run.id}:TL2")
    assert (tl2.operation_date, tl2.due_date) == (day, day + timedelta(days=stock.registration_days(day)))
    assert line(f"run:{run.id}").operation_date == TODAY - timedelta(days=10)  # the TL1 keeps its own day
    deadline = _results(tl2, admin)["deadline"]
    assert (deadline["passed"], deadline["days_late"], deadline["due_date"]) == (False, 2, (TODAY - timedelta(days=2)).isoformat())
    assert SianOperation.objects.filter(review.due_filter("overdue", TODAY), pk=tl2.pk).exists()


def test_tl2_labels_the_litres_still_at_the_mill(admin, monkeypatch):
    """The units given back before the labelling left unlabelled: the TL2 labels the rest; a DDT
    after it gives back labelled units; voiding a DDT before it brings its litres back."""
    customer, _s, _o, run, five, _one = _tl1(admin)
    mill_data()
    before, _w, _closed = ddt(customer, [(run, five, 10)], actor=admin)  # 50 L given back unlabelled
    monkeypatch.setattr(timezone, "now", lambda: NOW + timedelta(hours=1))
    bottling.record_labelling(run.id, actor=admin)
    tl2 = line(f"run:{run.id}:TL2")
    assert str(tl2.oil_liters) == "100.00"
    monkeypatch.setattr(timezone, "now", lambda: NOW + timedelta(hours=2))
    ddt(customer, [(run, five, 5)], actor=admin)
    tl2.refresh_from_db()
    assert (str(tl2.oil_liters), tl2.revision) == ("100.00", 0)
    delivery_notes.void(before.id, reason="DDT emesso per errore", actor=admin)
    tl2.refresh_from_db()
    assert (str(tl2.oil_liters), tl2.status, tl2.revision) == ("150.00", "draft", 0)
    assert AuditEvent.objects.filter(event_type="sian.draft_updated", target_id=str(tl2.id), actor=admin).exists()


def test_tl2_the_lot_reversed_cancels_its_tl1_and_its_tl2(admin):
    _c, _s, _o, run, _f, _b = _tl1(admin)
    bottling.record_labelling(run.id, actor=admin)
    bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin)
    assert (line(f"run:{run.id}").status, line(f"run:{run.id}:TL2").status) == ("cancelled", "cancelled")
    event = AuditEvent.objects.get(event_type="sian.draft_cancelled", payload__source_key=f"run:{run.id}:TL2")
    assert event.actor == admin and event.payload["reason"] == "Lotto stornato: Confezioni contate due volte"


def test_tl2_sent_then_the_lot_reversed_gets_a_cancelling_revision(admin):
    _c, _s, _o, run, _f, _b = _tl1(admin)
    bottling.record_labelling(run.id, actor=admin)
    sent = mark_sent(line(f"run:{run.id}:TL2"))
    bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin)
    cancel = line(f"run:{run.id}:TL2")
    assert (cancel.revision, cancel.action, cancel.status, cancel.corrects_id) == (1, "cancel", "draft", sent.id)
    assert (cancel.oil_kg, str(cancel.oil_liters), cancel.code.code) == (None, "150.00", "TL2")  # the original's litres
    assert AuditEvent.objects.get(event_type="sian.rettifica_created", target_id=str(cancel.id)).actor == admin


def test_tl2_a_tl_lot_labelled_when_packaged_has_none(admin):
    _c, _s, _o, run, _f, _b = criteria_lot(producer(), actor=admin)  # the policy's default: labelled
    assert line(f"run:{run.id}").code.code == "TL"
    sian_hooks.on_bottling_labelled(run, actor=admin)
    register.rebuild(actor=admin)
    assert register.sources.spec_for(f"run:{run.id}:TL2") is None
    assert not SianOperation.objects.filter(source_key=f"run:{run.id}:TL2").exists()
    # a TL1 not labelled yet has none either
    _c, _s, _o, tl1, _f, _b = _tl1(admin)
    sian_hooks.on_bottling_labelled(tl1, actor=admin)
    assert not SianOperation.objects.filter(source_key=f"run:{tl1.id}:TL2").exists()


def test_tl2_rebuild_creates_the_missing_tl2_and_never_before_the_start_of_the_register(admin):
    _c, _s, _o, run, _f, _b = _tl1(admin)
    bottling.record_labelling(run.id, actor=admin)
    key = f"run:{run.id}:TL2"
    SianOperation.objects.filter(source_key=key).delete()
    result = register.rebuild(actor=admin)
    tl2 = line(key)
    assert tl2.id in result["operation_ids"] and (tl2.code.code, str(tl2.oil_liters), tl2.created_by) == ("TL2", "150.00", admin)
    again = register.rebuild(actor=admin)
    assert tl2.id not in again["operation_ids"] and SianOperation.objects.filter(source_key=key).count() == 1
    SianOperation.objects.filter(source_key=key).delete()
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY + timedelta(days=1))
    register.rebuild(actor=admin)
    assert register.sources.spec_for(key) is None and not SianOperation.objects.filter(source_key=key).exists()


def test_tl2_of_a_dop_lot_is_blocked_by_code_valid(admin):
    """A DOP/IGP lot is never a TL1 (bottling refuses it): one there anyway (data of before the fix
    round) gets its TL2 drafted, and the check blocks it (guida v6 §11.2 p. 105)."""
    run = BottlingRunFactory(order__customer=producer(), labelled=False, labelled_at=NOW, category="evo", origin_code="13", **DOP)
    sian_hooks.on_bottling_labelled(run, actor=admin)
    tl2 = line(f"run:{run.id}:TL2")
    assert (tl2.code.code, tl2.certification, tl2.origin_code, tl2.origin_specific) == ("TL2", "dop", "13", "Terra di Bari")
    code_valid = _results(tl2, admin)["code_valid"]
    assert (code_valid["passed"], code_valid["severity"], code_valid["dop_forbidden"]) == (False, "block", True)


def test_tl2_through_the_labelling_endpoint_and_the_register_api(client, monkeypatch):
    _c, _s, order, run, _f, _b = _tl1(None)
    events = []
    monkeypatch.setattr(staff_alerts, "publish", lambda event, **data: events.append((event, data.get("operation_ids"))))
    url = LABELLED.format(run.id)
    for role in ("tablet", "forklift", "viewer"):
        assert post(login(client, role), url, {}).status_code == 403
    client.logout()
    assert post(client, url, {}).status_code in (401, 403)
    office = login(client, "office")
    future = post(office, url, {"labelled_on": (TODAY + timedelta(days=1)).isoformat()})
    assert (future.status_code, future.json()["code"]) == (400, "date_in_future")
    assert not SianOperation.objects.filter(source_key=f"run:{run.id}:TL2").exists() and not events
    answer = post(office, url, {})
    assert answer.status_code == 200, answer.content
    tl2 = line(f"run:{run.id}:TL2")
    assert ("sian.updated", [tl2.id]) in events
    event = AuditEvent.objects.get(event_type="sian.draft_created", target_id=str(tl2.id))
    assert event.actor == office.user
    body = office.get(f"{OPS}{tl2.id}/").json()
    assert body["source"] == {"kind": "run", "bottling_run_id": run.id, "lot_code": run.lot_code, "labelling": True,
                              "order_id": order.id}
    assert (body["code"]["code"], body["oil_liters"], body["oil_kg"], body["lot"]["lot_code"]) == ("TL2", "150.00", None, run.lot_code)
    assert (body["operation_date"], body["due_date"]) == (TODAY.isoformat(), (TODAY + timedelta(days=6)).isoformat())
    assert office.get(f"{OPS}{line(f'run:{run.id}').id}/").json()["source"]["labelling"] is False
    listed = office.get(OPS, {"source_key": f"run:{run.id}:TL2"}).json()["results"]
    assert [item["id"] for item in listed] == [tl2.id]
    assert login(client, "viewer").get(f"{OPS}{tl2.id}/").status_code == 403


LOCKS = ((stock, "lock_tanks"), (bottling, "_lock_order"))  # the first lock of a bottling path


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["reverse", "label"])
def test_tl2_a_labelling_racing_the_reversal_never_deadlocks_nor_leaves_a_live_tl2(monkeypatch, first):
    """The labelling locks the lot's tank before its request, as the reversal does (§1.4: the tank,
    the request, the lot). Before the fix it locked the request first: its TL2 references the tank,
    and the deferred FK, checked at the commit, waited for the reversal holding the tank and
    waiting for the request, so Postgres aborted one of them (DeadlockDetected). The interleaving
    is forced: whichever comes first, the other waits at the tank, and the TL2 is never left live."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    _c, _s, _o, run, _f, _b = _tl1(admin)
    label = ("label", lambda: bottling.record_labelling(run.id, actor=admin), LOCKS)
    reverse = ("reverse", lambda: bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin), LOCKS)
    leader, follower = (reverse, label) if first == "reverse" else (label, reverse)
    result = interleave(monkeypatch, leader, follower, refusals=(bottling.BottlingError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the tank
    assert result["outcomes"] == {"reverse": "ok", "label": "lot_reversed" if first == "reverse" else "ok"}
    assert line(f"run:{run.id}").status == "cancelled"
    rows = list(SianOperation.objects.filter(source_key=f"run:{run.id}:TL2"))
    assert [row.status for row in rows] == (["cancelled"] if first == "label" else [])
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["tl", "label"])
def test_tl2_a_labelling_racing_a_tl_of_the_same_request_and_tank_never_deadlocks(monkeypatch, first):
    """A new TL of the same request from the same tank (the tank, then the request) and the
    labelling of a lot of it: the same deadlock before the fix, the tank first now."""
    setup_time(monkeypatch)
    admin = UserFactory(role="admin")
    _c, storage, order, run, five, _b = _tl1(admin)
    label = ("label", lambda: bottling.record_labelling(run.id, actor=admin), LOCKS)
    tl = ("tl", lambda: bottle_run(order, storage, "4.58", [(five, 1)], actor=admin, labelled=False), LOCKS)
    leader, follower = (tl, label) if first == "tl" else (label, tl)
    result = interleave(monkeypatch, leader, follower, refusals=(bottling.BottlingError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"tl": "ok", "label": "ok"}
    assert line(f"run:{run.id}:TL2").status == "draft"
    assert order.runs.filter(reversed_at__isnull=True).count() == 2
    connection.close()


# --- 2. the DOP/IGP lots: origin 13 and the lot's own denomination ---------------------------------------


def test_a_dop_lot_has_origin_13_and_its_denomination_on_the_tl_and_on_the_t9(admin):
    customer = producer()
    storage = certified_deposit(customer, name="Terra di Bari")
    five = can()
    order = request(customer, [(five, 4)])
    run, _w = bottle_run(order, storage, "18.32", [(five, 4)], actor=admin)
    assert (run.certification, run.certification_name, run.origin_code) == ("dop", "Terra di Bari", "13")
    tl = line(f"run:{run.id}")
    assert (tl.code.code, tl.certification, tl.origin_code, tl.origin_specific) == ("TL", "dop", "13", "Terra di Bari")
    mill_data()
    note, _w, _closed = ddt(customer, [(run, five, 2)], actor=admin)
    t9 = line(f"ddt:{note.id}:run:{run.id}")
    # before the fix the T9 of a DOP lot had no origin specific: origin_required blocked it
    assert (t9.code.code, t9.certification, t9.origin_code, t9.origin_specific) == ("T9", "dop", "13", "Terra di Bari")
    for operation in (tl, t9):
        assert _results(operation, admin)["origin_required"]["passed"]


def test_a_certified_lot_keeps_its_own_denomination_and_origin_13_whatever_its_tank_shows(admin):
    """The name comes from the run (bottling stores it), not from the tank's provenance now (an
    emptied tank, a lot of before the provenance): the origin is 13 for a certified lot even when
    the run holds another one; a conventional lot keeps its own."""
    run = BottlingRunFactory(order__customer=producer(), category="evo", certification="igp", certification_name="Olio di Puglia",
                             origin_code="1")
    sian_hooks.on_bottling_run(run, actor=admin)
    tl = line(f"run:{run.id}")
    assert (tl.certification, tl.origin_code, tl.origin_specific) == ("igp", "13", "Olio di Puglia")
    assert _results(tl, admin)["origin_required"]["passed"]
    plain = BottlingRunFactory(order__customer=producer(), category="evo", origin_code="1")
    sian_hooks.on_bottling_run(plain, actor=admin)
    assert (line(f"run:{plain.id}").origin_code, line(f"run:{plain.id}").origin_specific) == ("1", "")


# --- 3. BIO lost in a transfer --------------------------------------------------------------------------


def test_bio_oil_not_organic_into_organic_oil_gives_its_owner_a_line_whose_code_the_admin_chooses(admin, client):
    source, organic = tank(), tank()
    customer, bio_owner = producer(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(organic, customer=bio_owner, kg="50.00", actor=admin, weighing_fields=BIO)
    movements, _w = stock.transfer(from_tank=source, to_tank=organic, owner=customer, kg=D("10.00"),
                                   reason="Travaso nella botte del biologico", actor=admin, acknowledge=MIXED)
    out = movements[0]
    key = f"declass:{out.id}:bio:{bio_owner.id}"
    bio = line(key)
    assert (bio.code, bio.needs_code, bio.status, bio.action) == (None, True, "draft", "insert")
    assert (bio.customer_id, bio.is_third_party, bio.tank_id, bio.tank_to_id, str(bio.oil_kg)) == (
        bio_owner.id, True, organic.id, None, "50.00")
    assert (bio.is_organic, bio.is_organic_end, bio.certification, bio.origin_code, bio.origin_code_end) == (True, False, "", "1", "1")
    assert (bio.category, bio.category_end, bio.operation_date, bio.tank_movement_id) == ("pending", "pending", TODAY, out.id)
    assert "biologic" in bio.notes and "T11" in bio.notes and organic.code in bio.notes
    t12 = line(f"movement:{out.id}")
    assert (t12.code.code, t12.is_organic, t12.is_organic_end) == ("T12", False, False)
    assert bio.id < t12.id  # before the transfer in the register
    assert list(SianOperation.objects.filter(source_key__startswith=f"declass:{out.id}:").values_list("id", flat=True)) == [bio.id]
    event = AuditEvent.objects.get(event_type="sian.draft_created", target_id=str(bio.id))
    assert event.actor == admin and bio_owner.full_name not in str(event.payload)
    # the system never chooses the code: the check asks it, with the suggestion
    code_valid = _results(bio, admin)["code_valid"]
    assert (code_valid["passed"], code_valid["needs_code"], code_valid["suggested_code"]) == (False, True, "T11")
    body = login(client, "office").get(f"{OPS}{bio.id}/").json()
    assert body["source"] == {"kind": "declass", "movement_id": out.id, "side": "bio", "tank_id": organic.id}
    assert (body["suggested_code"], "code" in body["editable_fields"]) == ("T11", True)
    review.patch(bio.id, {"code": "T11", "reason": "Perdita della qualifica biologica"}, actor=admin)
    sian_hooks.on_tank_movement(movements[1], actor=admin)  # a later sync keeps the code chosen
    bio.refresh_from_db()
    assert (bio.code.code, bio.needs_code) == ("T11", False)
    stock.reverse(out, reason="Travaso registrato per errore", actor=admin)
    assert line(key).status == "cancelled"


def test_bio_the_mills_organic_oil_in_the_destination_suggests_o1(admin):
    price_list()
    mill_tank, source = tank(), tank()
    ticket, _batch = complete(kg="48.00", actor=admin, weighing_fields=BIO)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    customer = producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    movements, _w = stock.transfer(from_tank=source, to_tank=mill_tank, owner=customer, kg=D("10.00"),
                                   reason="Travaso nella botte del frantoio", actor=admin, acknowledge=MIXED)
    bio = line(f"declass:{movements[0].id}:bio:mill")
    assert (bio.needs_code, bio.customer_id, bio.is_third_party, bio.tank_id, str(bio.oil_kg)) == (True, None, False, mill_tank.id, "4.80")
    assert (bio.is_organic, bio.is_organic_end) == (True, False) and "O1" in bio.notes
    assert register.sources.spec_for(bio.source_key)["suggested_code"] == "O1"
    assert not SianOperation.objects.filter(source_key=f"declass:{movements[0].id}:bio:{customer.id}").exists()


def test_bio_no_line_when_the_destination_stays_organic_or_was_not_organic(admin):
    organic_a, organic_b, plain = tank(), tank(), tank()
    customer, other = producer(), producer()
    deposit(organic_a, customer=customer, kg="100.00", actor=admin, weighing_fields=BIO)
    deposit(organic_b, customer=other, kg="50.00", actor=admin, weighing_fields=BIO)
    deposit(plain, customer=other, kg="30.00", actor=admin)
    stock.transfer(from_tank=organic_a, to_tank=organic_b, owner=customer, kg=D("10.00"), reason="Travaso tra botti biologiche",
                   actor=admin, acknowledge=MIXED)
    into_plain, _w = stock.transfer(from_tank=organic_a, to_tank=plain, owner=customer, kg=D("10.00"),
                                    reason="Travaso nella botte convenzionale", actor=admin, acknowledge=MIXED)
    assert not SianOperation.objects.filter(source_key__startswith="declass:").exists()
    t12 = line(f"movement:{into_plain[0].id}")
    assert (t12.is_organic, t12.is_organic_end) == (True, False)  # the oil moved: its own T12 records it


def test_bio_a_dop_organic_oil_mixed_changes_its_origin_first_then_loses_the_organic_and_rebuild_keeps_the_order(admin):
    source, dop_bio = tank(), tank()
    customer, owner = producer(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(dop_bio, customer=owner, kg="50.00", actor=admin, weighing_fields={**DOP, **BIO})
    movements, _w = stock.transfer(from_tank=source, to_tank=dop_bio, owner=customer, kg=D("10.00"),
                                   reason="Travaso nella botte del DOP biologico", actor=admin, acknowledge=MIXED)
    out = movements[0]
    keys = [f"declass:{out.id}:dst:{owner.id}", f"declass:{out.id}:bio:{owner.id}", f"movement:{out.id}"]
    t11, bio, t12 = (line(key) for key in keys)
    assert (t11.code.code, t11.certification, t11.is_organic, t11.is_organic_end, t11.origin_code, t11.origin_code_end) == (
        "T11", "dop", True, True, "13", "1")
    # the loss of the organic starts from the oil already out of the DOP circuit
    assert (bio.needs_code, bio.certification, bio.is_organic, bio.is_organic_end, bio.origin_code, bio.origin_specific) == (
        True, "", True, False, "1", "")
    assert str(bio.oil_kg) == "50.00" and t11.id < bio.id < t12.id
    SianOperation.objects.filter(source_key__in=keys).delete()
    register.rebuild(actor=admin)
    t11, bio, t12 = (line(key) for key in keys)
    assert (t11.code.code, bio.needs_code, t12.code.code) == ("T11", True, "T12") and t11.id < bio.id < t12.id
