"""ADM-6, the sales of by-products: price list, VAT per line, stock, cash limit and split, fiscal
document and reconciliation, void (amministrazione-sian-pacchetti.md §10.3-§10.6 and the domain
opinion of wave F §3: ADM6-P01…P08, P10…P12)."""

import importlib
import json
import threading
from datetime import timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime
from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    ByProductMovement,
    ByProductSale,
    FiscalDocument,
    IdempotencyKey,
    Payment,
    ReconciliationItem,
    UserProfile,
)
from oilmill.services import byproducts, credits, reconciliation
from oilmill.tests.credit_helpers import login, patch, pay, post, put
from oilmill.tests.factories import (
    ByProductFactory,
    ByProductMovementFactory,
    ByProductSaleFactory,
    CustomerFactory,
    FiscalDocumentFactory,
    PaymentFactory,
    PriceListFactory,
    PriceListItemFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
BM = ByProductMovement
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}
SALES = "/api/v1/byproducts/sales/"
PRICE = "/api/v1/byproducts/price/"
PENDING = "Documento commerciale da emettere a fine giornata"
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOTE = "Scheda tecnica del fornitore e parere del consulente ambientale"


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def sent(monkeypatch):
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def _client(role):
    client = Client()
    if role is not None:
        login(client, role)
    return client


def _policy(**fields):
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(**fields)


@pytest.fixture
def pit():
    """NOC20, a verified bag of 20 kg, 50 bags in stock, priced 4.0000 (non-members) and 3.5000
    (members) at 22 % in the list in force."""
    product = ByProductFactory(code="NOC20", classification="by_product", classification_note=NOTE)
    price_list = PriceListFactory(valid_from=timezone.localdate() - timedelta(days=60))
    PriceListItemFactory(price_list=price_list, kind="by_product", code="NOC20", name="Nocciolino sacco 20 kg", unit="piece",
                         price_member=D("3.5000"), price_non_member=D("4.0000"), vat_rate=D("22.00"), by_product=product)
    ByProductMovementFactory(product=product, units=50)
    return product


def sale_body(product, units=10, **extra):
    body = {"lines": [{"product_id": product.id, "units": units}], "method": "cash", "document_pending_reason": PENDING}
    body.update(extra)
    return body


def commercial(number="0007-0001", **extra):
    return {"kind": "commercial", "number": number, "issued_on": timezone.localdate().isoformat(), **extra}


def stock_of(product):
    return byproducts.balance(product.id)


# --- ADM6-P01: the price ------------------------------------------------------------------------


def test_p01_ten_bags_cost_40_to_a_non_member_and_35_to_a_member(office, pit):
    member, other = CustomerFactory(is_member=True), CustomerFactory(is_member=False)
    for customer, expected in ((other, "40.00"), (member, "35.00"), (None, "40.00")):
        query = f"{PRICE}?product_id={pit.id}&units=10" + (f"&customer_id={customer.id}" if customer else "")
        quote = office.get(query).json()
        assert (quote["amount_gross"], quote["vat_rate"], quote["vat_included"]) == (expected, "22.00", True)
        body = sale_body(pit, **({"customer_id": customer.id} if customer else {}))
        response = post(office, SALES, body)
        assert response.status_code == 201, response.content
        assert response.json()["amount"] == expected


def test_p01_without_an_item_in_the_list_in_force_the_price_is_missing(office, pit):
    other = ByProductFactory(code="ALT10", classification="by_product", classification_note=NOTE)
    ByProductMovementFactory(product=other, units=5)
    response = post(office, SALES, sale_body(other, units=1))
    assert (response.status_code, response.json()["code"]) == (400, "price_missing")
    assert office.get(f"{PRICE}?product_id={other.id}").json()["code"] == "price_missing"
    before = (timezone.localdate() - timedelta(days=61)).isoformat()  # before the list
    response = post(office, SALES, sale_body(pit, sold_on=before))
    assert (response.status_code, response.json()["code"]) == (400, "price_missing")
    assert not ByProductSale.objects.exists() and stock_of(pit) == (50, D("1000.00"))


def test_an_item_without_its_own_rate_never_takes_the_oil_default(office, pit):
    pit.price_list_items.update(vat_rate=None)  # data from before the rule
    response = post(office, SALES, sale_body(pit))
    assert (response.status_code, response.json()["code"]) == (400, "vat_rate_required")


# --- ADM6-P12: the VAT of the lines -------------------------------------------------------------


def test_p12_prices_with_vat_included_at_22_percent(office, pit):
    body = post(office, SALES, sale_body(pit)).json()
    line = body["lines"][0]
    assert (body["amount"], body["vat_included"], body["prices_include_vat"], body["vat_total"]) == ("40.00", True, True, "7.21")
    assert (line["units"], line["kg"], line["unit_price"], line["amount"], line["vat_rate"], line["vat_included"],
            line["vat_amount"], line["amount_gross"]) == (10, "200.00", "4.0000", "40.00", "22.00", True, "7.21", "40.00")
    stored = ByProductSale.objects.get().lines.get()
    assert (stored.vat_rate, stored.vat_included, stored.amount_gross) == (D("22.00"), True, D("40.00"))


