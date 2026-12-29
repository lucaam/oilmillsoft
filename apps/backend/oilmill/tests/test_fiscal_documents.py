"""Fiscal documents: invoices and commercial documents linked to credits and payments
(WP-PAG+ADM-5, docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.6: ADM5-P04, ADM5-P05,
ADM5-P06)."""

from datetime import date, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, FiscalDocument, FiscalDocumentCredit, PartitaCredit, ReconciliationItem
from oilmill.services import credits
from oilmill.tests.credit_helpers import D, R, collected_partita, commercial, login, patch, pay, post, put, residual
from oilmill.tests.factories import (
    CustomerFactory,
    FiscalDocumentCreditFactory,
    FiscalDocumentFactory,
    PartitaCreditFactory,
    PaymentFactory,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def _items(code, status="open"):
    return ReconciliationItem.objects.filter(code=code, status=status)


def _invoice(client, customer, *, amount="228.52", issued_on=date(2026, 11, 12), links=()):
    return post(client, "/api/v1/fiscal-documents/", {
        "kind": "invoice", "number": "FT 2026/0042", "issued_on": issued_on.isoformat(), "amount": amount,
        "customer_id": customer.id, "credits": [{"credit_id": credit.id, "amount": share} for credit, share in links],
    })


# --- ADM5-P04: invoice and bank transfer -------------------------------------------------------------


def test_p04_invoice_then_bank_transfer_then_a_second_payment(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory(vat_number="01234567890")
    _ticket, credit = collected_partita(customer)

    created = _invoice(office, customer, links=[(credit, "228.52")])
    assert created.status_code == 201
    invoice = created.json()
    assert (invoice["kind"], invoice["amount"], invoice["linked_amount"], invoice["links_count"]) == ("invoice", "228.52", "228.52", 1)
    assert invoice["credits"][0]["credit_id"] == credit.id
    credit.refresh_from_db()
    assert credit.due_date == date(2026, 12, 12)  # 30 days from the invoice (B2B, R11)

    transfer = pay(office, customer, "228.52", method="bank_transfer", fiscal_document_id=invoice["id"], reference="TRN 1")
    assert transfer.status_code == 201
    assert not ReconciliationItem.objects.filter(status="open").exists()
    assert residual(credit) == "0.00"
    assert FiscalDocumentCredit.objects.filter(document_id=invoice["id"]).count() == 1  # not linked twice

    second = pay(office, customer, "50.00", method="bank_transfer", fiscal_document_id=invoice["id"]).json()
    (item,) = _items("DOCUMENT_AMOUNT_MISMATCH")
    assert item.subject_key == f"document:{invoice['id']}"
    assert item.details == {"document_id": invoice["id"], "amount": "228.52", "paid": "278.52", "difference": "50.00"}

    admin = login(client, R.ROLE_ADMIN)
    assert post(admin, f"/api/v1/payments/{second['id']}/void/", {"void_kind": "entry_error", "reason": "Bonifico doppio"}).status_code == 200
    item.refresh_from_db()
    assert item.status == "resolved"


def test_links_never_exceed_the_document_and_match_its_customer(office):
    customer = CustomerFactory()
    _ticket, credit = collected_partita(customer)
    over = _invoice(office, customer, amount="100.00", links=[(credit, "100.01")])
    assert (over.status_code, over.json()["code"]) == (400, "link_exceeds_document")
    stranger = PartitaCreditFactory()
    mismatch = _invoice(office, customer, links=[(stranger, "10.00")])
    assert (mismatch.status_code, mismatch.json()["code"]) == (400, "document_customer_mismatch")
    assert not FiscalDocument.objects.exists()

    document = _invoice(office, customer, amount="100.00").json()
    url = f"/api/v1/fiscal-documents/{document['id']}/credits/"
    assert post(office, url, {"credit_id": credit.id, "amount": "100.01"}).json()["code"] == "link_exceeds_document"
    linked = post(office, url, {"credit_id": credit.id, "amount": "60.00"})
    assert linked.status_code == 201
    assert post(office, url, {"credit_id": credit.id, "amount": "10.00"}).json()["code"] == "link_exists"
    assert post(office, url, {"credit_id": stranger.id, "amount": "10.00"}).json()["code"] == "document_customer_mismatch"

    unlinked = office.delete(f"{url}{linked.json()['link_id']}/")
    assert unlinked.status_code == 200 and unlinked.json()["links_count"] == 0
    assert AuditEvent.objects.filter(event_type="fiscal_document.unlinked", actor=office.user).count() == 1


def test_a_duplicate_document_is_refused(office):
    customer = CustomerFactory()
    body = {**commercial(number="0012-0099", rt_serial="80E1"), "amount": "27.00", "customer_id": customer.id}
    assert post(office, "/api/v1/fiscal-documents/", body).status_code == 201
    again = post(office, "/api/v1/fiscal-documents/", body)
    assert (again.status_code, again.json()["code"]) == (409, "document_duplicate")
    other_register = post(office, "/api/v1/fiscal-documents/", {**body, "rt_serial": "80E2"})
    assert other_register.status_code == 201  # another cash register: another document


# --- ADM5-P05: a document without a match ----------------------------------------------------------


def test_p05_an_unmatched_invoice_after_the_grace_days_then_linked(office):
    customer = CustomerFactory()
    today = timezone.localdate()
    on_time = _invoice(office, customer, issued_on=today - timedelta(days=7)).json()
    late = post(office, "/api/v1/fiscal-documents/", {
        "kind": "invoice", "number": "FT 2026/0043", "issued_on": (today - timedelta(days=8)).isoformat(),
        "amount": "228.52", "customer_id": customer.id,
    }).json()
    (item,) = _items("DOCUMENT_UNMATCHED")
    assert item.subject_key == f"document:{late['id']}" and item.details["cause"] == "no_match"
    assert not _items("DOCUMENT_UNMATCHED").filter(document_id=on_time["id"]).exists()

    _ticket, credit = collected_partita(customer)
    linked = post(office, f"/api/v1/fiscal-documents/{late['id']}/credits/", {"credit_id": credit.id, "amount": "228.52"})
    assert linked.status_code == 201
    item.refresh_from_db()
    assert item.status == "resolved"


def test_p05_the_grace_days_run_with_the_clock(monkeypatch):
    from oilmill.services import reconciliation

    document = FiscalDocumentFactory(kind="invoice", issued_on=date(2026, 11, 10), amount=D("100.00"))
    monkeypatch.setattr(timezone, "localdate", lambda *args, **kwargs: date(2026, 11, 17))
    reconciliation.refresh(document=document)
    assert not _items("DOCUMENT_UNMATCHED").exists()  # 7 days: still within the grace
    monkeypatch.setattr(timezone, "localdate", lambda *args, **kwargs: date(2026, 11, 18))
    reconciliation.refresh(document=document)
    assert _items("DOCUMENT_UNMATCHED").get().document_id == document.id


def test_p05_a_document_linked_only_to_cancelled_credits_is_unmatched(office):
    link = FiscalDocumentCreditFactory(document__issued_on=timezone.localdate())
    credit = link.credit
    credit.status = PartitaCredit.STATUS_CANCELLED
    credit.save(update_fields=["status"])
    from oilmill.services import reconciliation

    reconciliation.refresh(document=link.document)
    (item,) = _items("DOCUMENT_UNMATCHED")
    assert item.details["cause"] == "cancelled_credits"


# --- ADM5-P06: voiding a document ----------------------------------------------------------------


def test_p06_a_voided_document_reopens_its_payments_items(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    _ticket, credit = collected_partita(customer)
    payment = pay(office, customer, "27.00").json()
    document_id = payment["fiscal_document_id"]
    assert not _items("PAYMENT_WITHOUT_DOCUMENT").exists()

    assert post(office, f"/api/v1/fiscal-documents/{document_id}/void/", {"void_kind": "entry_error", "reason": "Numero sbagliato"}).status_code == 403
    url = f"/api/v1/fiscal-documents/{document_id}/"
    assert put(office, url, {"number": "X"}).status_code == 405
    assert patch(office, url, {"number": "X"}).status_code == 405
    assert office.delete(url).status_code == 405

    admin = login(client, R.ROLE_ADMIN)
    assert post(admin, f"/api/v1/fiscal-documents/{document_id}/void/", {"void_kind": "entry_error"}).json()["code"] == "reason_required"
    voided = post(admin, f"/api/v1/fiscal-documents/{document_id}/void/", {"void_kind": "entry_error", "reason": "Numero sbagliato"})
    assert voided.status_code == 200 and voided.json()["voided"] is True
    (item,) = _items("PAYMENT_WITHOUT_DOCUMENT")
    assert item.payment_id == payment["id"]
    event = AuditEvent.objects.get(event_type="fiscal_document.voided")
    assert event.actor == admin.user and event.payload["payment_ids"] == [payment["id"]]
    again = post(admin, f"/api/v1/fiscal-documents/{document_id}/void/", {"void_kind": "entry_error", "reason": "Numero sbagliato"})
    assert (again.status_code, again.json()["code"]) == (409, "document_voided")

    # the same number can be issued again once the wrong one is voided; linking it closes the item
    number = FiscalDocument.objects.get(pk=document_id).number
    relinked = post(admin, f"/api/v1/payments/{payment['id']}/fiscal-document/", {"fiscal_document": commercial(number=number)})
    assert relinked.status_code == 200
    item.refresh_from_db()
    assert item.status == "resolved"
    account = admin.get(f"/api/v1/customers/{customer.id}/account/").json()
    assert [document["voided"] for document in account["credits"][0]["documents"]] == [True, False]
    assert credits.residual_of(credit) == D("201.52")


# --- reads -------------------------------------------------------------------------------------------


def test_the_list_filters_and_the_detail(office):
    customer = CustomerFactory()
    linked = FiscalDocumentCreditFactory(document__customer=customer).document
    alone = FiscalDocumentFactory(customer=customer, kind="invoice")
    nobody = FiscalDocumentFactory(customer=None)
    FiscalDocumentFactory(customer=CustomerFactory())
    PaymentFactory(customer=customer, fiscal_document=linked)

    ids = lambda url: [row["id"] for row in office.get(url).json()["results"]]  # noqa: E731
    assert set(ids(f"/api/v1/fiscal-documents/?customer_id={customer.id}")) == {linked.id, alone.id}
    assert set(ids(f"/api/v1/fiscal-documents/?for_customer={customer.id}")) == {linked.id, alone.id, nobody.id}
    assert ids(f"/api/v1/fiscal-documents/?customer_id={customer.id}&kind=invoice") == [alone.id]
    assert ids(f"/api/v1/fiscal-documents/?customer_id={customer.id}&unlinked=1") == [alone.id]
    detail = office.get(f"/api/v1/fiscal-documents/{linked.id}/").json()
    assert (detail["paid_amount"], detail["linked_amount"], detail["payments_count"]) == ("27.00", "27.00", 1)
    assert [payment["amount"] for payment in detail["payments"]] == ["27.00"]
    assert detail["credits"][0]["credit_status"] == "open"


def test_the_commercial_document_of_a_counter_sale_is_paid_by_the_sale(office):
    from oilmill.tests import retail_helpers

    run, _fmt, article, _item = retail_helpers.counter(units=5)
    sale = retail_helpers.sold(run, article, 2, amount_cash="10.00", amount_electronic="14.00")
    rows = {row["id"]: row for row in office.get("/api/v1/fiscal-documents/").json()["results"]}
    row = rows[sale.fiscal_document_id]
    assert (row["paid_amount"], row["retail_sales_amount"], row["retail_sales_count"]) == ("24.00", "24.00", 1)
    unlinked = [row["id"] for row in office.get("/api/v1/fiscal-documents/?unlinked=1").json()["results"]]
    assert sale.fiscal_document_id not in unlinked
    detail = office.get(f"/api/v1/fiscal-documents/{sale.fiscal_document_id}/").json()
    assert detail["retail_sales"] == [{"id": sale.id, "sold_on": sale.sold_on.isoformat(), "amount": "24.00",
                                       "status": "confirmed"}]


@pytest.mark.parametrize("role, sees", [(R.ROLE_OFFICE, False), (R.ROLE_ADMIN, True), (R.ROLE_SUPERUSER, True)])
def test_the_document_of_an_invoice_for_a_member_is_for_the_admins_only(client, role, sees):
    from oilmill.models import EInvoice, EInvoiceSeries
    from oilmill.tests.factories import EInvoiceFactory

    member = EInvoiceFactory(generated=True, source=EInvoice.SOURCE_MEMBER_SETTLEMENT,
                             series=EInvoiceSeries.objects.get(code="AS")).fiscal_document
    # outside the series AS (deactivated, replaced) it is still a member's: the source decides
    elsewhere = EInvoiceFactory(generated=True, source=EInvoice.SOURCE_MEMBER_SETTLEMENT)
    other = EInvoiceFactory(generated=True).fiscal_document
    assert elsewhere.series.code != "AS"
    user = login(client, role)
    listed = {row["id"] for row in user.get("/api/v1/fiscal-documents/").json()["results"]}
    assert listed == ({member.id, elsewhere.fiscal_document_id, other.id} if sees else {other.id})
    for document_id in (member.id, elsewhere.fiscal_document_id):
        detail = user.get(f"/api/v1/fiscal-documents/{document_id}/")
        assert (detail.status_code, detail.json().get("code")) == ((200, None) if sees else (404, "not_found"))



def test_the_office_gets_not_found_for_a_hidden_fiscal_document(client):
    from oilmill.models import EInvoice, Payment
    from oilmill.tests.factories import EInvoiceFactory

    member = EInvoiceFactory(generated=True, source=EInvoice.SOURCE_MEMBER_SETTLEMENT, self_invoice=True)
    hidden, customer = member.fiscal_document, member.customer
    ticket, credit = collected_partita(customer)
    link = FiscalDocumentCreditFactory(document=hidden, credit=credit, amount=D("1.00"))
    payment = PaymentFactory(customer=customer)
    office = login(client, R.ROLE_OFFICE)

    def answers(document_id, link_id):
        calls = (
            pay(office, customer, "1.00", fiscal_document_id=document_id),
            post(office, f"/api/v1/fiscal-documents/{document_id}/credits/", {"ticket_id": ticket.id, "amount": "1.00"}),
            office.delete(f"/api/v1/fiscal-documents/{document_id}/credits/{link_id}/"),
            post(office, f"/api/v1/payments/{payment.id}/fiscal-document/", {"fiscal_document_id": document_id}),
        )
        return [(response.status_code, response.json()["code"]) for response in calls]

    assert answers(hidden.id, link.id) == answers(999999, 999999) == [
        (400, "document_not_found"), (404, "not_found"), (404, "not_found"), (400, "document_not_found")]
    assert not Payment.objects.filter(fiscal_document=hidden).exists()
    assert FiscalDocumentCredit.objects.filter(document=hidden).count() == 1
    assert not AuditEvent.objects.filter(event_type__in=["payment.recorded", "fiscal_document.linked",
                                                         "fiscal_document.unlinked", "payment.document_linked"]).exists()
    admin = login(client, R.ROLE_ADMIN)  # it sees the document: the answer of its state
    linked = post(admin, f"/api/v1/fiscal-documents/{hidden.id}/credits/", {"ticket_id": ticket.id, "amount": "1.00"})
    assert (linked.status_code, linked.json()["code"]) == (409, "document_not_linkable")


def test_the_documents_list_has_the_standard_pagination(office):
    customer = CustomerFactory()
    for _ in range(3):
        FiscalDocumentFactory(customer=customer)
    body = office.get("/api/v1/fiscal-documents/", {"customer_id": customer.id, "page_size": 2}).json()
    assert sorted(body) == ["count", "next", "previous", "results"]
    assert (body["count"], len(body["results"]), body["previous"]) == (3, 2, None)
    assert body["next"] == f"http://testserver/api/v1/fiscal-documents/?customer_id={customer.id}&page=2&page_size=2"


def test_the_list_costs_the_same_queries_with_1_and_20_documents(office):
    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get("/api/v1/fiscal-documents/").status_code == 200
        return len(captured)

    FiscalDocumentFactory()
    one = queries()
    for _ in range(19):
        document = FiscalDocumentCreditFactory().document
        PaymentFactory(customer=document.customer, fiscal_document=document)
    assert queries() == one
