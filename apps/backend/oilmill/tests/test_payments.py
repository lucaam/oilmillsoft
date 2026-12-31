"""Payments, the cash limit and the fiscal document of every payment (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.6: ADM5-P01 with payments AC-10…AC-15,
ADM5-P02, ADM5-P03, ADM5-P11, ADM5-P13)."""

import uuid
from datetime import date, timedelta

import pytest
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, FiscalDocument, FiscalDocumentCredit, Payment, ReconciliationItem
from oilmill.services import compliance, thresholds
from oilmill.tests.credit_helpers import (
    ADMIN_ROLES,
    ROLES,
    STAFF_ROLES,
    D,
    R,
    allocation,
    collected_partita,
    commercial,
    login,
    patch,
    pay,
    post,
    put,
    residual,
)
from oilmill.tests.factories import (
    AdminPolicyFactory,
    ByProductSaleFactory,
    CustomerFactory,
    FiscalDocumentFactory,
    PaymentFactory,
    RegulatoryThresholdFactory,
)

pytestmark = pytest.mark.django_db

REASON = "Registratore telematico guasto, scontrino domani"


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def _big_partita(customer, euros):
    """A collected partita owing ``euros`` (whole euros, 0,20 €/kg)."""
    kg = f"{D(euros) * 5:.3f}"
    return collected_partita(customer, nets=(kg,), price="0.2000")


# --- AC-10…AC-13: cash (R6) ----------------------------------------------------------------------


def test_ac10_cash_at_the_limit_is_refused_and_just_below_accepted(office):
    customer = CustomerFactory()
    refused = pay(office, customer, "5000.00")
    assert refused.status_code == 400
    assert (refused.json()["code"], refused.json()["limit"]) == ("cash_limit", "5000.00")
    assert not Payment.objects.exists() and not FiscalDocument.objects.exists()

    accepted = pay(office, customer, "4999.99")
    assert accepted.status_code == 201
    assert (accepted.json()["amount"], accepted.json()["method"]) == ("4999.99", "cash")


def test_ac10_the_limit_is_the_one_in_force_on_the_day_received(office):
    RegulatoryThresholdFactory(code=thresholds.CASH_LIMIT, value=D("2000"), unit="EUR", period="operation",
                               valid_from=date(2020, 1, 1))
    customer = CustomerFactory()
    old = date(2022, 12, 31)
    refused = pay(office, customer, "2000.00", received_on=old.isoformat(), fiscal_document=commercial(issued_on=old))
    assert (refused.status_code, refused.json()["limit"]) == (400, "2000.00")
    new = date(2023, 1, 1)
    assert pay(office, customer, "2000.00", received_on=new.isoformat(), fiscal_document=commercial(issued_on=new)).status_code == 201


def test_ac11_the_cash_of_one_partita_never_reaches_the_limit(office):
    customer = CustomerFactory()
    _ticket, credit = _big_partita(customer, 6000)
    assert pay(office, customer, "3000.00", allocations=allocation(credit, "3000.00")).status_code == 201

    refused = pay(office, customer, "2000.00", allocations=allocation(credit, "2000.00"))
    assert refused.status_code == 400
    assert (refused.json()["code"], refused.json()["credit_id"]) == ("cash_limit", credit.id)

    card = pay(office, customer, "2000.00", method="pos", allocations=allocation(credit, "2000.00"))
    assert card.status_code == 201
    assert residual(credit) == "1000.00"


def test_ac12_cash_split_over_two_partite_asks_a_confirmation_with_a_note(office):
    customer = CustomerFactory()
    _x, first = _big_partita(customer, 3000)
    _y, second = _big_partita(customer, 2500)
    assert pay(office, customer, "3000.00", allocations=allocation(first, "3000.00")).status_code == 201

    body = {"allocations": allocation(second, "2500.00")}
    asked = pay(office, customer, "2500.00", **body)
    assert asked.status_code == 409
    data = asked.json()
    assert data["code"] == "confirmation_required"
    today = timezone.localdate()
    assert data["warnings"] == [{"code": "cash_split_suspect", "severity": "warning", "total": "5500.00", "limit": "5000.00",
                                 "window_days": 7, "window_from": (today - timedelta(days=7)).isoformat(),
                                 "window_to": (today + timedelta(days=7)).isoformat()}]
    assert Payment.objects.count() == 1

    no_note = pay(office, customer, "2500.00", acknowledge=["cash_split_suspect"], **body)
    assert (no_note.status_code, no_note.json()["code"]) == (400, "note_required")

    confirmed = pay(office, customer, "2500.00", acknowledge=["cash_split_suspect"], notes="Due partite di famiglie diverse", **body)
    assert confirmed.status_code == 201
    event = AuditEvent.objects.filter(event_type="payment.recorded").latest("id")
    assert event.payload["acknowledged"] == ["cash_split_suspect"] and event.actor == office.user