def test_p12_prices_without_vat_the_sale_is_the_gross(office, pit):
    _policy(price_list_vat_mode="excluded")
    body = post(office, SALES, sale_body(pit)).json()
    line = body["lines"][0]
    assert (body["amount"], body["prices_include_vat"], body["vat_total"]) == ("48.80", False, "8.80")
    assert (line["amount"], line["vat_included"], line["vat_amount"], line["amount_gross"]) == ("40.00", False, "8.80", "48.80")
    _policy(price_list_vat_mode="included")  # a later change of the policy never touches the sale
    assert office.get(f"{SALES}{body['id']}/").json()["amount"] == "48.80"


# --- ADM6-P02: the stock ------------------------------------------------------------------------


def test_p02_a_sale_of_10_leaves_40_bags_and_one_of_41_is_refused(office, pit, sent, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, SALES, sale_body(pit))
    assert response.status_code == 201
    sale_id = response.json()["id"]
    assert stock_of(pit) == (40, D("800.00"))
    movement = BM.objects.get(kind="sale")
    assert (movement.sale_id, movement.direction, movement.units, movement.kg) == (sale_id, -1, 10, D("200.00"))
    assert ("staff", {"event": "byproducts.updated", "sale_id": sale_id, "product_ids": [pit.id],
                      "actor_id": office.user.id}) in sent
    refused = post(office, SALES, sale_body(pit, units=41))
    assert refused.status_code == 409
    assert (refused.json()["code"], refused.json()["available_units"], refused.json()["product_id"]) == ("stock_negative", 40,
                                                                                                         pit.id)
    assert ByProductSale.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_p02_of_two_simultaneous_sales_of_30_out_of_40_only_one_goes_through():
    product = ByProductFactory(classification="by_product", classification_note=NOTE)
    price_list = PriceListFactory(valid_from=timezone.localdate() - timedelta(days=60))
    PriceListItemFactory(price_list=price_list, kind="by_product", code="NOC", unit="piece", price_member=D("4.0000"),
                         price_non_member=D("4.0000"), vat_rate=D("22.00"), by_product=product)
    ByProductMovementFactory(product=product, units=40)
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def sell(user):
        close_old_connections()
        try:
            client = Client()
            client.force_login(user)
            barrier.wait()
            results.append(post(client, SALES, sale_body(product, units=30, method="pos")).status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=sell, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert stock_of(product) == (10, D("200.00"))


# --- ADM6-P03: the fiscal document --------------------------------------------------------------


def test_p03_a_sale_without_a_document_opens_the_item_and_linking_it_resolves_it(office, pit):
    refused = post(office, SALES, sale_body(pit, document_pending_reason=None))
    assert (refused.status_code, refused.json()["code"]) == (400, "fiscal_document_required")
    response = post(office, SALES, sale_body(pit))
    assert response.status_code == 201
    body = response.json()
    assert {"code": "SALE_WITHOUT_DOCUMENT", "severity": "warning"} in body["warnings"]
    assert (body["has_document"], body["document_pending_reason"]) == (False, PENDING)
    item = ReconciliationItem.objects.get(status="open")
    assert (item.code, item.sale_id, item.subject_key, item.details) == (
        "SALE_WITHOUT_DOCUMENT", body["id"], f"sale:{body['id']}",
        {"sale_id": body["id"], "amount": "40.00", "method": "cash", "cause": "no_document"})
    listed = office.get("/api/v1/reconciliation/items/").json()["results"][0]
    assert listed["sale"] == {"id": body["id"], "sold_on": body["sold_on"], "amount": "40.00", "method": "cash",
                              "voided": False, "fiscal_document_id": None}
    assert listed["actions"] == ["link_document"]  # the office does not close (the policy's default: admins)
    linked = post(office, f"{SALES}{body['id']}/fiscal-document/", {"fiscal_document": commercial(rt_serial="RT01")})
    assert linked.status_code == 200, linked.content
    assert (linked.json()["has_document"], linked.json()["fiscal_document"]["amount"]) == (True, "40.00")
    item.refresh_from_db()
    assert item.status == "resolved"
    again = post(office, f"{SALES}{body['id']}/fiscal-document/", {"fiscal_document": commercial("0007-0002")})
    assert (again.status_code, again.json()["code"]) == (409, "sale_has_document")
    event = AuditEvent.objects.get(event_type="byproduct.document_linked")
    assert (event.actor, event.payload["sale_id"], event.payload["kind"]) == (office.user, body["id"], "commercial")


def test_p03_with_the_policy_warn_a_sale_may_go_without_anything(office, pit):
    _policy(payment_document_policy="warn")
    response = post(office, SALES, sale_body(pit, document_pending_reason=None))
    assert response.status_code == 201
    assert ReconciliationItem.objects.filter(code="SALE_WITHOUT_DOCUMENT", status="open").count() == 1


def test_a_sale_with_its_commercial_document_has_no_item_and_the_document_is_matched(office, pit):
    response = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document=commercial(rt_serial="RT01")))
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["has_document"], body["document_certifies"], body["fiscal_document"]["kind"]) == (True, True, "commercial")
    assert not [warning for warning in body["warnings"] if warning["code"] == "SALE_WITHOUT_DOCUMENT"]
    document = FiscalDocument.objects.get()
    assert (document.amount, document.customer_id) == (D("40.00"), None)
    # past the grace days the document of a sale is matched, never DOCUMENT_UNMATCHED
    FiscalDocument.objects.filter(pk=document.pk).update(issued_on=timezone.localdate() - timedelta(days=30))
    reconciliation.scan()
    assert not ReconciliationItem.objects.filter(status="open").exists()


