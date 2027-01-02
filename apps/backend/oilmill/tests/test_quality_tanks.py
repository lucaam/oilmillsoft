"""WG-Q: the quality view of the tanks (docs/specs/parere-ondata-g.md §1.2, §1.5 Q-16, Q-17): the
classification deadlines of the oil "in attesa" (circolare ICQRF 2025), the stage of its
classification, the tank's sign (art. 5-bis DM 23/12/2013) outdated after a classification and
printed again, and a pending load on classified oil."""

import json
from datetime import date, datetime, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, StorageTank
from oilmill.services import pdf, quality, quality_tanks, stock
from oilmill.services.sian import classifications
from oilmill.tests import quality_helpers as qh
from oilmill.tests import sian_helpers as sh
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db
TANKS = "/api/v1/quality/tanks/"


@pytest.fixture(autouse=True)
def _time(monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)


def at(monkeypatch, moment):
    monkeypatch.setattr(timezone, "now", lambda: moment)


@pytest.mark.parametrize(("produced", "due"), [
    (date(2026, 12, 20), date(2027, 1, 10)),
    (date(2026, 10, 1), date(2027, 1, 10)),
    (date(2027, 1, 5), date(2027, 2, 10)),
    (date(2027, 2, 3), date(2027, 2, 9)),
    (date(2027, 6, 28), date(2027, 7, 4)),
])
def test_the_deadline_of_the_classification(produced, due):
    assert quality_tanks.due_date(produced) == due


def test_q17_the_oldest_pending_load_still_present_decides(monkeypatch):
    rome = sh.ROME
    customer = sh.producer()
    storage = sh.tank()
    for moment in (datetime(2026, 12, 20, 10, 0, tzinfo=rome), datetime(2027, 1, 5, 10, 0, tzinfo=rome)):
        at(monkeypatch, moment)
        sh.complete(customer=customer, kg="100.00", destination="t0b", storage=storage, when=moment)
    at(monkeypatch, datetime(2027, 1, 7, 9, 0, tzinfo=rome))
    view = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))
    owner = view["owners"][0]
    assert (owner["oldest_pending_on"], owner["due_on"], owner["due_state"], owner["pending_kg"]) == (
        "2026-12-20", "2027-01-10", "soon", "200.00")
    assert owner["classification_state"] == "no_sample"
    assert "classification_due_soon" in {warning["code"] for warning in view["warnings"]}
    # the oil of the first load withdrawn (first in, first out): the January one decides
    from oilmill.services import stock

    stock.withdraw(customer=customer, tank=storage, kg=qh.D("100.00"), actor=None)
    owner = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["owners"][0]
    assert (owner["oldest_pending_on"], owner["due_on"]) == ("2027-01-05", "2027-02-10")


def test_q17_a_load_of_february_is_due_in_six_days(monkeypatch):
    customer = sh.producer()
    storage = sh.tank()
    moment = datetime(2027, 2, 3, 10, 0, tzinfo=sh.ROME)
    at(monkeypatch, moment)
    sh.complete(customer=customer, kg="100.00", destination="t0b", storage=storage, when=moment)
    at(monkeypatch, datetime(2027, 2, 10, 9, 0, tzinfo=sh.ROME))
    owner = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["owners"][0]
    assert (owner["due_on"], owner["due_state"]) == ("2027-02-09", "overdue")