@pytest.mark.parametrize("acknowledge, answer", [
    ("cash_split_suspect", (409, "confirmation_required")),
    ({"cash_split_suspect": True}, (409, "confirmation_required")),
    ([7, None, {"cash_split_suspect": 1}], (409, "confirmation_required")),
    (["cash_split_suspect", 7], (400, "note_required")),
])
def test_the_acknowledge_of_a_payment_counts_only_the_strings_of_a_list(office, acknowledge, answer):
    customer = CustomerFactory()
    _x, first = _big_partita(customer, 3000)
    _y, second = _big_partita(customer, 2500)
    assert pay(office, customer, "3000.00", allocations=allocation(first, "3000.00")).status_code == 201
    response = pay(office, customer, "2500.00", acknowledge=acknowledge, allocations=allocation(second, "2500.00"))
    assert (response.status_code, response.json()["code"]) == answer
    assert Payment.objects.count() == 1


def test_ac12_the_cash_window_runs_before_and_after_the_day_of_the_payment(office):
    customer = CustomerFactory()
    today = timezone.localdate()
    PaymentFactory(customer=customer, amount=D("3000.00"), received_on=today + timedelta(days=7))  # recorded ahead
    asked = pay(office, customer, "2500.00")
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    (warning,) = asked.json()["warnings"]
    assert (warning["window_from"], warning["window_to"]) == ((today - timedelta(days=7)).isoformat(),
                                                              (today + timedelta(days=7)).isoformat())


def test_the_payments_list_has_the_standard_pagination(office):
    customer = CustomerFactory()
    for _ in range(3):
        PaymentFactory(customer=customer, method="pos")
    body = office.get("/api/v1/payments/", {"customer_id": customer.id, "page": 2, "page_size": 2}).json()
    assert sorted(body) == ["count", "next", "previous", "results"]
    assert (body["count"], len(body["results"]), body["next"]) == (3, 1, None)
    assert body["previous"] == f"http://testserver/api/v1/payments/?customer_id={customer.id}&page_size=2"


def test_ac12_cash_outside_the_window_is_not_suspect(office):
    customer = CustomerFactory()
    PaymentFactory(customer=customer, amount=D("3000.00"), received_on=timezone.localdate() - timedelta(days=8))
    assert pay(office, customer, "2500.00").status_code == 201


def test_ac12_the_customers_cash_sales_of_by_products_count_in_the_window(office):
    """Fix round of wave F: a payment counts the customer's by-product sales in cash within the
    window (their gross, not voided), as a sale counts the payments (credits.cash_in_window)."""
    customer = CustomerFactory()
    today = timezone.localdate()
    ByProductSaleFactory(customer=customer, amount=D("2600.00"), sold_on=today - timedelta(days=3))
    ByProductSaleFactory(customer=customer, amount=D("3000.00"), voided_at=timezone.now(), void_reason="Venduto per errore")
    ByProductSaleFactory(customer=customer, amount=D("3000.00"), method="pos")
    ByProductSaleFactory(customer=customer, amount=D("3000.00"), sold_on=today - timedelta(days=8))
    ByProductSaleFactory(customer=CustomerFactory(), amount=D("3000.00"))
    ByProductSaleFactory(amount=D("3000.00"))  # a passer-by
    asked = pay(office, customer, "2400.00")
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    assert asked.json()["warnings"] == [{"code": "cash_split_suspect", "severity": "warning", "total": "5000.00",
                                         "limit": "5000.00", "window_days": 7,
                                         "window_from": (today - timedelta(days=7)).isoformat(),
                                         "window_to": (today + timedelta(days=7)).isoformat()}]
    assert not Payment.objects.exists()
    assert pay(office, customer, "2399.99").status_code == 201