def test_a_document_smaller_than_the_sale_is_a_mismatch_and_voiding_it_reopens_the_sale(office, pit):
    response = post(office, SALES, sale_body(pit, document_pending_reason=None,
                                             fiscal_document=commercial(amount="30.00")))
    assert response.status_code == 201
    document = FiscalDocument.objects.get()
    reconciliation.refresh(document=document)
    assert ReconciliationItem.objects.get(status="open").code == "DOCUMENT_AMOUNT_MISMATCH"
    credits.void_document(document.id, {"void_kind": "entry_error", "reason": "Importo errato"}, actor=office.user)
    item = ReconciliationItem.objects.get(status="open", code="SALE_WITHOUT_DOCUMENT")
    assert item.details["cause"] == "document_voided"
    assert office.get(f"{SALES}{response.json()['id']}/").json()["has_document"] is False
    relinked = post(office, f"{SALES}{response.json()['id']}/fiscal-document/", {"fiscal_document": commercial("0007-0009")})
    assert relinked.status_code == 200
    item.refresh_from_db()
    assert item.status == "resolved"



def test_a_document_of_an_invoice_on_a_members_behalf_is_not_found_for_the_office(office, pit):
    from oilmill.models import EInvoice
    from oilmill.tests.factories import EInvoiceFactory

    member = EInvoiceFactory(generated=True, source=EInvoice.SOURCE_MEMBER_SETTLEMENT)
    for document_id in (member.fiscal_document_id, 999999):
        response = post(office, SALES, sale_body(pit, customer_id=member.customer_id, document_pending_reason=None,
                                                 fiscal_document_id=document_id))
        assert (response.status_code, response.json()["code"]) == (400, "document_not_found"), document_id
    assert not ByProductSale.objects.exists()


def test_an_existing_document_is_of_the_same_customer_and_not_voided(office, pit):
    customer, stranger = CustomerFactory(), CustomerFactory()
    theirs = FiscalDocumentFactory(customer=stranger, amount=D("40.00"))
    response = post(office, SALES, sale_body(pit, customer_id=customer.id, document_pending_reason=None,
                                             fiscal_document_id=theirs.id))
    assert (response.status_code, response.json()["code"]) == (400, "document_customer_mismatch")
    voided = FiscalDocumentFactory(customer=customer, amount=D("40.00"), voided_at=timezone.now())
    response = post(office, SALES, sale_body(pit, customer_id=customer.id, document_pending_reason=None,
                                             fiscal_document_id=voided.id))
    assert (response.status_code, response.json()["code"]) == (409, "document_voided")
    mine = FiscalDocumentFactory(customer=customer, amount=D("40.00"))
    response = post(office, SALES, sale_body(pit, customer_id=customer.id, document_pending_reason=None,
                                             fiscal_document_id=mine.id))
    assert response.status_code == 201
    assert response.json()["fiscal_document_id"] == mine.id
    both = post(office, SALES, sale_body(pit, fiscal_document_id=mine.id))  # a document and a reason
    assert (both.status_code, both.json()["code"]) == (400, "invalid_document")


def test_the_same_document_twice_is_a_conflict(office, pit):
    document = commercial("0007-0100", rt_serial="RT01")
    assert post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document=document)).status_code == 201
    again = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document=document))
    assert (again.status_code, again.json()["code"]) == (409, "document_duplicate")
    assert ByProductSale.objects.count() == 1 and stock_of(pit) == (40, D("800.00"))


# --- ADM6-P10: an invoice needs the customer ----------------------------------------------------


def test_p10_an_invoice_without_a_customer_is_refused(office, pit):
    invoice = {"kind": "invoice", "number": "12/2026", "issued_on": timezone.localdate().isoformat()}
    response = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document=invoice))
    assert (response.status_code, response.json()["code"]) == (400, "customer_required_for_invoice")
    existing = FiscalDocumentFactory(kind=FiscalDocument.KIND_INVOICE, customer=None, amount=D("40.00"))
    response = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document_id=existing.id))
    assert (response.status_code, response.json()["code"]) == (400, "customer_required_for_invoice")
    company = CustomerFactory(vat_number="01234567890")
    response = post(office, SALES, sale_body(pit, customer_id=company.id, document_pending_reason=None, fiscal_document=invoice))
    assert response.status_code == 201, response.content
    assert FiscalDocument.objects.get(kind="invoice", number="12/2026").customer_id == company.id