def test_the_stages_of_the_classification_and_a_pending_load_on_classified_oil():
    customer, storage, _ticket, _batch = qh.stocked_tank()
    view = lambda: quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["owners"][0]  # noqa: E731
    assert view()["classification_state"] == "no_sample"
    sample = quality.create_sample({"tank_id": storage.id, "customer_id": customer.id, "purpose": "classification"}, actor=None)
    assert view()["classification_state"] == "sampled"
    lab = qh.LaboratoryFactory()
    quality.update_sample(sample.id, {"laboratory_id": lab.id, "sent_to_lab_on": sh.TODAY.isoformat()}, actor=None)
    assert view()["classification_state"] == "sample_sent"
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "5/26", "report_date": sh.TODAY.isoformat(),
                                            "panel_id": qh.TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    owner = view()
    assert (owner["classification_state"], owner["latest_analysis"]["proposed_category"]) == ("report_received", "evo")
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto 5/26"}, actor=UserFactory(role="office"))
    owner = view()
    assert (owner["category"], owner["classification_state"], owner["due_on"], owner["pending_kg"]) == ("evo", "classified", None, "0.00")
    # more oil "in attesa" of the same customer on the classified oil: a new analysis is needed
    sh.complete(customer=customer, kg="20.00", destination="t0b", storage=storage)
    owner = view()
    assert owner["pending_kg"] == "20.00"
    assert "classified_tank_mixed" in {warning["code"] for warning in owner["warnings"]}


def test_q16_the_sign_is_outdated_after_a_classification_and_printed_again(client):
    customer, storage, _ticket, _batch = qh.stocked_tank()
    office = sh.login(client, "office")
    first = office.get(f"{TANKS}{storage.id}/").json()
    assert first["sign"]["outdated"] is True and first["sign"]["printed_at"] is None  # never printed
    printed = sh.post(office, f"{TANKS}{storage.id}/sign/")
    assert printed.status_code == 200 and printed["Content-Type"] == "application/pdf" and printed["Cache-Control"] == "no-store"
    assert f"Botte {storage.code}".encode() in printed.content
    assert b"Olio in attesa di classificazione" in printed.content
    assert f"Cliente n. {customer.customer_number}".encode() in printed.content
    assert customer.full_name.encode() not in printed.content
    current = office.get(f"{TANKS}{storage.id}/").json()
    assert current["sign"]["outdated"] is False
    assert "tank_sign_outdated" not in {warning["code"] for warning in current["warnings"]}
    _sample, analysis = qh.sample_and_analysis(storage, customer)
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=office.user)
    outdated = office.get(f"{TANKS}{storage.id}/").json()
    assert outdated["sign"]["outdated"] is True
    assert outdated["warnings"][0]["code"] == "tank_sign_outdated"
    assert outdated["sign"]["printed"]["owners"][0]["category"] == "pending"
    assert outdated["sign"]["content"]["owners"][0]["category"] == "evo"
    again = sh.post(office, f"{TANKS}{storage.id}/sign/")
    assert b"Olio extra vergine di oliva" in again.content
    assert office.get(f"{TANKS}{storage.id}/").json()["sign"]["outdated"] is False
    storage.refresh_from_db()
    assert storage.sign_snapshot["content"]["owners"][0] == {
        "customer_number": customer.customer_number, "is_mill": False, "category": "evo", "origin_code": "1",
        "origin_specific": "", "is_organic": False, "certification": "", "cold_extraction": False,
        "first_cold_pressing": False, "harvest_campaign": storage.sign_snapshot["content"]["owners"][0]["harvest_campaign"],
        "categories": [{"category": "evo", "kg": "480.00"}],
    }
    events = AuditEvent.objects.filter(event_type="quality.sign_printed")
    assert events.count() == 2 and all(customer.full_name not in json.dumps(event.payload) + json.dumps(event.after) for event in events)
    listed = office.get(f"{TANKS}?tank_id={storage.id}").json()
    assert listed["count"] == 1 and listed["results"][0]["tank"]["code"] == storage.code
    assert office.get(f"{TANKS}?outdated=true&tank_id={storage.id}").json()["count"] == 0
    for role in ("tablet", "forklift", "viewer"):
        user = sh.login(client, role)
        assert user.get(TANKS).status_code == 403
        assert sh.post(user, f"{TANKS}{storage.id}/sign/").status_code == 403
    assert sh.post(sh.login(client, "office"), f"{TANKS}999999/sign/").status_code == 404


