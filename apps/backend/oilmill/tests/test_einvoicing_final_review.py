"""WG-F, the final review of the wave G fix round (the e-invoicing part; the lock orders are in
test_wave_g_lock_order):

- MEDIO 3: a TD01 of partite is dated by default at its effettuazione, or at the date of the last
  numbered invoice of its series in that year when that is later, so the checks never refuse the
  default with ``date_before_previous``; the draft says so (``date_after_effettuazione``, info),
  ``invoice_late`` still runs from the effettuazione, a date the office gives is never changed,
  and the file states the effettuazione in its Causale (art. 21 c. 2 lett. g-bis DPR 633/72): the
  days of the payments only (art. 6 c. 3; the molenda's oil at the delivery is one), since an
  invoice issued before any payment effects the operation itself, at its date (art. 6 c. 4);
- BASSO 6: a change of the type alone moves the date and the series to the new type's defaults
  only while they are the previous type's defaults: what the office chose stays, and a free draft
  switched to TD01 keeps its date.
"""

from datetime import date

import pytest
from django.utils import timezone

from oilmill.models import EInvoice, UserProfile
from oilmill.services import credits, pricing
from oilmill.services.einvoicing import drafts, issue, schema
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import collected_partita, login, patch, post
from oilmill.tests.factories import EInvoiceSeriesFactory

R = UserProfile
URL = "/api/v1/einvoices/"
CAUSALE = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"
DATA = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Data"
LINES = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
pytestmark = pytest.mark.django_db


@pytest.fixture
def mill():
    return h.configure_mill()


def _now(monkeypatch, *args, client=None):
    moment = h.aware(*args)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    if client is not None:
        client.force_login(client.user)
    return moment


def _codes(items):
    return [item["code"] for item in items]


def _by_code(items, code):
    return next(item for item in items if item["code"] == code)


def _paid(customer, ticket, credit, received_on):
    pricing.close(ticket, None)
    credit.refresh_from_db()
    credits.record_payment({
        "customer_id": customer.id, "amount": str(credit.amount_due), "method": "pos", "auto_allocate": False,
        "received_on": received_on, "allocations": [{"credit_id": credit.id, "amount": str(credit.amount_due)}],
        "document_pending_reason": "Fattura elettronica da emettere"}, actor=None)


# --- MEDIO 3: the default date of a TD01 after the last invoice of its series ------------------------


def test_a_td01_takes_the_date_of_the_last_invoice_of_its_series_and_states_its_effettuazione(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 20, 10, 0, client=office)
    customer = h.company_customer()
    last = h.generated(h.free_draft(customer, LINES, issued_on="2026-12-10"))
    assert (drafts.number_text(last), last.issued_on) == ("A/1", date(2026, 12, 10))
    # milled on 1/12, paid on 3/12: effected at the payment (art. 6 c. 3)
    ticket, credit = collected_partita(customer, completed_at=h.aware(2026, 12, 1, 10, 0))
    _paid(customer, ticket, credit, "2026-12-03")
    assert drafts.effettuazione(ticket) == (date(2026, 12, 3), date(2026, 12, 3))
    created = post(office, URL, {"source": "partita", "ticket_ids": [ticket.id]})
    assert created.status_code == 201, created.json()
    body = created.json()
    # the day of A/1, not the effettuazione before it: the default never fails the checks
    assert (body["series"], body["issued_on"]) == ("A", "2026-12-10")
    warning = {"code": "date_after_effettuazione", "severity": "info", "effettuazione": "2026-12-03",
               "previous_number": "A/1", "previous_date": "2026-12-10"}
    assert _by_code(body["warnings"], "date_after_effettuazione") == warning
    assert body["checks"]["errors"] == []
    assert _by_code(body["checks"]["warnings"], "date_after_effettuazione") == warning
    # the term of 12 days runs from the effettuazione, not from the invoice's date
    late = _by_code(body["checks"]["warnings"], "invoice_late")
    assert (late["days"], late["effettuazione"], late["ticket_id"]) == (17, "2026-12-03", ticket.id)
    generated = post(office, f"{URL}{body['id']}/generate/", {})
    assert generated.status_code == 200, generated.json()
    assert (generated.json()["number_text"], generated.json()["issued_on"]) == ("A/2", "2026-12-10")
    assert {"date_after_effettuazione", "invoice_late"} <= set(_codes(generated.json()["warnings"]))
    # art. 21 c. 2 lett. g-bis: the file states the effettuazione, and validates
    einvoice = EInvoice.objects.get(pk=body["id"])
    root = h.xml_of(einvoice)
    assert h.find(root, DATA) == "2026-12-10"
    assert "Data di effettuazione dell'operazione: 03/12/2026" in h.findall(root, CAUSALE)
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.3") == []