@pytest.mark.parametrize("extra, code", [
    ({"method": ["cash"]}, "invalid_method"),
    ({"method": {"cash": True}}, "invalid_method"),
    ({"fiscal_document": {"kind": ["commercial"], "number": "0012-0001", "issued_on": "2026-11-20"}}, "invalid_document"),
    ({"fiscal_document": {"kind": "other", "other_kind": ["other"], "number": "A1", "issued_on": "2026-11-20",
                          "notes": "Autofattura del socio conferitore"}}, "document_subtype_required"),
])
def test_a_choice_that_is_not_a_string_is_a_400_never_a_500(office, extra, code):
    """A list or an object where a choice is expected was looked up in a dict (TypeError, 500)."""
    response = pay(office, CustomerFactory(), "10.00", **extra)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not Payment.objects.exists() and not FiscalDocument.objects.exists()


def test_the_void_kind_the_vat_regime_and_the_policy_choices_that_are_not_strings_are_a_400(client):
    admin = login(client, R.ROLE_ADMIN)
    document = FiscalDocumentFactory()
    voided = post(admin, f"/api/v1/fiscal-documents/{document.id}/void/", {"void_kind": ["entry_error"], "reason": "Errore"})
    assert (voided.status_code, voided.json()["code"]) == (400, "void_kind_required")
    payment = PaymentFactory()
    voided = post(admin, f"/api/v1/payments/{payment.id}/void/", {"void_kind": {"entry_error": 1}, "reason": "Errore"})
    assert (voided.status_code, voided.json()["code"]) == (400, "void_kind_required")
    customer = CustomerFactory()
    terms = patch(admin, f"/api/v1/customers/{customer.id}/payment-terms/", {"vat_regime": ["ordinary"]})
    assert (terms.status_code, terms.json()["code"]) == (400, "invalid_vat_regime")
    policy = patch(admin, "/api/v1/admin-policy/credits/", {"price_list_vat_mode": ["included"]})
    assert policy.status_code == 400 and "price_list_vat_mode" in policy.json()["errors"]
    assert AdminPolicy.get_current().price_list_vat_mode == "included"
    assert FiscalDocument.objects.get(pk=document.pk).voided_at is None and Payment.objects.get(pk=payment.pk).voided_at is None


def test_ac13_a_bank_transfer_has_no_cash_limit(office):
    response = pay(office, CustomerFactory(), "12000.00", method="bank_transfer", reference="CRO 0001")
    assert response.status_code == 201
    assert (response.json()["amount"], response.json()["reference"]) == ("12000.00", "CRO 0001")


# --- AC-14, AC-15: amounts and oil -----------------------------------------------------------------


@pytest.mark.parametrize(("amount", "code"), [
    ("0", "invalid_amount"), ("-5.00", "invalid_amount"), ("10.005", "invalid_decimal"), ("abc", "invalid_decimal"),
    ("", "invalid_amount"), (True, "invalid_decimal"),
])
def test_ac14_invalid_amounts(office, amount, code):
    response = pay(office, CustomerFactory(), amount)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not Payment.objects.exists()


@pytest.mark.parametrize("extra", [
    {"method": "pos", "oil_kg": "12.50"},
    {"method": "cash", "oil_value_per_kg": "9.80"},
])
def test_ac14_oil_kilos_and_value_belong_to_no_payment(office, extra):
    response = pay(office, CustomerFactory(), "122.50", **extra)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_oil_payment")
    assert not Payment.objects.exists()


@pytest.mark.parametrize("extra", [
    {"oil_kg": "12.50", "oil_value_per_kg": "9.80"},
    {},
])
def test_b2_the_oil_method_is_refused_the_oil_goes_through_the_molenda(office, monkeypatch, extra):
    """Review B2: a payment in oil would bring oil into the mill outside its stock and the SIAN
    register; it is the molenda at the delivery (T6/C4). 409 ``payment_method_disabled``, nothing
    written, ADM-1's advisories not even asked."""
    calls = []
    monkeypatch.setattr(compliance, "advisories_for_oil_transfer", lambda customer, *, kind: calls.append(kind) or [])
    customer = CustomerFactory(vat_regime="agri_exempt")
    response = pay(office, customer, "122.50", method="oil", **extra)
    assert response.status_code == 409
    assert (response.json()["code"], response.json()["field"]) == ("payment_method_disabled", "method")
    assert not Payment.objects.exists() and not FiscalDocument.objects.exists()
    assert not AuditEvent.objects.filter(event_type="payment.recorded").exists()
    assert calls == []


