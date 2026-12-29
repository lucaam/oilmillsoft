"""The numbering that continues from another program: the last number and date of an e-invoice
series or of the DDT in a year, declared before the first document, and the progressive of the
SdI files, only forward (docs: parere di rilascio §7)."""

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, Counter, EInvoice, EInvoiceSeries, UserProfile
from oilmill.services import delivery_notes, numbering
from oilmill.services.einvoicing import issue, starts
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import login, put
from oilmill.tests.factories import DeliveryNoteFactory
from oilmill.tests.lock_helpers import interleave

R = UserProfile
START = "/api/v1/numbering/start/"
PROGRESSIVE = "/api/v1/numbering/progressive/"
LINES = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
REASON = "Ultima fattura del vecchio programma"
pytestmark = pytest.mark.django_db


@pytest.fixture
def mill():
    return h.configure_mill()


@pytest.fixture
def today(monkeypatch):
    moment = h.aware(2026, 12, 14, 10, 0)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    return moment


def _declare(series="A", year=2026, last_number=57, last_date="2026-12-10", actor=None):
    return starts.set_series_start({"series": series, "year": year, "last_number": last_number,
                                    "last_date": last_date, "reason": REASON}, actor=actor)


# --- the start of a series ------------------------------------------------------------------------


def test_the_first_invoice_continues_from_the_declared_last_number(client, mill, today):
    login(client, R.ROLE_ADMIN)
    response = put(client, START, {"series": "A", "year": 2026, "last_number": 57, "last_date": "2026-12-10",
                                   "reason": REASON})
    assert response.status_code == 200, response.json()
    assert response.json() == {"series": "A", "year": 2026, "last_number": 57, "last_date": "2026-12-10",
                               "reason": REASON, "editable": True}
    invoice = h.generated(h.free_draft(h.company_customer(), LINES, issued_on="2026-12-11"))
    assert (invoice.number, issue.drafts.number_text(invoice)) == (58, "A/58")



def test_the_members_series_is_an_unknown_series_for_the_office(client, mill, today):
    login(client, R.ROLE_OFFICE)
    for series in ("AS", "ZZ"):
        response = client.get(START, {"series": series, "year": 2026})
        assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, "invalid_series",
                                                                                             "series"), series
    login(client, R.ROLE_ADMIN)
    assert client.get(START, {"series": "AS", "year": 2026}).json()["editable"] is True


def test_a_draft_dated_before_the_declared_last_invoice_is_refused_without_consuming_the_number(client, mill, today):
    _declare()
    draft = h.free_draft(h.company_customer(), LINES, issued_on="2026-12-09")
    errors = issue.checks(draft)["errors"]
    assert [(error["code"], error["previous_number"], error["previous_date"]) for error in errors] == [
        ("date_before_previous", "A/57", "2026-12-10")]
    login(client, R.ROLE_OFFICE)
    refused = client.post(f"/api/v1/einvoices/{draft.id}/generate/", {}, content_type="application/json")
    assert (refused.status_code, refused.json()["code"], refused.json()["previous_number"]) == (
        409, "date_before_previous", "A/57")
    assert Counter.objects.get(key="einvoice:A:2026").value == 0
    assert EInvoice.objects.get(pk=draft.id).number is None