def test_an_unpaid_partita_states_no_effettuazione_while_the_date_warning_stays(monkeypatch, client, mill):
    """Not paid before the invoice: the invoice effects the service at its own date (art. 6 c. 4),
    so the Causale states no other day; the default date, ``date_after_effettuazione`` and
    ``invoice_late`` still read the operation's day (a convenience, drafts.effettuazione)."""
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 20, 10, 0, client=office)
    customer = h.company_customer()
    h.generated(h.free_draft(customer, LINES, issued_on="2026-12-10"))  # A/1
    ticket = h.closed_partita(customer, completed_at=h.aware(2026, 12, 3, 10, 0))
    assert drafts.payment_days(ticket) == []
    assert drafts.effettuazione(ticket) == (date(2026, 12, 3), date(2026, 12, 3))
    created = post(office, URL, {"source": "partita", "ticket_ids": [ticket.id]})
    assert created.status_code == 201, created.json()
    body = created.json()
    assert (body["series"], body["issued_on"]) == ("A", "2026-12-10")
    warning = {"code": "date_after_effettuazione", "severity": "info", "effettuazione": "2026-12-03",
               "previous_number": "A/1", "previous_date": "2026-12-10"}
    assert _by_code(body["warnings"], "date_after_effettuazione") == warning
    assert _by_code(body["checks"]["warnings"], "date_after_effettuazione") == warning
    late = _by_code(body["checks"]["warnings"], "invoice_late")
    assert (late["days"], late["effettuazione"], late["ticket_id"]) == (17, "2026-12-03", ticket.id)
    generated = post(office, f"{URL}{body['id']}/generate/", {})
    assert generated.status_code == 200, generated.json()
    assert (generated.json()["number_text"], generated.json()["issued_on"]) == ("A/2", "2026-12-10")
    assert {"date_after_effettuazione", "invoice_late"} <= set(_codes(generated.json()["warnings"]))
    einvoice = EInvoice.objects.get(pk=body["id"])
    root = h.xml_of(einvoice)
    assert h.find(root, DATA) == "2026-12-10"
    causale = " ".join(h.findall(root, CAUSALE))
    assert "effettuazione" not in causale and "03/12/2026" not in causale
    assert issue.effettuazione_days(einvoice, day=einvoice.issued_on) == []
    assert issue.effettuazione_text(einvoice, day=einvoice.issued_on) is None
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.3") == []