def test_the_sign_is_outdated_only_when_what_it_prints_changes():
    def outdated():
        return quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["sign"]["outdated"]

    customer, storage, _ticket, _batch = qh.stocked_tank()
    quality_tanks.print_sign(storage.id, actor=None)
    qh.stocked_tank(customer=customer, storage=storage, kg="120.00")
    assert outdated() is False  # one category: the sign prints no kg
    _sample, analysis = qh.sample_and_analysis(storage, customer)
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    assert outdated() is True  # the category changed
    qh.stocked_tank(customer=customer, storage=storage, kg="30.00")
    quality_tanks.print_sign(storage.id, actor=None)
    assert outdated() is False
    qh.stocked_tank(customer=customer, storage=storage, kg="10.00")
    assert outdated() is True  # two categories: the sign prints the kg of each


def test_the_sign_shows_every_category_of_an_owner_with_its_kg():
    customer, storage, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(storage, customer)
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    qh.stocked_tank(customer=customer, storage=storage, kg="120.00")
    owner = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["sign"]["content"]["owners"][0]
    assert (owner["category"], owner["categories"]) == ("evo", [{"category": "evo", "kg": "480.00"},
                                                                {"category": "pending", "kg": "120.00"}])
    _tank, document = quality_tanks.print_sign(storage.id, actor=None)
    assert b"Olio extra vergine di oliva: 480,00 kg" in document
    assert b"Olio in attesa di classificazione: 120,00 kg" in document


def test_the_sign_of_a_tank_with_any_code_has_a_safe_header(client):
    from urllib.parse import unquote

    storage = sh.tank(code='B"1\nè/2')
    office = sh.login(client, "office")
    printed = sh.post(office, f"{TANKS}{storage.id}/sign/")
    assert printed.status_code == 200 and printed["Content-Type"] == "application/pdf"
    disposition = printed["Content-Disposition"]
    assert "\n" not in disposition and "\r" not in disposition
    assert disposition.startswith("inline; filename*=utf-8''")
    assert unquote(disposition.split("''", 1)[1]) == 'cartello-B"1\nè-2.pdf'
    assert (printed["X-Content-Type-Options"], printed["Cache-Control"]) == ("nosniff", "no-store")
    plain = sh.tank(code="S7")
    assert sh.post(office, f"{TANKS}{plain.id}/sign/")["Content-Disposition"] == 'inline; filename="cartello-S7.pdf"'


def test_the_list_pages_the_tanks_and_hides_a_retired_empty_one(client):
    _customer, storage, _ticket, _batch = qh.stocked_tank()
    retired = sh.tank(retired_at=sh.NOW)
    office = sh.login(client, "office")
    listed = office.get(f"{TANKS}?page_size=200").json()
    codes = [item["tank"]["code"] for item in listed["results"]]
    assert storage.code in codes and retired.code not in codes
    assert listed["count"] == len(codes)
    first = office.get(f"{TANKS}?page_size=1").json()
    assert (first["count"], len(first["results"])) == (len(codes), 1)
    assert office.get(f"{TANKS}?due_state=never").json()["code"] == "invalid_filters"
    assert office.get(f"{TANKS}?tank_id=x").json()["code"] == "invalid_filters"


def test_the_view_reads_the_register_of_its_partite_in_constant_queries(client):
    """The categories of the partite whose oil is in the tank (pending while their T0B says "in
    attesa") are read together: the view costs the same queries with 2 partite and with 5 (the
    final review of wave G: one query per partita before)."""
    customer, storage = sh.producer(), sh.tank()
    office = sh.login(client, "office")

    def view():
        with CaptureQueriesContext(connection) as queries:
            response = office.get(f"{TANKS}?tank_id={storage.id}")
        assert response.status_code == 200, response.content
        return len(queries), response.json()["results"][0]["owners"][0]

    for _ in range(2):
        qh.stocked_tank(customer=customer, storage=storage, kg="100.00")
    two, owner = view()
    assert owner["pending_kg"] == "200.00"
    for _ in range(3):
        qh.stocked_tank(customer=customer, storage=storage, kg="100.00")
    five, owner = view()
    assert (owner["pending_kg"], owner["oldest_pending_on"]) == ("500.00", sh.TODAY.isoformat())
    assert five == two