# --- ADM6-P04: cash -----------------------------------------------------------------------------


def test_p04_5000_euro_in_cash_are_refused_with_the_pos_they_go(office, pit):
    ByProductMovementFactory(product=pit, units=1300)
    response = post(office, SALES, sale_body(pit, units=1250))  # 1 250 × 4.0000 = 5 000.00
    assert response.status_code == 400
    assert (response.json()["code"], response.json()["limit"]) == ("cash_limit", "5000.00")
    assert post(office, SALES, sale_body(pit, units=1249)).status_code == 201  # 4 996.00
    assert post(office, SALES, sale_body(pit, units=1, method="pos")).status_code == 201


def test_the_cash_limit_is_checked_on_the_gross(office, pit):
    _policy(price_list_vat_mode="excluded")
    ByProductMovementFactory(product=pit, units=1100)
    response = post(office, SALES, sale_body(pit, units=1025))  # 4 100.00 + 22 % = 5 002.00
    assert (response.status_code, response.json()["code"], response.json()["amount"]) == (400, "cash_limit", "5002.00")


def test_cash_split_suspect_of_a_known_customer_asks_a_confirmation_with_a_note(office, pit):
    customer = CustomerFactory()
    PaymentFactory(customer=customer, amount=D("4980.00"), received_on=timezone.localdate() - timedelta(days=2))
    body = sale_body(pit, customer_id=customer.id)
    response = post(office, SALES, body)
    assert (response.status_code, response.json()["code"]) == (409, "confirmation_required")
    today = timezone.localdate()
    window = {"window_days": 7, "window_from": (today - timedelta(days=7)).isoformat(),
              "window_to": (today + timedelta(days=7)).isoformat()}
    assert response.json()["warnings"] == [{"code": "cash_split_suspect", "severity": "warning", "total": "5020.00",
                                            "limit": "5000.00", **window}]
    without_note = post(office, SALES, {**body, "acknowledge": ["cash_split_suspect"]})
    assert (without_note.status_code, without_note.json()["code"]) == (400, "note_required")
    confirmed = post(office, SALES, {**body, "acknowledge": ["cash_split_suspect"], "notes": "Due acquisti distinti, verificato"})
    assert confirmed.status_code == 201
    assert {"code": "cash_split_suspect", "severity": "info", "total": "5020.00", "limit": "5000.00", **window,
            "acknowledged": True} in confirmed.json()["warnings"]
    assert AuditEvent.objects.get(event_type="byproduct.sale_recorded").payload["acknowledged"] == ["cash_split_suspect"]
    # a passer-by has no window; another method never counts
    assert post(office, SALES, sale_body(pit)).status_code == 201
    assert post(office, SALES, sale_body(pit, customer_id=customer.id, method="pos")).status_code == 201


@pytest.mark.parametrize("acknowledge, answer", [
    ("cash_split_suspect", (409, "confirmation_required")),
    ({"cash_split_suspect": True}, (409, "confirmation_required")),
    ([7, None, {"cash_split_suspect": 1}], (409, "confirmation_required")),
    (["cash_split_suspect", 7], (400, "note_required")),
])
def test_the_acknowledge_of_a_sale_counts_only_the_strings_of_a_list(office, pit, acknowledge, answer):
    customer = CustomerFactory()
    PaymentFactory(customer=customer, amount=D("4980.00"), received_on=timezone.localdate() - timedelta(days=2))
    response = post(office, SALES, sale_body(pit, customer_id=customer.id, acknowledge=acknowledge))
    assert (response.status_code, response.json()["code"]) == answer
    assert ByProductSale.objects.count() == 0


def test_earlier_cash_sales_of_the_customer_count_in_the_window(office, pit):
    customer = CustomerFactory()
    ByProductMovementFactory(product=pit, units=1300)
    assert post(office, SALES, sale_body(pit, units=1240, customer_id=customer.id)).status_code == 201  # 4 960.00
    response = post(office, SALES, sale_body(pit, units=10, customer_id=customer.id))
    assert (response.status_code, response.json()["warnings"][0]["total"]) == (409, "5000.00")


# --- ADM6-P11: the classification ---------------------------------------------------------------


def test_p11_an_unverified_article_asks_a_confirmation_or_is_blocked(office, pit):
    pit.classification = "unverified"
    pit.save(update_fields=["classification"])
    response = post(office, SALES, sale_body(pit))
    assert response.status_code == 409
    assert (response.json()["code"], response.json()["warnings"]) == (
        "confirmation_required", [{"code": "byproduct_unverified", "severity": "warning", "product_id": pit.id}])
    confirmed = post(office, SALES, sale_body(pit, acknowledge=["byproduct_unverified"]))
    assert confirmed.status_code == 201
    _policy(byproduct_unverified_sale="block")
    blocked = post(office, SALES, sale_body(pit, acknowledge=["byproduct_unverified"]))
    assert (blocked.status_code, blocked.json()["code"]) == (409, "product_unverified")
    _policy(byproduct_unverified_sale="warn")
    warned = post(office, SALES, sale_body(pit))
    assert warned.status_code == 201
    assert {"code": "byproduct_unverified", "severity": "warning", "product_id": pit.id} in warned.json()["warnings"]
    assert ByProductSale.objects.count() == 2