def test_the_start_is_fixed_once_the_series_has_its_first_document(client, mill, today):
    login(client, R.ROLE_ADMIN)
    _declare(last_number=57)
    h.generated(h.free_draft(h.company_customer(), LINES, issued_on="2026-12-11"))
    refused = put(client, START, {"series": "A", "year": 2026, "last_number": 40, "last_date": "2026-12-01",
                                  "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "series_in_use")
    assert Counter.objects.get(key="einvoice:A:2026").start_number == 57
    assert client.get(START, {"series": "A", "year": 2026}).json()["editable"] is False


def test_a_start_is_corrected_until_the_first_document(mill, today):
    _declare(last_number=57)
    _declare(last_number=50, last_date="2026-12-05")
    invoice = h.generated(h.free_draft(h.company_customer(), LINES, issued_on="2026-12-11"))
    assert invoice.number == 51


def test_only_the_administrators_declare_a_start(client, mill, today):
    login(client, R.ROLE_OFFICE)
    refused = put(client, START, {"series": "A", "year": 2026, "last_number": 57, "last_date": "2026-12-10",
                                  "reason": REASON})
    assert refused.status_code == 403
    assert not Counter.objects.filter(key="einvoice:A:2026", start_number__isnull=False).exists()
    assert not AuditEvent.objects.filter(event_type="einvoice.series_start_set").exists()
    read = client.get(START, {"series": "A", "year": 2026})
    assert read.status_code == 200
    assert read.json() == {"series": "A", "year": 2026, "last_number": None, "last_date": None, "reason": "",
                           "editable": False}
    login(client, R.ROLE_TABLET)
    assert client.get(START, {"series": "A", "year": 2026}).status_code == 403


@pytest.mark.parametrize(("change", "code", "field"), [
    ({"series": "ZZ"}, "invalid_series", "series"),
    ({"year": 1999}, "invalid_year", "year"),
    ({"last_number": -1}, "invalid_number", "last_number"),
    ({"last_date": "2025-12-31"}, "start_date_outside_year", "last_date"),
    ({"last_date": "2026-12-20"}, "date_in_future", "last_date"),
    ({"reason": "corto"}, "reason_required", "reason"),
])
def test_the_refused_starts(client, mill, today, change, code, field):
    login(client, R.ROLE_ADMIN)
    body = {"series": "A", "year": 2026, "last_number": 57, "last_date": "2026-12-10", "reason": REASON, **change}
    refused = put(client, START, body)
    assert (refused.status_code, refused.json()["code"], refused.json()["field"]) == (400, code, field)
    assert not Counter.objects.filter(start_number__isnull=False).exists()


def test_the_audit_names_the_declared_start(client, mill, today):
    user = login(client, R.ROLE_ADMIN).user
    put(client, START, {"series": "A", "year": 2026, "last_number": 57, "last_date": "2026-12-10", "reason": REASON})
    event = AuditEvent.objects.get(event_type="einvoice.series_start_set")
    assert (event.payload["series"], event.payload["year"], event.payload["last_number"], event.payload["last_date"],
            event.payload["reason"]) == ("A", 2026, 57, "2026-12-10", REASON)
    assert event.actor_id == user.id


@pytest.mark.parametrize("code", ["AF", "AS"])
def test_the_series_of_the_self_invoices_take_their_start(mill, today, code):
    _declare(series=code, last_number=7, last_date="2026-11-30")
    series = EInvoiceSeries.objects.get(code=code)
    assert numbering.allocate(issue.series_key(series, 2026)) == 8


def test_the_ddt_of_the_year_continue_from_the_declared_number(client, mill, today):
    login(client, R.ROLE_ADMIN)
    response = put(client, START, {"series": "DDT", "year": 2026, "last_number": 12, "last_date": "2026-12-01",
                                   "reason": REASON})
    assert response.json()["series"] == "DDT"
    assert numbering.allocate(delivery_notes.key(2026)) == 13
    DeliveryNoteFactory(year=2026, number=13)
    refused = put(client, START, {"series": "DDT", "year": 2026, "last_number": 20, "last_date": "2026-12-01",
                                  "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "series_in_use")


@pytest.mark.django_db(transaction=True)
def test_a_start_declared_while_an_invoice_is_numbered_is_never_lost(monkeypatch):
    h.reseed()
    h.configure_mill()
    draft = h.free_draft(h.company_customer(), LINES)
    leader = ("start", lambda: _declare(last_number=57, last_date=f"{timezone.localdate().year}-01-01",
                                        year=timezone.localdate().year), [(numbering, "lock")])
    follower = ("generate", lambda: issue.generate(draft.id, actor=None), [(numbering, "lock")])
    result = interleave(monkeypatch, leader, follower, refusals=(starts.EInvoiceError,))
    assert result["errors"] == []
    assert (result["outcomes"], result["overlap"]) == ({"start": "ok", "generate": "ok"}, "follower_waiting")
    assert EInvoice.objects.get(pk=draft.id).number == 58


# --- the progressive of the files ---------------------------------------------------------------


def test_the_progressive_moves_forward_and_names_the_next_file(client, mill, today):
    login(client, R.ROLE_ADMIN)
    assert client.get(PROGRESSIVE).json() == {"last_progressive": None, "next_progressive": "00001",
                                              "next_name": "IT01234567897_00001.xml", "editable": True}
    response = put(client, PROGRESSIVE, {"last_progressive": "00a10", "reason": REASON})
    assert response.status_code == 200, response.json()
    assert response.json() == {"last_progressive": "00A10", "next_progressive": "00A11",
                               "next_name": "IT01234567897_00A11.xml", "editable": True}
    invoice = h.generated(h.free_draft(h.company_customer(), LINES, issued_on="2026-12-11"))
    assert invoice.file_name == "IT01234567897_00A11.xml"
    event = AuditEvent.objects.get(event_type="einvoice.progressive_set")
    assert (event.payload["last_progressive"], event.before) == ("00A10", {"last_progressive": "00000"})


@pytest.mark.parametrize(("value", "code"), [("00A11", "progressive_not_increasing"), ("00A05", "progressive_not_increasing"),
                                             ("0A1", "invalid_progressive"), ("00-10", "invalid_progressive")])
def test_the_refused_progressives(client, mill, today, value, code):
    login(client, R.ROLE_ADMIN)
    put(client, PROGRESSIVE, {"last_progressive": "00A11", "reason": REASON})
    refused = put(client, PROGRESSIVE, {"last_progressive": value, "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (400, code)
    assert Counter.objects.get(key="einvoice:progressive").value == int("00A11", 36)


def test_only_the_administrators_move_the_progressive(client, mill, today):
    login(client, R.ROLE_OFFICE)
    assert put(client, PROGRESSIVE, {"last_progressive": "00A10", "reason": REASON}).status_code == 403
    assert not Counter.objects.filter(key="einvoice:progressive").exists()
    assert client.get(PROGRESSIVE).json()["editable"] is False