def test_the_categories_of_many_partite_are_those_of_each_one():
    """``load_categories_of_tickets`` gives what ``load_category_of_ticket`` gives for each partita:
    the head of its T0A/T0B line, the default without a milling or a line."""
    from oilmill.models import SianOperation
    from oilmill.services.sian import sources
    from oilmill.tests.factories import QueueTicketFactory

    _customer, _storage, pending, _batch = qh.stocked_tank()
    classified, classified_batch = sh.complete(customer=sh.producer(), kg="48.00", destination="t0a")
    SianOperation.objects.filter(pk=sh.batch_line(classified_batch).pk).update(category="evo")
    # a cancelled line does not count: the default
    cancelled, cancelled_batch = sh.complete(customer=sh.producer(), kg="48.00", destination="t0a")
    SianOperation.objects.filter(pk=sh.batch_line(cancelled_batch).pk).update(category="lampante", status="cancelled")
    unmilled = QueueTicketFactory(customer=sh.producer())
    expected = {pending.id: "pending", classified.id: "evo", cancelled.id: "pending", unmilled.id: "pending"}
    assert {ticket_id: sources.load_category_of_ticket(ticket_id) for ticket_id in expected} == expected
    assert sources.load_categories_of_tickets([*expected, None]) == expected
    assert sources.load_categories_of_tickets([]) == {}


def test_the_cold_mention_on_the_sign_only_for_extra_vergine_and_vergine(monkeypatch):
    from oilmill.models import MillingBatch, ProcessingLine, QueueTicket
    from oilmill.services import quality_cold
    from oilmill.services import queue as queue_service
    from oilmill.tests.factories import QueueTicketFactory, WeighingFactory

    qh.cold_line(ProcessingLine.SYSTEM_CENTRIFUGE_2PH)
    qh.declare()
    customer = sh.producer()
    storage = sh.tank()
    weighing = WeighingFactory(customer=customer, net_kg=qh.D("400.00"), occurred_at=sh.NOW - timedelta(hours=3))
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_MILLING, olives_kg=qh.D("400.00"), weighings=[weighing])
    batch = MillingBatch.objects.create(ticket=ticket, started_at=sh.NOW - timedelta(hours=2))
    quality_cold.record_reading({"milling_batch_id": batch.id, "point": "malaxer_paste", "celsius": "24.0",
                                 "measured_at": (sh.NOW - timedelta(hours=1)).isoformat()}, actor=None)
    queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=None, oil_kg=qh.D("100.00"), destination="t0b",
                             tank_id=storage.id)
    pending = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))
    assert pending["cold"] == {"cold_extraction": True, "first_cold_pressing": False}
    assert pending["owners"][0]["cold_extraction"] is False  # "in attesa": no mention yet
    _sample, analysis = qh.sample_and_analysis(storage, customer)
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    owner = quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["owners"][0]
    assert (owner["category"], owner["cold_extraction"]) == ("evo", True)
    _tank, document = quality_tanks.print_sign(storage.id, actor=None)
    assert b"Estratto a freddo" in document


# --- fix round of wave G (Q-4, Q-9) -----------------------------------------------------------

TRANSFER_REASON = "Travaso per la pulizia della botte"


def owner_view(storage):
    return quality_tanks.tank_view(StorageTank.objects.get(pk=storage.id))["owners"][0]


