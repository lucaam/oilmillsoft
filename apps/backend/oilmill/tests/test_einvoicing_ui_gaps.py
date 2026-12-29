"""WG-F, wave G: the gaps the e-invoicing UI found in the API.

1. the checks report a date before the last invoice of the series (``date_before_previous``), read
   without a lock; the generation reads it again under the series' counter;
2. the reconciliation never offers on a document what its kind refuses (an SdI e-invoice, a
   document that certifies nothing), and its items name the document's ``source``, ``linkable``
   and ``einvoice_id``;
3. the candidates of a new draft carry their olives' kg and the gross total of their charges;
4. the list says which invoices a certifying credit note reversed (``credited``);
5. the series name the document types they are the default of (``default_for``).
"""

import threading
from datetime import date, timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    Campaign,
    Counter,
    EInvoice,
    EInvoiceSeries,
    FiscalDocument,
    OilSettlement,
    ReconciliationItem,
    UserProfile,
)
from oilmill.services import numbering, pricing, reconciliation
from oilmill.services.common import quantize
from oilmill.services.einvoicing import drafts, issue, rt
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import D, completed_partita, login, patch, post

R = UserProfile
URL = "/api/v1/einvoices/"
ITEMS_URL = "/api/v1/reconciliation/items/"
pytestmark = pytest.mark.django_db
LINES = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
REASON = "Storno per errore di prezzo"
NOT_STAFF = (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)


@pytest.fixture
def mill():
    return h.configure_mill()


def _now(monkeypatch, *args, client=None):
    moment = h.aware(*args)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    if client is not None:
        client.force_login(client.user)
    return moment


def _refused_to_others(client, url, **params):
    for role in NOT_STAFF:
        login(client, role)
        assert client.get(url, params).status_code == 403, role
    client.logout()
    assert client.get(url, params).status_code in (401, 403)


def _credited(einvoice):
    """``einvoice`` delivered, then reversed by a delivered credit note: ``(einvoice, note)``."""
    h.import_kind(einvoice, "RC")
    note, _warnings = drafts.credit_note(einvoice.id, {"reason": REASON}, actor=None)
    note = h.generated(note)
    h.import_kind(note, "RC", sdi_id=f"44{note.id:05d}")
    return EInvoice.objects.get(pk=einvoice.id), EInvoice.objects.get(pk=note.id)


# --- 1. the checks say a date before the last invoice of the series ---------------------------------------


def test_the_checks_say_a_date_before_the_last_invoice_of_the_series(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    customer = h.company_customer()
    last = h.generated(h.free_draft(customer, LINES, issued_on="2026-12-10"))
    assert drafts.number_text(last) == "A/1"
    # the office dates a TD01 of partite at its effettuazione, before A/1 (by default it would take
    # the day of A/1: test_einvoicing)
    ticket = h.closed_partita(customer, completed_at=h.aware(2026, 12, 3, 10, 0))
    draft = h.partita_draft([ticket], issued_on="2026-12-03")
    assert (draft.series.code, draft.issued_on) == ("A", date(2026, 12, 3))
    checks = office.get(f"{URL}{draft.id}/checks/")
    assert checks.status_code == 200, checks.json()
    assert checks.json()["errors"] == [{
        "status": 409, "code": "date_before_previous", "detail": issue.DATE_BEFORE_PREVIOUS, "field": "issued_on",
        "previous_number": "A/1", "previous_date": "2026-12-10",
    }]
    # the detail carries the same checks: the UI keeps the generation disabled while an error stands
    detail = office.get(f"{URL}{draft.id}/").json()
    assert [error["code"] for error in detail["checks"]["errors"]] == ["date_before_previous"]
    # the generation refuses it as the checks said, and takes no number
    refused = post(office, f"{URL}{draft.id}/generate/", {})
    assert (refused.status_code, refused.json()["code"], refused.json()["previous_number"],
            refused.json()["previous_date"], refused.json()["field"]) == (409, "date_before_previous", "A/1", "2026-12-10",
                                                                         "issued_on")
    assert EInvoice.objects.get(pk=draft.id).number is None
    assert Counter.objects.get(key=issue.series_key(last.series, 2026)).value == 1
    # in its own series a deferred invoice of the same days follows nothing
    deferred = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 12, 4, 10, 0))],
                               document_type="TD24")
    assert deferred.series.code == "D"
    assert "date_before_previous" not in [error["code"] for error in issue.checks(deferred)["errors"]]
    # the day of the last invoice is not before it
    assert patch(office, f"{URL}{draft.id}/", {"issued_on": "2026-12-10"}).status_code == 200
    assert office.get(f"{URL}{draft.id}/checks/").json()["errors"] == []
    assert patch(office, f"{URL}{draft.id}/", {"issued_on": "2026-12-12"}).status_code == 200
    generated = post(office, f"{URL}{draft.id}/generate/", {})
    assert (generated.status_code, generated.json()["number_text"]) == (200, "A/2")
    # a rejected invoice keeps its number and date: its new sending is never refused for A/2 after it
    h.import_kind(last, "NS", errors=[("00305", "IdFiscaleIVA del cessionario non valido")])
    again = office.get(f"{URL}{last.id}/checks/")
    assert again.status_code == 200 and again.json()["errors"] == []
    assert post(office, f"{URL}{last.id}/regenerate/", {}).status_code == 200
    # a generated invoice has no checks; the others never read them
    assert office.get(f"{URL}{draft.id}/checks/").json()["code"] == "document_immutable"
    _refused_to_others(client, f"{URL}{draft.id}/checks/")