def test_p06_waste_is_never_sold_and_an_inactive_article_neither(office, pit):
    pit.classification = "waste"
    pit.save(update_fields=["classification"])
    response = post(office, SALES, sale_body(pit, acknowledge=["byproduct_unverified"]))
    assert (response.status_code, response.json()["code"]) == (409, "product_is_waste")
    pit.classification, pit.is_active = "by_product", False
    pit.save(update_fields=["classification", "is_active"])
    response = post(office, SALES, sale_body(pit))
    assert (response.status_code, response.json()["code"]) == (409, "product_inactive")
    assert stock_of(pit) == (50, D("1000.00"))


# --- validation ---------------------------------------------------------------------------------


@pytest.mark.parametrize("change, code", [
    ({"lines": []}, "invalid_lines"),
    ({"lines": "NOC20"}, "invalid_lines"),
    ({"lines": [{"units": 1}]}, "invalid_product"),
    ({"lines": [{"product_id": 999999, "units": 1}]}, "invalid_product"),
    ({"method": "oil"}, "invalid_method"),
    ({"method": "barter"}, "invalid_method"),
    ({"method": ["cash"]}, "invalid_method"),  # a list was a TypeError (500)
    ({"method": {"cash": True}}, "invalid_method"),
    ({"sold_on": "2999-01-01"}, "date_in_future"),
    ({"customer_id": "abc"}, "invalid_customer"),
    ({"customer_id": 999999}, "invalid_customer"),
    ({"reference": "x" * 65}, "invalid_reference"),
    ({"document_pending_reason": "breve"}, "document_reason_required"),
])
def test_an_invalid_sale_is_a_400(office, pit, change, code):
    response = post(office, SALES, {**sale_body(pit), **change})
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not ByProductSale.objects.exists()


def test_an_article_twice_and_zero_units_are_refused(office, pit):
    twice = post(office, SALES, sale_body(pit, lines=[{"product_id": pit.id, "units": 1}, {"product_id": pit.id, "units": 2}]))
    zero = post(office, SALES, sale_body(pit, units=0))
    assert (twice.json()["code"], zero.json()["code"]) == ("invalid_lines", "invalid_units")


# --- ADM6-P05: the void -------------------------------------------------------------------------


def test_p05_the_admin_voids_a_sale_the_bags_come_back(office, pit):
    sale_id = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document=commercial())).json()["id"]
    assert stock_of(pit) == (40, D("800.00"))
    url = f"{SALES}{sale_id}/void/"
    assert post(office, url, {"reason": "Venduto per errore"}).status_code == 403
    admin = _client(R.ROLE_ADMIN)
    no_reason = post(admin, url, {})
    assert (no_reason.status_code, no_reason.json()["code"]) == (400, "reason_required")
    response = post(admin, url, {"reason": "Venduto per errore"})
    assert response.status_code == 200, response.content
    assert (response.json()["voided_by"], response.json()["void_reason"]) == (admin.user.username, "Venduto per errore")
    assert stock_of(pit) == (50, D("1000.00"))
    reversal = BM.objects.get(kind="reversal")
    assert (reversal.direction, reversal.units, reversal.sale_id, reversal.reverses.kind) == (1, 10, sale_id, "sale")
    again = post(admin, url, {"reason": "Venduto per errore"})
    assert (again.status_code, again.json()["code"]) == (409, "sale_voided")
    # the movements of a sale go back only with the sale
    sale_movement = BM.objects.get(kind="sale")
    refused = post(admin, f"/api/v1/byproducts/movements/{sale_movement.id}/reverse/", {"reason": "Storno della vendita"})
    assert (refused.status_code, refused.json()["code"]) == (409, "use_source_action")
    # its document stays and, matched by nothing else, is unmatched at once
    item = ReconciliationItem.objects.get(status="open")
    assert (item.code, item.details["cause"]) == ("DOCUMENT_UNMATCHED", "voided_sales")
    event = AuditEvent.objects.get(event_type="byproduct.sale_voided")
    assert (event.actor, event.payload["reason"], event.payload["reversal_ids"]) == (admin.user, "Venduto per errore",
                                                                                     [reversal.id])
    assert post(admin, f"{SALES}{sale_id}/fiscal-document/", {"fiscal_document": commercial("0007-0003")}).json()["code"] == (
        "sale_voided")


def test_a_voided_sale_without_a_document_resolves_its_item(office, pit):
    sale_id = post(office, SALES, sale_body(pit)).json()["id"]
    item = ReconciliationItem.objects.get(status="open")
    post(_client(R.ROLE_ADMIN), f"{SALES}{sale_id}/void/", {"reason": "Vendita annullata dal cliente"})
    item.refresh_from_db()
    assert item.status == "resolved"


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_p05_a_sale_is_never_edited_nor_deleted(office, pit, method):
    sale_id = post(office, SALES, sale_body(pit)).json()["id"]
    admin = _client(R.ROLE_ADMIN)
    if method == "put":
        response = put(admin, f"{SALES}{sale_id}/", {"amount": "1.00"})
    elif method == "patch":
        response = patch(admin, f"{SALES}{sale_id}/", {"amount": "1.00"})
    else:
        response = admin.delete(f"{SALES}{sale_id}/")
    assert response.status_code == 405
    assert ByProductSale.objects.get().amount == D("40.00")


