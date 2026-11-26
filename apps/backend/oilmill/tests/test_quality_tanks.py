"""WG-Q: the quality view of the tanks (docs/specs/parere-ondata-g.md §1.2, §1.5 Q-16, Q-17): the
classification deadlines of the oil "in attesa" (circolare ICQRF 2025), the stage of its
classification, the tank's sign (art. 5-bis DM 23/12/2013) outdated after a classification and
printed again, and a pending load on classified oil."""

import json
from datetime import date, datetime, timedelta

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, StorageTank
from oilmill.services import pdf, quality, quality_tanks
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