def test_the_effettuazione_is_stated_only_when_it_is_not_the_invoices_date(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    customer = h.company_customer()
    ticket = h.closed_partita(customer, completed_at=h.aware(2026, 12, 3, 10, 0))
    # no invoice in the series yet: the effettuazione, no warning, nothing in the Causale
    draft, warnings = drafts.create({"source": "partita", "ticket_ids": [ticket.id]}, actor=None)
    assert draft.issued_on == date(2026, 12, 3)
    assert "date_after_effettuazione" not in _codes(warnings) + _codes(issue.checks(draft)["warnings"])
    einvoice = h.generated(draft)
    causale = " ".join(h.findall(h.xml_of(einvoice), CAUSALE))
    assert "effettuazione" not in causale
    assert issue.effettuazione_text(einvoice, day=einvoice.issued_on) is None
    # a payment of another day and an unpaid operation: only the payment is stated (the invoice
    # effects the unpaid one, at its own date)
    paid, credit = collected_partita(customer, completed_at=h.aware(2026, 12, 1, 10, 0))
    _paid(customer, paid, credit, "2026-12-02")
    unpaid = h.closed_partita(customer, completed_at=h.aware(2026, 12, 4, 10, 0))
    two = h.partita_draft([paid, unpaid])
    assert two.issued_on == date(2026, 12, 4)  # A/1 of 3/12 is before: the effettuazione
    two = h.generated(two)
    assert drafts.number_text(two) == "A/2"
    causale = h.findall(h.xml_of(two), CAUSALE)
    assert "Data di effettuazione dell'operazione: 02/12/2026" in causale
    assert "04/12/2026" not in " ".join(causale)
    assert schema.validate(bytes(two.xml_file.content), "1.2.3") == []


def test_a_date_the_office_gives_is_never_changed(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    customer = h.company_customer()
    h.generated(h.free_draft(customer, LINES, issued_on="2026-12-10"))  # A/1
    ticket = h.closed_partita(customer, completed_at=h.aware(2026, 12, 3, 10, 0))
    before = h.partita_draft([ticket], issued_on="2026-12-03")
    assert before.issued_on == date(2026, 12, 3)  # the office's: the checks refuse it, nothing moves it
    assert _codes(issue.checks(before)["errors"]) == ["date_before_previous"]
    assert "date_after_effettuazione" not in _codes(issue.checks(before)["warnings"])
    drafts.delete(before.id, actor=None)
    later = h.partita_draft([ticket], issued_on="2026-12-12")
    assert later.issued_on == date(2026, 12, 12)
    after = _by_code(issue.checks(later)["warnings"], "date_after_effettuazione")
    assert (after["effettuazione"], after["previous_number"], after["previous_date"]) == ("2026-12-03", "A/1", "2026-12-10")
    # another series without invoices: the date stays the office's, the warning goes
    EInvoiceSeriesFactory(code="B", description="Seconda serie", document_types=["TD01", "TD24"])
    moved = patch(office, f"{URL}{later.id}/", {"series": "B"})
    assert (moved.status_code, moved.json()["series"], moved.json()["issued_on"]) == (200, "B", "2026-12-12")
    assert "date_after_effettuazione" not in _codes(moved.json()["warnings"]) + _codes(moved.json()["checks"]["warnings"])


def test_the_previous_years_invoices_never_move_the_default(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2027, 1, 8, 10, 0, client=office)
    customer = h.company_customer()
    h.generated(h.free_draft(customer, LINES, issued_on="2026-12-30"))  # A/1 of 2026
    ticket = h.closed_partita(customer, completed_at=h.aware(2027, 1, 4, 10, 0))
    draft, warnings = drafts.create({"source": "partita", "ticket_ids": [ticket.id]}, actor=None)
    assert draft.issued_on == date(2027, 1, 4) and "date_after_effettuazione" not in _codes(warnings)


# --- BASSO 6: a change of the type keeps what the office chose ---------------------------------------


def test_a_change_of_type_keeps_the_date_and_the_series_the_office_chose(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    customer = h.company_customer()
    november = h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))
    draft = h.partita_draft([november])
    assert (draft.series.code, draft.issued_on) == ("A", date(2026, 11, 25))
    # the office's date: a new type alone keeps it (the series A was the TD01's default: D)
    chosen = patch(office, f"{URL}{draft.id}/", {"issued_on": "2026-11-28"})
    assert chosen.status_code == 200, chosen.json()
    deferred = patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"})
    assert deferred.status_code == 200, deferred.json()
    assert (deferred.json()["series"], deferred.json()["issued_on"]) == ("D", "2026-11-28")
    # the office's series: a new type alone keeps it while it numbers the new type
    EInvoiceSeriesFactory(code="B", description="Seconda serie", document_types=["TD01", "TD24"])
    EInvoiceSeriesFactory(code="C", description="Solo immediate", document_types=["TD01"])
    assert patch(office, f"{URL}{draft.id}/", {"series": "B"}).json()["series"] == "B"
    immediate = patch(office, f"{URL}{draft.id}/", {"document_type": "TD01"})
    assert (immediate.json()["series"], immediate.json()["issued_on"]) == ("B", "2026-11-28")
    assert patch(office, f"{URL}{draft.id}/", {"series": "C"}).json()["series"] == "C"
    # a series that does not number the new type gives way to its default
    back = patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"})
    assert (back.json()["series"], back.json()["issued_on"]) == ("D", "2026-11-28")
    einvoice = EInvoice.objects.get(pk=draft.id)
    assert (einvoice.document_type, einvoice.series.code, einvoice.issued_on) == ("TD24", "D", date(2026, 11, 28))


def test_a_change_of_type_still_follows_the_defaults_it_was_left_at(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    customer = h.company_customer()
    november = h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))
    paid, credit = collected_partita(customer, completed_at=h.aware(2026, 11, 20, 10, 0))
    _paid(customer, paid, credit, "2026-11-27")
    draft = h.partita_draft([november, paid])
    assert (draft.series.code, draft.issued_on) == ("A", date(2026, 11, 27))  # the last payment
    deferred = patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"})
    assert (deferred.json()["series"], deferred.json()["issued_on"]) == ("D", "2026-11-25")  # the last operation
    immediate = patch(office, f"{URL}{draft.id}/", {"document_type": "TD01"})
    assert (immediate.json()["series"], immediate.json()["issued_on"]) == ("A", "2026-11-27")