def test_q4_a_transfer_carries_the_production_day_of_the_pending_oil(monkeypatch):
    rome = sh.ROME
    customer = sh.producer()
    first, second = sh.tank(), sh.tank()
    produced = datetime(2026, 12, 20, 10, 0, tzinfo=rome)
    at(monkeypatch, produced)
    sh.complete(customer=customer, kg="100.00", destination="t0b", storage=first, when=produced)
    at(monkeypatch, datetime(2027, 1, 5, 10, 0, tzinfo=rome))
    stock.transfer(from_tank=first, to_tank=second, owner=customer, kg=qh.D("60.00"), reason=TRANSFER_REASON, actor=None)
    at(monkeypatch, datetime(2027, 1, 7, 9, 0, tzinfo=rome))
    moved = owner_view(second)
    # produced in December: classified by 10/1, not by 10/2 as the day of the transfer would say
    assert (moved["oldest_pending_on"], moved["due_on"], moved["pending_kg"], moved["due_state"]) == (
        "2026-12-20", "2027-01-10", "60.00", "soon")
    left = owner_view(first)
    assert (left["oldest_pending_on"], left["pending_kg"]) == ("2026-12-20", "40.00")
    # the samples of the classification count from the oil's arrival in the tank
    assert moved["classification_state"] == "no_sample"