def test_b2_an_oil_payment_of_before_is_still_listed(office):
    """The method stays in the data of before (constraint ``payment_oil_fields``): listed, never
    created through the API."""
    customer = CustomerFactory()
    PaymentFactory(customer=customer, method=Payment.METHOD_OIL, amount=D("122.50"), oil_kg=D("12.50"),
                   oil_value_per_kg=D("9.80"))
    rows = office.get("/api/v1/payments/", {"customer_id": customer.id}).json()["results"]
    assert [(row["method"], row["oil_kg"], row["amount"]) for row in rows] == [("oil", "12.50", "122.50")]


# --- ADM5-P02: a document, or the reason it is still to be issued -----------------------------------


def test_p02_without_document_nor_reason_the_payment_is_refused(office):
    customer = CustomerFactory()
    _ticket, credit = collected_partita(customer)
    refused = pay(office, customer, "27.00", no_document=True)
    assert (refused.status_code, refused.json()["code"]) == (400, "fiscal_document_required")
    short = pay(office, customer, "27.00", document_pending_reason="domani")
    assert (short.status_code, short.json()["code"]) == (400, "document_reason_required")
    assert not Payment.objects.exists() and residual(credit) == "228.52"


def test_p02_with_a_reason_an_item_opens_and_linking_the_receipt_resolves_it(office, monkeypatch):
    monkeypatch.setattr(timezone, "localdate", lambda *args, **kwargs: date(2026, 11, 18))
    customer = CustomerFactory()
    _ticket, credit = collected_partita(customer)
    created = pay(office, customer, "27.00", document_pending_reason=REASON)
    assert created.status_code == 201
    body = created.json()
    assert body["has_document"] is False and body["document_pending_reason"] == REASON
    assert {"code": "PAYMENT_WITHOUT_DOCUMENT", "severity": "warning"} in body["warnings"]
    item = ReconciliationItem.objects.get(code="PAYMENT_WITHOUT_DOCUMENT")
    assert (item.status, item.subject_key, item.customer_id) == ("open", f"payment:{body['id']}", customer.id)

    linked = post(office, f"/api/v1/payments/{body['id']}/fiscal-document/",
                  {"fiscal_document": {"kind": "commercial", "number": "0012-0034", "issued_on": "2026-11-14"}})
    assert linked.status_code == 200
    assert linked.json()["fiscal_document"]["number"] == "0012-0034" and linked.json()["has_document"] is True
    item.refresh_from_db()
    assert item.status == "resolved" and item.resolved_at is not None
    event = AuditEvent.objects.get(event_type="payment.document_linked")
    assert event.actor == office.user and event.payload["payment_id"] == body["id"]
    document = FiscalDocument.objects.get(number="0012-0034")
    assert (document.amount, document.customer_id) == (D("27.00"), customer.id)
    assert FiscalDocumentCredit.objects.get(document=document).credit_id == credit.id

    again = post(office, f"/api/v1/payments/{body['id']}/fiscal-document/", {"fiscal_document": commercial()})
    assert (again.status_code, again.json()["code"]) == (409, "payment_has_document")


def test_p02_with_the_warn_policy_a_payment_without_document_is_saved_and_opens_the_item(office):
    AdminPolicyFactory(payment_document_policy=AdminPolicy.DOCUMENT_WARN)
    response = pay(office, CustomerFactory(), "27.00", no_document=True)
    assert response.status_code == 201
    assert ReconciliationItem.objects.filter(code="PAYMENT_WITHOUT_DOCUMENT", status="open").count() == 1


def test_p02_only_one_document_choice(office):
    response = pay(office, CustomerFactory(), "27.00", fiscal_document=commercial(), document_pending_reason=REASON)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_document")