def test_a_free_draft_switched_to_td01_keeps_its_date(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    customer = h.company_customer()
    # a TD24 dated by default (no DDT: today); a TD01 has no default of its own for free lines
    deferred, _warnings = drafts.create({"source": "free", "customer_id": customer.id, "lines": LINES,
                                         "document_type": "TD24"}, actor=None)
    assert (deferred.series.code, deferred.issued_on) == ("D", date(2026, 12, 3))
    immediate = patch(office, f"{URL}{deferred.id}/", {"document_type": "TD01"})
    assert immediate.status_code == 200, immediate.json()
    assert (immediate.json()["series"], immediate.json()["issued_on"]) == ("A", "2026-12-03")
    # a free TD01 with the office's date keeps it as a TD24
    own = h.free_draft(customer, LINES, issued_on="2026-12-01")
    switched = patch(office, f"{URL}{own.id}/", {"document_type": "TD24"})
    assert (switched.json()["series"], switched.json()["issued_on"]) == ("D", "2026-12-01")
    # a free TD01 without a date (the generation's) takes the TD24's default
    undated = h.free_draft(customer, LINES)
    assert undated.issued_on is None
    dated = patch(office, f"{URL}{undated.id}/", {"document_type": "TD24"})
    assert dated.json()["issued_on"] == "2026-12-03"


def test_the_type_change_is_refused_to_the_other_roles_and_validated(monkeypatch, client, mill):
    customer = h.company_customer()
    draft = h.free_draft(customer, LINES, issued_on=timezone.localdate().isoformat())
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER):
        assert patch(login(client, role), f"{URL}{draft.id}/", {"document_type": "TD24"}).status_code == 403, role
    client.logout()
    assert patch(client, f"{URL}{draft.id}/", {"document_type": "TD24"}).status_code in (401, 403)
    office = login(client, R.ROLE_OFFICE)
    refused = patch(office, f"{URL}{draft.id}/", {"document_type": "TD04"})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_document_type")
    assert EInvoice.objects.get(pk=draft.id).document_type == "TD01"