@pytest.mark.django_db(transaction=True)
def test_the_generation_reads_the_previous_date_again_under_the_counter(monkeypatch):
    """Both drafts pass the checks while the series is empty; the later one takes the counter
    first and holds it: the earlier one waits for it, then finds A/1 after its date (409, no
    number), although its own checks, read without a lock, had found nothing. Two customers: the
    generations of one customer follow one another at its row (credits.lock_customer), before the
    checks."""
    h.reseed()
    h.configure_mill()
    _now(monkeypatch, 2026, 12, 14, 10, 0)
    late = h.free_draft(h.company_customer(), LINES, issued_on="2026-12-10")
    early = h.free_draft(h.private_customer(), LINES, issued_on="2026-12-09")
    held = threading.Event()
    allocate, checks = numbering.allocate, issue.checks
    unlocked = {}

    def slow_allocate(key, floor=0):
        value = allocate(key, floor=floor)
        if threading.current_thread().name == "late" and key.startswith("einvoice:A:") and not held.is_set():
            held.set()
            threading.Event().wait(1.0)  # holds the series' counter while the earlier draft generates
        return value

    def recorded_checks(einvoice, **kwargs):
        result = checks(einvoice, **kwargs)
        unlocked.setdefault(threading.current_thread().name, [error["code"] for error in result["errors"]])
        return result

    monkeypatch.setattr(numbering, "allocate", slow_allocate)
    monkeypatch.setattr(issue, "checks", recorded_checks)
    errors = []

    def run(name, einvoice_id):
        close_old_connections()
        try:
            if name == "early":
                assert held.wait(timeout=10)
            issue.generate(einvoice_id, actor=None)
        except Exception as exc:  # noqa: BLE001 (reported below)
            errors.append((name, exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(name, pk), name=name) for name, pk in (("late", late.id), ("early", early.id))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert unlocked == {"late": [], "early": []}  # the checks without a lock saw no previous invoice
    assert [(name, exc.code, exc.extra["previous_number"], exc.extra["previous_date"]) for name, exc in errors] == [
        ("early", "date_before_previous", "A/1", "2026-12-10")]
    assert (EInvoice.objects.get(pk=late.id).number, EInvoice.objects.get(pk=early.id).number) == (1, None)
    assert EInvoice.objects.get(pk=early.id).status == EInvoice.STATUS_DRAFT
    assert Counter.objects.get(key="einvoice:A:2026").value == 1  # the refused generation consumed nothing


# --- 2. the reconciliation never offers what the document refuses -----------------------------------------


def _legacy_item(document, code=reconciliation.DOCUMENT_UNMATCHED):
    """An item opened before the detectors skipped the document (or by another code)."""
    return ReconciliationItem.objects.create(
        code=code, subject_key=reconciliation.subject_key("document", document.id),
        campaign=Campaign.for_date(document.issued_on), customer_id=document.customer_id, document=document,
        details={"document_id": document.id, "amount": str(document.amount), "cause": "no_match"},
    )


def test_the_reconciliation_never_offers_what_the_document_refuses(monkeypatch, client, mill):
    admin = login(client, R.ROLE_ADMIN)
    customer = h.company_customer()
    loose = h.generated(h.free_draft(customer, LINES))  # an SdI invoice that pays nothing and bills no partita
    h.import_kind(loose, "RC")
    reversed_, note = _credited(h.generated(h.free_draft(customer, LINES)))
    manual = post(admin, "/api/v1/fiscal-documents/", {
        "kind": "invoice", "number": "FT-77", "issued_on": timezone.localdate().isoformat(), "amount": "120.00",
        "customer_id": customer.id}).json()
    sale, _warnings = rt.record({"rt_serial": "99MEY123456", "number": "0042-0007", "amount_cash": "30.00",
                                 "amount_electronic": "20.00", "customer_id": customer.id}, actor=None)
    returned, _warnings = rt.record({"rt_serial": "99MEY123456", "number": "0042-0008", "amount_cash": "10.00",
                                     "rt_document_kind": "return", "rt_original_id": sale.id, "customer_id": customer.id},
                                    actor=None)
    later = timezone.now() + timedelta(days=30)
    monkeypatch.setattr(timezone, "now", lambda: later)
    reconciliation.scan()
    admin.force_login(admin.user)
    unmatched = {item.document_id: item for item in ReconciliationItem.objects.filter(
        code=reconciliation.DOCUMENT_UNMATCHED, status=ReconciliationItem.STATUS_OPEN)}
    assert {loose.fiscal_document_id, manual["id"]} <= set(unmatched)
    assert note.fiscal_document_id not in unmatched and returned.id not in unmatched  # the detectors skip them
    # items opened before (or by hand): the actions follow the document all the same
    _legacy_item(FiscalDocument.objects.get(pk=note.fiscal_document_id))
    _legacy_item(returned)
    _legacy_item(FiscalDocument.objects.get(pk=loose.fiscal_document_id), code=reconciliation.DOCUMENT_AMOUNT_MISMATCH)

    def rows(client_):
        response = client_.get(ITEMS_URL, {"page_size": 50})
        assert response.status_code == 200, response.json()
        return {(row["code"], row["document"]["id"]): row for row in response.json()["results"] if row["document"]}

    listed = rows(admin)
    unmatched_code, mismatch_code = reconciliation.DOCUMENT_UNMATCHED, reconciliation.DOCUMENT_AMOUNT_MISMATCH
    actions = {key: row["actions"] for key, row in listed.items()}
    assert actions[(unmatched_code, manual["id"])] == ["link_credit", "link_payment", "void_document", "close"]
    # an SdI invoice: its partite are those it bills, its credit note voids it; a payment may still name it
    assert actions[(unmatched_code, loose.fiscal_document_id)] == ["link_payment", "close"]
    assert actions[(mismatch_code, loose.fiscal_document_id)] == ["open_document", "close"]
    # a credit note certifies nothing and keeps its links; an RT return certifies nothing
    assert actions[(unmatched_code, note.fiscal_document_id)] == ["close"]
    assert actions[(unmatched_code, returned.id)] == ["void_document", "close"]
    # what the document allows, as the fiscal documents say it
    fields = ("source", "linkable", "einvoice_id")
    documents = {key[1]: {name: row["document"][name] for name in fields} for key, row in listed.items()}
    assert documents[loose.fiscal_document_id] == {"source": "sdi", "linkable": True, "einvoice_id": loose.id}
    assert documents[note.fiscal_document_id] == {"source": "sdi", "linkable": False, "einvoice_id": note.id}
    assert documents[returned.id] == {"source": returned.source, "linkable": False, "einvoice_id": None}
    assert documents[manual["id"]] == {"source": "manual", "linkable": True, "einvoice_id": None}
    for document_id, fields_ in documents.items():
        detail = admin.get(f"/api/v1/fiscal-documents/{document_id}/").json()
        assert {name: detail[name] for name in fields} == fields_
    # what was dropped would have been refused
    delivered = h.closed_partita(customer)
    OilSettlement.objects.create(ticket=delivered, payment_mode="cash", amount_total=D("104.00"), amount_due_cash=D("104.00"))
    link = post(admin, f"/api/v1/fiscal-documents/{loose.fiscal_document_id}/credits/",
                {"ticket_id": delivered.id, "amount": "1.00"})
    assert (link.status_code, link.json()["code"]) == (409, "einvoice_links_immutable")
    void = post(admin, f"/api/v1/fiscal-documents/{loose.fiscal_document_id}/void/",
                {"void_kind": "entry_error", "reason": "Inserita per errore"})
    assert (void.status_code, void.json()["code"]) == (409, "einvoice_credit_note_required")
    # the office: the same refusals, without the administrators' actions
    office = login(client, R.ROLE_OFFICE)
    actions = {key: row["actions"] for key, row in rows(office).items()}
    assert (actions[(unmatched_code, manual["id"])], actions[(unmatched_code, loose.fiscal_document_id)],
            actions[(unmatched_code, note.fiscal_document_id)], actions[(unmatched_code, returned.id)]) == (
        ["link_credit", "link_payment"], ["link_payment"], [], [])
    # the e-invoices' documents cost no query each
    with CaptureQueriesContext(connection) as few:
        count = len(office.get(ITEMS_URL, {"page_size": 50}).json()["results"])
    for _n in range(3):
        _legacy_item(FiscalDocument.objects.get(pk=h.generated(h.free_draft(customer, LINES)).fiscal_document_id))
    with CaptureQueriesContext(connection) as more:
        assert len(office.get(ITEMS_URL, {"page_size": 50}).json()["results"]) == count + 3
    assert len(more.captured_queries) == len(few.captured_queries)
    # closed, an item offers nothing; its document is named the same way
    admin = login(client, R.ROLE_ADMIN)
    closed = post(admin, f"{ITEMS_URL}{unmatched[loose.fiscal_document_id].id}/close/",
                  {"reason": "Fattura di un servizio senza partita"})
    assert closed.status_code == 200, closed.json()
    assert (closed.json()["actions"], closed.json()["document"]["einvoice_id"]) == ([], loose.id)
    _refused_to_others(client, ITEMS_URL)


# --- 3. the candidates carry their kg and the gross of their charges -------------------------------------


def test_the_candidates_name_their_olives_and_the_gross_of_their_charges(client, mill):
    office = login(client, R.ROLE_OFFICE)
    customer = h.company_customer()
    closed = h.closed_partita(customer)  # 520 kg at 0,20 €/kg, closed: 104,00 € VAT included
    open_charges = completed_partita(customer)  # 1 523,457 kg at 0,15 €/kg, still open: 228,52 € so far
    url = f"{URL}candidates/"
    response = office.get(url, {"customer_id": customer.id, "source": "partita"})
    assert response.status_code == 200, response.json()
    rows = {row["ticket_id"]: row for row in response.json()["results"]}
    assert (rows[closed.id]["olives_kg"], rows[closed.id]["charges_total"]) == ("520.000", "104.00")
    assert (rows[open_charges.id]["olives_kg"], rows[open_charges.id]["charges_total"]) == ("1523.460", "228.52")
    # what the summary of each partita says
    for ticket in (closed, open_charges):
        assert rows[ticket.id]["charges_total"] == str(quantize(pricing.summary(ticket)["total_gross"]))
    # a constant number of queries, closed and open partite, weighings and drafts alike
    with CaptureQueriesContext(connection) as few:
        office.get(url, {"customer_id": customer.id})
    for _n in range(2):
        completed_partita(customer)
        h.partita_draft([h.closed_partita(customer, nets=("300.000", "220.500"))])
    with CaptureQueriesContext(connection) as more:
        assert len(office.get(url, {"customer_id": customer.id}).json()["results"]) == 6
    assert len(more.captured_queries) == len(few.captured_queries)
    # the self-invoice's candidates too
    producer = h.producer()
    molenda = h.closed_partita(producer)
    OilSettlement.objects.create(ticket=molenda, payment_mode="oil", oil_produced_kg=D("80.00"), molenda_mode="value",
                                 molenda_rate=D("9.80"), molenda_kg_computed=D("4.80"), molenda_kg=D("4.80"),
                                 oil_returned_kg=D("75.20"), amount_total=D("104.00"), amount_settled_in_oil=D("47.04"),
                                 amount_due_cash=D("56.96"))
    oil = office.get(url, {"customer_id": producer.id, "source": "self_invoice"}).json()["results"]
    assert [(row["ticket_id"], row["olives_kg"], row["charges_total"], row["molenda_kg"]) for row in oil] == [
        (molenda.id, "520.000", "104.00", "4.800")]
    assert office.get(url, {"customer_id": customer.id, "source": "free"}).json()["code"] == "invalid_source"
    _refused_to_others(client, url, customer_id=customer.id)


# --- 4. the list says which invoices a credit note reversed ---------------------------------------------


def test_the_list_says_which_invoices_a_credit_note_reversed(client, mill):
    admin = login(client, R.ROLE_ADMIN)
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    reversed_, note = _credited(h.generated(h.partita_draft([ticket])))
    kept = h.generated(h.free_draft(customer, LINES))
    h.import_kind(kept, "RC")
    pending, _warnings = drafts.credit_note(kept.id, {"reason": REASON}, actor=None)  # a draft: it reverses nothing yet

    def credited(**params):
        response = admin.get(URL, {"page_size": 50, **params})
        assert response.status_code == 200, response.json()
        return {row["id"]: row["credited"] for row in response.json()["results"]}

    assert credited() == {reversed_.id: True, note.id: False, kept.id: False, pending.id: False}
    # the filters keep it: the partita's invoices (its original and its credit note), the search
    assert credited(ticket_id=ticket.id) == {reversed_.id: True, note.id: False}
    assert credited(q=drafts.number_text(reversed_)) == {reversed_.id: True}
    assert admin.get(f"{URL}{reversed_.id}/").json()["credited"] is True
    assert admin.get(f"{URL}{kept.id}/").json()["credited"] is False
    # no query per row
    with CaptureQueriesContext(connection) as few:
        admin.get(URL, {"page_size": 50})
    for _n in range(2):
        _credited(h.generated(h.free_draft(customer, LINES)))
    with CaptureQueriesContext(connection) as more:
        rows = credited()
    assert len(rows) == 8 and sum(rows.values()) == 3
    assert len(more.captured_queries) == len(few.captured_queries)
    _refused_to_others(client, URL)


# --- 5. the series name what they are the default of -----------------------------------------------------


def test_the_series_name_the_types_they_are_the_default_of(client):
    office = login(client, R.ROLE_OFFICE)
    url = f"{URL}series/"

    def defaults():
        response = office.get(url)
        assert response.status_code == 200
        return {row["code"]: (row["self_invoice"], row["default_for"]) for row in response.json()}

    # WH-C (0122): AS numbers the invoices on the members' behalf, chosen by its service, the default of nothing; the
    # office does not see it
    assert defaults() == {"A": (False, ["TD01"]), "AF": (True, ["TD01"]), "D": (False, ["TD24"])}
    admin_rows = login(Client(), R.ROLE_ADMIN).get(url).json()
    assert {row["code"]: (row["self_invoice"], row["default_for"]) for row in admin_rows}["AS"] == (True, [])
    # the same rule as the drafts
    listed = defaults()
    for self_invoice, kinds in drafts.DRAFT_TYPES.items():
        for kind in kinds:
            code = drafts.series_for(None, kind, self_invoice=self_invoice).code
            assert listed[code][0] is self_invoice and kind in listed[code][1], (self_invoice, kind)
    # a series of the office's own is the default of nothing while A and D number the types
    EInvoiceSeries.objects.create(code="B", description="Fatture del punto vendita", document_types=["TD01", "TD24"])
    assert defaults()["B"] == (False, [])
    # without D the TD24 goes to A, as a draft does
    EInvoiceSeries.objects.filter(code="D").update(is_active=False)
    assert (defaults()["A"], defaults()["D"]) == ((False, ["TD01", "TD24"]), (False, []))
    assert drafts.series_for(None, EInvoice.TD24, self_invoice=False).code == "A"
    # without A either, the first by code that numbers the type
    EInvoiceSeries.objects.filter(code="A").update(is_active=False)
    assert defaults()["B"] == (False, ["TD01", "TD24"])
    assert drafts.series_for(None, EInvoice.TD01, self_invoice=False).code == "B"
    _refused_to_others(client, url)