# --- ADM5-P03: the document recorded with the payment --------------------------------------------


def test_p03_a_commercial_document_with_the_payment_certifies_the_allocation(office):
    customer = CustomerFactory()
    _ticket, credit = collected_partita(customer)
    document = commercial(number="0012-0035", rt_serial="80E123456")
    created = pay(office, customer, "27.00", fiscal_document=document)
    assert created.status_code == 201
    body = created.json()
    assert body["allocations"][0]["credit_id"] == credit.id and body["allocations"][0]["amount"] == "27.00"
    saved = FiscalDocument.objects.get(pk=body["fiscal_document_id"])
    assert (saved.kind, saved.number, saved.rt_serial, saved.amount) == ("commercial", "0012-0035", "80E123456", D("27.00"))
    assert [(link.credit_id, str(link.amount)) for link in saved.credit_links.all()] == [(credit.id, "27.00")]
    assert not ReconciliationItem.objects.filter(status="open").exists()

    duplicate = pay(office, customer, "27.00", fiscal_document=document)
    assert duplicate.status_code == 409
    assert (duplicate.json()["code"], duplicate.json()["document_id"]) == ("document_duplicate", saved.id)
    assert Payment.objects.count() == 1 and residual(credit) == "201.52"


def test_p03_an_invoice_needs_its_amount(office):
    response = pay(office, CustomerFactory(), "27.00",
                   fiscal_document={"kind": "invoice", "number": "FT 12", "issued_on": timezone.localdate().isoformat()})
    assert (response.status_code, response.json()["code"]) == (400, "document_amount_required")


def test_an_existing_document_must_be_the_customers_and_not_voided(office):
    customer = CustomerFactory()
    other = FiscalDocumentFactory(customer=CustomerFactory())
    mismatch = pay(office, customer, "27.00", fiscal_document_id=other.id)
    assert (mismatch.status_code, mismatch.json()["code"]) == (400, "document_customer_mismatch")
    voided = FiscalDocumentFactory(customer=customer, voided_at=timezone.now())
    refused = pay(office, customer, "27.00", fiscal_document_id=voided.id)
    assert (refused.status_code, refused.json()["code"]) == (409, "document_voided")
    missing = pay(office, customer, "27.00", fiscal_document_id=999999)
    assert (missing.status_code, missing.json()["code"]) == (400, "document_not_found")
    nobody = FiscalDocumentFactory(customer=None)
    assert pay(office, customer, "27.00", fiscal_document_id=nobody.id).status_code == 201


def test_a_future_date_is_refused(office):
    tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
    response = pay(office, CustomerFactory(), "27.00", received_on=tomorrow)
    assert (response.status_code, response.json()["code"]) == (400, "date_in_future")


# --- immutability, idempotency -------------------------------------------------------------------


def test_a_payment_is_never_edited_or_deleted(office):
    payment = PaymentFactory()
    url = f"/api/v1/payments/{payment.id}/"
    assert office.get(url).status_code == 200
    assert put(office, url, {"amount": "1.00"}).status_code == 405
    assert patch(office, url, {"amount": "1.00"}).status_code == 405
    assert office.delete(url).status_code == 405
    payment.refresh_from_db()
    assert payment.amount == D("27.00")


def test_the_same_idempotency_key_records_one_payment(office):
    customer = CustomerFactory()
    key = str(uuid.uuid4())
    body = {"customer_id": customer.id, "amount": "27.00", "method": "cash", "fiscal_document": commercial()}
    first = post(office, "/api/v1/payments/", body, HTTP_IDEMPOTENCY_KEY=key)
    second = post(office, "/api/v1/payments/", body, HTTP_IDEMPOTENCY_KEY=key)
    assert (first.status_code, second.status_code) == (201, 201)
    assert second["Idempotent-Replayed"] == "true" and second.json()["id"] == first.json()["id"]
    assert Payment.objects.count() == 1
    assert "customer" not in second.json() and "notes" not in second.json()


# --- ADM5-P11: the cash summary of a day -----------------------------------------------------------