# --- ADM6-P07: the passer-by, privacy ----------------------------------------------------------


def test_p07_a_passer_by_pays_the_non_member_price_and_the_audit_names_nobody(office, pit):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento", is_member=True, vat_number="01234567890",
                               tax_code="BBRGPP70A41A662X")
    anonymous = post(office, SALES, sale_body(pit))
    assert (anonymous.json()["amount"], anonymous.json()["customer"]) == ("40.00", None)
    member = post(office, SALES, sale_body(pit, customer_id=customer.id, method="pos",
                                            fiscal_document={"kind": "invoice", "number": "3/2026",
                                                             "issued_on": timezone.localdate().isoformat()},
                                            document_pending_reason=None))
    assert member.json()["amount"] == "35.00"
    recorded = AuditEvent.objects.filter(event_type="byproduct.sale_recorded").order_by("id")
    assert [event.payload["customer_number"] for event in recorded] == [None, customer.customer_number]
    payloads = json.dumps([[event.payload, event.before, event.after] for event in AuditEvent.objects.all()])
    for secret in ("Abbracciavento", "Giuseppina", "01234567890", "BBRGPP70A41A662X"):
        assert secret not in payloads


def test_a_replayed_sale_is_one_sale_and_the_stored_answer_names_nobody(office, pit):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    key = {"HTTP_IDEMPOTENCY_KEY": "5f0c6a52-5f0e-4c8e-9a4c-1d3f0b8c2a11"}
    body = sale_body(pit, customer_id=customer.id, method="pos")
    first, second = post(office, SALES, body, **key), post(office, SALES, body, **key)
    assert (first.status_code, second.status_code, second["Idempotent-Replayed"]) == (201, 201, "true")
    assert ByProductSale.objects.count() == 1 and stock_of(pit) == (40, D("800.00"))
    assert "Abbracciavento" not in json.dumps(IdempotencyKey.objects.get().response_body)


def test_the_events_carry_ids_only(office, pit, sent, django_capture_on_commit_callbacks):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    with django_capture_on_commit_callbacks(execute=True):
        post(office, SALES, sale_body(pit, customer_id=customer.id, method="pos"))
    assert sent and all(set(payload) <= {"event", "sale_id", "product_ids", "product_id", "movement_id", "actor_id", "item_ids"}
                        for _group, payload in sent)
    assert "Abbracciavento" not in json.dumps(sent)


def test_redis_down_never_fails_a_sale(office, pit, monkeypatch, django_capture_on_commit_callbacks):
    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, SALES, sale_body(pit))
    assert response.status_code == 201


# --- ADM6-P08: roles ----------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p08_the_sales_are_for_the_staff_and_the_void_for_the_admins(role, pit):
    sale_id = post(_client(R.ROLE_OFFICE), SALES, sale_body(pit)).json()["id"]
    client = _client(role)
    staff = role in STAFF
    assert client.get(SALES).status_code == (200 if staff else 403)
    assert client.get(f"{SALES}{sale_id}/").status_code == (200 if staff else 403)
    assert client.get(f"{PRICE}?product_id={pit.id}").status_code == (200 if staff else 403)
    assert post(client, SALES, sale_body(pit, units=1)).status_code == (201 if staff else 403)
    assert post(client, f"{SALES}{sale_id}/fiscal-document/", {"fiscal_document": commercial()}).status_code == (
        200 if staff else 403)
    assert post(client, f"{SALES}{sale_id}/void/", {"reason": "Venduto per errore"}).status_code == (
        200 if role in ADMINS else 403)


def test_the_sales_list_costs_the_same_queries_with_1_and_20_sales(office, pit):
    ByProductMovementFactory(product=pit, units=100)
    customer = CustomerFactory()

    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get(SALES).status_code == 200
        return len(captured)

    post(office, SALES, sale_body(pit, units=1, customer_id=customer.id, method="pos"))
    one = queries()
    for index in range(19):
        body = sale_body(pit, units=1, method="pos", document_pending_reason=None,
                         fiscal_document=commercial(f"0009-{index:04d}"))
        if index % 2:
            body["customer_id"] = CustomerFactory().id
        assert post(office, SALES, body).status_code == 201
    assert queries() == one
    body = office.get(f"{SALES}?page_size=5").json()
    assert (body["count"], len(body["results"])) == (20, 5)
    assert office.get(f"{SALES}?without_document=true").json()["count"] == 1
    assert office.get(f"{SALES}?customer_id={customer.id}").json()["count"] == 1
    assert office.get(f"{SALES}?date_from=nope").status_code == 400


# --- fix round of wave F: the cash of a customer is one ------------------------------------------