def test_q4_classified_oil_moved_stays_classified_and_a_chain_of_transfers_too(monkeypatch):
    customer, first, _ticket, _batch = qh.stocked_tank()
    second, third = sh.tank(), sh.tank()
    _sample, analysis = qh.sample_and_analysis(first, customer)
    classifications.record({"tank_id": first.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    at(monkeypatch, sh.NOW + timedelta(hours=1))
    stock.transfer(from_tank=first, to_tank=second, owner=customer, kg=qh.D("480.00"), reason=TRANSFER_REASON, actor=None)
    at(monkeypatch, sh.NOW + timedelta(hours=2))
    stock.transfer(from_tank=second, to_tank=third, owner=customer, kg=qh.D("200.00"), reason=TRANSFER_REASON, actor=None)
    for storage in (second, third):
        view = owner_view(storage)
        assert (view["pending_kg"], view["due_on"], view["classification_state"], view["category"]) == ("0.00", None, "classified",
                                                                                                         "evo")
    lots = quality_tanks.lots_by_owner([third.id])[(third.id, customer.id)]
    assert [(lot["kg"], lot["pending"], lot["day"]) for lot in lots] == [(qh.D("200.00"), False, sh.TODAY)]


def test_q4_an_opening_balance_takes_its_registered_category(client):
    customer = sh.producer()
    classified, pending = sh.tank(), sh.tank()
    stock.opening_balance(tank=classified, owner=customer, kg=qh.D("50.00"), reason="Giacenza di avvio del registro", actor=None,
                          category="evo")
    stock.opening_balance(tank=pending, owner=customer, kg=qh.D("30.00"), reason="Giacenza di avvio del registro", actor=None)
    assert (owner_view(classified)["pending_kg"], owner_view(classified)["due_on"]) == ("0.00", None)
    assert (owner_view(pending)["pending_kg"], owner_view(pending)["oldest_pending_on"]) == ("30.00", sh.TODAY.isoformat())
    assert StorageTank.objects.get(pk=classified.id).movements.get().opening_category == "evo"
    # the API: a known category, or nothing
    admin = sh.login(client, "admin")
    url = "/api/v1/stock/opening-balances/"
    body = {"tank_id": sh.tank().id, "customer_id": customer.id, "kg": "10.00", "reason": "Giacenza di avvio del registro"}
    refused = sh.post(admin, url, {**body, "category": "olive_oil"})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_category")
    assert sh.post(admin, url, {**body, "category": "virgin"}).status_code == 201
    event = AuditEvent.objects.filter(event_type="stock.movement_recorded").latest("id")
    assert event.payload["opening_category"] == "virgin"


def test_q4_the_molenda_carries_the_lots_of_the_customer_or_the_milling(monkeypatch):
    from oilmill.models import TankMovement
    from oilmill.services import molenda
    from oilmill.tests.stock_helpers import price_list

    price_list()
    admin = UserFactory(role="admin")
    rome = sh.ROME
    storage, mill_tank, other_mill_tank = sh.tank(), sh.tank(), sh.tank()
    produced = datetime(2026, 12, 20, 10, 0, tzinfo=rome)
    at(monkeypatch, produced)
    ticket, _batch = sh.deposit(storage, kg="48.00", actor=admin, when=produced)
    at(monkeypatch, datetime(2027, 1, 5, 10, 0, tzinfo=rome))
    molenda.record(ticket.id, actor=admin, payment_mode="oil", tank_id=mill_tank.id)
    load = TankMovement.objects.get(kind=TankMovement.KIND_MOLENDA_LOAD)
    lots = quality_tanks.lots_by_owner([mill_tank.id])[(mill_tank.id, None)]
    # the mill's molenda is the customer's oil of 20/12: the deadline of 10/1
    assert [(lot["day"], lot["kg"], lot["pending"]) for lot in lots] == [(date(2026, 12, 20), load.kg, True)]
    # a T0A completed on 5/1: the molenda produced at the completion
    t0a, _t0a_batch = sh.complete(kg="48.00", actor=admin, when=datetime(2027, 1, 5, 10, 0, tzinfo=rome))
    molenda.record(t0a.id, actor=admin, payment_mode="oil", tank_id=other_mill_tank.id)
    (lot,) = quality_tanks.lots_by_owner([other_mill_tank.id])[(other_mill_tank.id, None)]
    assert (lot["day"], lot["pending"]) == (date(2027, 1, 5), True)


def test_q9_the_sign_prints_the_harvest_campaign_only_for_extra_vergine_and_vergine(client):
    customer, storage, ticket, _batch = qh.stocked_tank()
    pending = owner_view(storage)
    assert (pending["category"], pending["harvest_campaign"]) == ("pending", "")
    _tank, document = quality_tanks.print_sign(storage.id, actor=None)
    assert b"Campagna di raccolta" not in document
    _sample, analysis = qh.sample_and_analysis(storage, customer)
    classifications.record({"tank_id": storage.id, "customer_id": customer.id, "category_to": "evo", "analysis_id": analysis.id,
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    classified = owner_view(storage)
    assert classified["harvest_campaign"] == ticket.campaign.label != ""
    _tank, document = quality_tanks.print_sign(storage.id, actor=None)
    assert f"Campagna di raccolta {ticket.campaign.label}".encode() in document
    # lampante: never
    other, lampante_tank, _t, _b = qh.stocked_tank()
    _sample, lampante = qh.sample_and_analysis(lampante_tank, other, body=qh.values(free_acidity="2.50"))
    classifications.record({"tank_id": lampante_tank.id, "customer_id": other.id, "category_to": "lampante",
                            "analysis_id": lampante.id, "reason": "Classificazione dal rapporto di prova"}, actor=None)
    view = owner_view(lampante_tank)
    assert (view["category"], view["harvest_campaign"]) == ("lampante", "")


def test_q4_oil_moved_after_the_moment_of_a_classification_recorded_later_is_classified(monkeypatch):
    rome = sh.ROME
    at(monkeypatch, datetime(2026, 11, 25, 8, 0, tzinfo=rome))
    customer, first, _ticket, _batch = qh.stocked_tank(when=datetime(2026, 11, 25, 8, 0, tzinfo=rome))
    second = sh.tank()
    at(monkeypatch, datetime(2026, 11, 25, 10, 0, tzinfo=rome))
    stock.transfer(from_tank=first, to_tank=second, owner=customer, kg=qh.D("100.00"), reason=TRANSFER_REASON, actor=None)
    at(monkeypatch, datetime(2026, 11, 25, 17, 0, tzinfo=rome))
    qh.policy(classification_analysis_required="confirm")
    classifications.record({"tank_id": first.id, "customer_id": customer.id, "category_to": "evo", "classified_at": "2026-11-25T09:00",
                            "acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale",
                            "reason": "Classificazione dal rapporto di prova"}, actor=None)
    # the register moves evo oil at 10:00: so does the quality view of the tank it went into
    lots = quality_tanks.lots_by_owner([second.id])[(second.id, customer.id)]
    assert [(lot["kg"], lot["pending"]) for lot in lots] == [(qh.D("100.00"), False)]