def test_p11_the_cash_summary_by_method_documented_and_not(office):
    customer = CustomerFactory()
    day = timezone.localdate()
    document = FiscalDocumentFactory(customer=customer, amount=D("40.00"))
    PaymentFactory(customer=customer, amount=D("40.00"), method="cash", fiscal_document=document)
    PaymentFactory(customer=customer, amount=D("27.00"), method="cash", document_pending_reason=REASON)
    PaymentFactory(customer=customer, amount=D("15.50"), method="pos", fiscal_document=FiscalDocumentFactory(customer=customer))
    PaymentFactory(customer=customer, amount=D("99.00"), method="cash", voided_at=timezone.now())
    PaymentFactory(customer=customer, amount=D("10.00"), method="cash", received_on=day - timedelta(days=1))

    body = office.get(f"/api/v1/credits/cash-summary/?date={day.isoformat()}").json()
    assert body["methods"] == [
        {"method": "cash", "count": 2, "amount": "67.00", "documented": "40.00", "undocumented": "27.00"},
        {"method": "pos", "count": 1, "amount": "15.50", "documented": "15.50", "undocumented": "0.00"},
    ]
    assert (body["count"], body["total"], body["documented"], body["undocumented"]) == (3, "82.50", "55.50", "27.00")


# --- ADM5-P13: roles ---------------------------------------------------------------------------


STAFF_READS = (
    "/api/v1/credits/", "/api/v1/credits/cash-summary/", "/api/v1/payments/", "/api/v1/fiscal-documents/",
    "/api/v1/admin-policy/credits/", "/api/v1/reconciliation/partite/", "/api/v1/reconciliation/items/",
    "/api/v1/credits/export.csv", "/api/v1/reconciliation/partite/export.csv",
)


@pytest.mark.parametrize("role", ROLES)
def test_p13_the_reads_are_for_the_staff_only(client, role):
    login(client, role)
    customer = CustomerFactory()
    expected = 200 if role in STAFF_ROLES else 403
    for url in (*STAFF_READS, f"/api/v1/customers/{customer.id}/account/"):
        assert client.get(url).status_code == expected, url


@pytest.mark.parametrize("role", ROLES)
def test_p13_the_writes_follow_the_matrix(client, role):
    login(client, role)
    customer = CustomerFactory()
    payment = PaymentFactory(customer=customer)
    document = FiscalDocumentFactory(customer=customer)
    staff = role in STAFF_ROLES
    admin = role in ADMIN_ROLES

    created = pay(client, customer, "10.00")
    assert created.status_code == (201 if staff else 403)
    terms = patch(client, f"/api/v1/customers/{customer.id}/payment-terms/", {"vat_regime": "private"})
    assert terms.status_code == (200 if staff else 403)
    new_document = post(client, "/api/v1/fiscal-documents/", {**commercial(), "amount": "5.00", "customer_id": customer.id})
    assert new_document.status_code == (201 if staff else 403)
    voided = post(client, f"/api/v1/payments/{payment.id}/void/", {"void_kind": "entry_error", "reason": "Errore di battitura"})
    assert voided.status_code == (200 if admin else 403)
    voided = post(client, f"/api/v1/fiscal-documents/{document.id}/void/", {"void_kind": "entry_error", "reason": "Errore di battitura"})
    assert voided.status_code == (200 if admin else 403)
    policy = patch(client, "/api/v1/admin-policy/credits/", {"cash_split_window_days": 5})
    assert policy.status_code == (200 if admin else 403)
    assert post(client, "/api/v1/reconciliation/scan/").status_code == (202 if admin else 403)


def test_the_factory_and_the_helper_never_give_two_documents_the_same_number():
    from oilmill.tests import credit_helpers

    # each counter runs on its own: at the same value both would give 0012-<n>, and a payment's new document
    # would be refused as a duplicate of the factory's one (409 in test_p13_the_writes_follow_the_matrix)
    upcoming = next(credit_helpers._numbers) + 1
    made = FiscalDocumentFactory(__sequence=upcoming)
    assert commercial()["number"] != made.number


def test_p13_anonymous_users_get_403(client):
    customer = CustomerFactory()
    for url in (*STAFF_READS, f"/api/v1/customers/{customer.id}/account/"):
        assert client.get(url).status_code == 403, url
    assert pay(client, customer, "10.00").status_code == 403
    assert not Payment.objects.exists()