def test_the_cash_split_counts_the_payments_and_the_sales_both_ways(office, pit):
    """The window of ``cash_split_suspect`` is one (services.credits.cash_in_window): a sale counts
    the customer's cash payments and a payment the customer's cash sales (gross, not voided),
    whichever comes first."""
    ByProductMovementFactory(product=pit, units=1300)
    first, second = CustomerFactory(), CustomerFactory()
    # a sale of 2 600,00, then a payment
    assert post(office, SALES, sale_body(pit, units=650, customer_id=first.id)).status_code == 201
    asked = pay(office, first, "2400.00")
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    today = timezone.localdate()
    assert asked.json()["warnings"] == [{"code": "cash_split_suspect", "severity": "warning", "total": "5000.00",
                                         "limit": "5000.00", "window_days": 7,
                                         "window_from": (today - timedelta(days=7)).isoformat(),
                                         "window_to": (today + timedelta(days=7)).isoformat()}]
    assert pay(office, first, "2399.99").status_code == 201
    # a payment, then a sale of 2 600,00
    assert pay(office, second, "2400.00").status_code == 201
    asked = post(office, SALES, sale_body(pit, units=650, customer_id=second.id))
    assert (asked.status_code, asked.json()["warnings"][0]["total"]) == (409, "5000.00")
    today = timezone.localdate()
    assert (credits.cash_in_window(first, today, 7), credits.cash_in_window(second, today, 7)) == (D("4999.99"), D("2400.00"))


@pytest.mark.django_db(transaction=True)
def test_a_sale_and_a_payment_of_one_customer_at_the_same_time_see_each_others_cash():
    """Both lock the customer first (§1.4): the second one reads the cash of the first one after its
    commit, so of a cash sale and a cash payment of 2 600,00 each, one asks the confirmation."""
    THRESHOLDS.seed_thresholds(django_apps, None)  # CASH_LIMIT: a transactional test may follow a flush
    product = ByProductFactory(classification="by_product", classification_note=NOTE)
    price_list = PriceListFactory(valid_from=timezone.localdate() - timedelta(days=60))
    PriceListItemFactory(price_list=price_list, kind="by_product", code="NOC", unit="piece", price_member=D("4.0000"),
                         price_non_member=D("4.0000"), vat_rate=D("22.00"), by_product=product)
    ByProductMovementFactory(product=product, units=650)
    customer = CustomerFactory()
    barrier = threading.Barrier(2)
    results = {}

    def run(name):
        close_old_connections()
        try:
            client = Client()
            client.force_login(UserFactory(role=R.ROLE_OFFICE))
            barrier.wait()
            if name == "sale":
                response = post(client, SALES, sale_body(product, units=650, customer_id=customer.id))
            else:
                response = pay(client, customer, "2600.00")
            results[name] = (response.status_code, response.json().get("code"))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(name,)) for name in ("sale", "payment")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results.values(), key=lambda result: result[0])[1] == (409, "confirmation_required"), results
    assert sorted(status for status, _code in results.values()) == [201, 409]
    assert ByProductSale.objects.count() + Payment.objects.count() == 1


# --- fix round of wave F: the document of a sale in the fiscal documents --------------------------

PICKER = "/api/v1/fiscal-documents/?include_voided=false&unlinked=true"  # SaleDocumentSection, a passer-by


def _document_ids(client, url):
    return [row["id"] for row in client.get(url).json()["results"]]


def test_the_document_of_a_sale_is_paid_by_it_and_never_offered_as_unlinked(office, pit):
    """The fiscal documents count the sales not voided in what pays them (``paid_amount``, with
    ``sales_amount`` and ``sales_count``) and in ``unlinked``: the passer-by's picker never offers
    a document already used. The reconciliation reads the same amounts."""
    sale_id = post(office, SALES, sale_body(pit, document_pending_reason=None,
                                            fiscal_document=commercial("0007-0101"))).json()["id"]
    document = FiscalDocument.objects.get(number="0007-0101")
    url = f"/api/v1/fiscal-documents/{document.id}/"
    detail = office.get(url).json()
    assert (detail["paid_amount"], detail["sales_amount"], detail["sales_count"], detail["payments_count"],
            detail["linked_amount"]) == ("40.00", "40.00", 1, 0, "0.00")
    assert detail["sales"] == [{"id": sale_id, "sold_on": timezone.localdate().isoformat(), "amount": "40.00",
                                "method": "cash", "voided": False}]
    row = office.get("/api/v1/fiscal-documents/?q=0007-0101").json()["results"][0]
    assert (row["id"], row["paid_amount"], row["sales_amount"], row["sales_count"]) == (document.id, "40.00", "40.00", 1)
    assert "sales" not in row  # the list has the totals only
    assert document.id not in _document_ids(office, PICKER)
    assert document.id not in _document_ids(office, "/api/v1/fiscal-documents/?unlinked=1")
    assert not ReconciliationItem.objects.filter(status="open").exists()  # matched, not exceeded
    # a payment of 27,00 on the same document exceeds it: the list says what the reconciliation says
    assert pay(office, CustomerFactory(), "27.00", fiscal_document_id=document.id).status_code == 201
    item = ReconciliationItem.objects.get(status="open")
    detail = office.get(url).json()
    assert (item.code, item.details["paid"], item.details["difference"]) == ("DOCUMENT_AMOUNT_MISMATCH", "67.00", "27.00")
    assert (detail["paid_amount"], detail["sales_amount"], detail["payments_count"]) == ("67.00", "40.00", 1)


def test_a_document_left_with_a_voided_sale_is_offered_again_and_matched_by_the_next_sale(office, pit):
    sale_id = post(office, SALES, sale_body(pit, document_pending_reason=None,
                                            fiscal_document=commercial("0007-0102"))).json()["id"]
    document = FiscalDocument.objects.get(number="0007-0102")
    url = f"/api/v1/fiscal-documents/{document.id}/"
    assert post(_client(R.ROLE_ADMIN), f"{SALES}{sale_id}/void/", {"reason": "Venduto per errore"}).status_code == 200
    detail = office.get(url).json()
    assert (detail["paid_amount"], detail["sales_amount"], detail["sales_count"]) == ("0.00", "0.00", 0)
    assert [sale["voided"] for sale in detail["sales"]] == [True]
    assert document.id in _document_ids(office, PICKER)
    item = ReconciliationItem.objects.get(status="open")
    assert (item.code, item.details["cause"]) == ("DOCUMENT_UNMATCHED", "voided_sales")
    # the sale made again with the same document: matched, the item resolves
    again = post(office, SALES, sale_body(pit, document_pending_reason=None, fiscal_document_id=document.id))
    assert again.status_code == 201, again.content
    item.refresh_from_db()
    assert item.status == "resolved"
    assert (office.get(url).json()["sales_count"], document.id in _document_ids(office, PICKER)) == (1, False)


def test_the_documents_list_with_sales_costs_the_same_queries(office, pit):
    ByProductMovementFactory(product=pit, units=100)

    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get("/api/v1/fiscal-documents/").status_code == 200
        return len(captured)

    post(office, SALES, sale_body(pit, units=1, method="pos", document_pending_reason=None, fiscal_document=commercial("0008-0000")))
    one = queries()
    for index in range(1, 20):
        post(office, SALES, sale_body(pit, units=1, method="pos", document_pending_reason=None,
                                      fiscal_document=commercial(f"0008-{index:04d}")))
    assert queries() == one


# --- fix round of wave F: the refresh of a sale reads that sale -----------------------------------


def test_the_provider_reads_only_the_sales_it_is_given():
    first, second = ByProductSaleFactory(), ByProductSaleFactory()
    assert {finding["subject"] for finding in byproducts.detect_items()} == {("sale", first.pk), ("sale", second.pk)}
    assert [finding["subject"] for finding in byproducts.detect_items(sale_ids=[second.pk])] == [("sale", second.pk)]
    assert byproducts.detect_items(sale_ids=[]) == []


def test_the_refresh_of_a_sale_asks_for_that_sale_and_the_other_sales_of_its_document(office, pit, monkeypatch):
    """``refresh(sale=...)`` asks the providers for the sale and, with its document, for the other
    sales of the document; never for every sale. The nightly scan asks for all of them."""
    ByProductSaleFactory()  # an older sale without a document: never read by the refresh of another one
    calls = []
    detect = byproducts.detect_items

    def spy(sale_ids=None):
        calls.append(None if sale_ids is None else sorted(sale_ids))
        return detect(sale_ids=sale_ids)

    monkeypatch.setattr(byproducts, "detect_items", spy)
    # one document of 80,00 for two sales of 40,00
    first = post(office, SALES, sale_body(pit, document_pending_reason=None,
                                          fiscal_document=commercial("0007-0201", amount="80.00"))).json()
    assert calls == [[first["id"]]]
    calls.clear()
    second = post(office, SALES, sale_body(pit, document_pending_reason=None,
                                           fiscal_document_id=first["fiscal_document_id"])).json()
    assert calls == [[first["id"]], [second["id"]]]  # the document's other sale, then the sale
    assert not ReconciliationItem.objects.filter(status="open").exists()
    calls.clear()
    assert reconciliation.scan()["opened"] == 1  # the older sale, found by the scan
    assert calls == [None]


@pytest.mark.parametrize("path", [SALES, "/api/v1/byproducts/{product}/movements/"])
def test_the_lists_are_paged_as_every_list_and_their_queries_never_grow(office, django_assert_max_num_queries, path):
    product = ByProductFactory()
    url = path.format(product=product.id)

    def add():
        ByProductMovementFactory(product=product)
        ByProductSaleFactory(customer=CustomerFactory())

    add()
    with CaptureQueriesContext(connection) as one:
        body = office.get(url).json()
    assert (set(body), body["count"], body["next"]) == ({"count", "next", "previous", "results"}, 1, None)
    for _ in range(4):
        add()
    with django_assert_max_num_queries(len(one)):
        body = office.get(url, {"page_size": 2}).json()
    assert (body["count"], len(body["results"]), body["next"] is not None) == (5, 2, True)
