"""The bulk oil bought and sold by the mill: the C0/C1/C2 of a purchase with its origin, a customer's oil
bought (T6 + C0, or the C0 of a part of a T0A), the S1-S5 of a sale with its DDT ``oil_sale`` and its
invoice (TD01, TD24), the voids, the payables of the oil."""

import json
from datetime import date, timedelta
from decimal import Decimal

import pytest

from oilmill.models import AdminPolicy, BulkOilSale, Customer, DeliveryNote, OilPurchase, SianOperation, TankMovement
from oilmill.services import bulk_oil, delivery_notes, purchases, stock
from oilmill.services.einvoicing import drafts
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.services.purchases import PurchaseError
from oilmill.services.sian import checks, sources
from oilmill.tests import sian_helpers
from oilmill.tests.factories import OilAnalysisFactory, OilSampleFactory, UserFactory
from oilmill.tests.own_account_helpers import REASON, TODAY, compensation, office, policy, setup, supplier, tank
from oilmill.tests.own_account_helpers import buyer as purchase_buyer

D = Decimal
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


def _json(client, method, url, body=None):
    return getattr(client, method)(url, json.dumps(body if body is not None else {}), content_type="application/json")


def _buy(seller, storage, kg="6000.00", **fields):
    purchase, warnings = bulk_oil.record_oil_purchase({"supplier_id": seller.id, "tank_id": storage.id, "kg": kg,
                                                       "category": fields.pop("category", "evo"), **fields}, actor=office())
    return purchase, warnings


def _line(purchase):
    return sian_helpers.line(sources.movement_key(purchase.load_movement_id))


# --- bought from a supplier (C0/C1/C2, P-15) ---------------------------------------------------------------


def test_a_purchase_from_a_supplier_loads_the_mills_tank_with_its_c_code():
    p1 = tank("P1")
    italian = supplier("IT", regime="ordinary")
    purchase, warnings = _buy(italian, p1, "1000.00", unit_price="6.5000", ddt_number="DDT 4", ddt_date=TODAY.isoformat())
    assert warnings == [] and (purchase.amount, purchase.amount_fixed_on) == (D("6500.00"), TODAY)
    movement = purchase.load_movement
    assert (movement.kind, movement.owner_id, movement.kg, movement.storage_tank_id) == ("purchase_load", None, D("1000.00"), p1.id)
    line = _line(purchase)
    assert (line.code.code, line.customer_id, line.is_third_party, line.tank_id, str(line.oil_kg), line.category) == (
        "C0", italian.id, False, p1.id, "1000.00", "evo")
    assert (line.document_type, line.document_number, line.origin_code) == ("customer_ddt", "DDT 4", "1")
    results = {r["code"]: r for r in checks.run([line], policy=AdminPolicy.get_current())[line.id]}
    assert results["subject_code"]["passed"] and results["stock_non_negative"]["passed"]
    assert stock.balance(p1, owner=None) == D("1000.00")
    french = _buy(supplier("FR"), tank(), "100.00")[0]
    tunisian = _buy(supplier("TN"), tank(), "100.00")[0]
    # the domain fix of wave H (B-3, guida v6 pp. 55-56): the country's Italian name as the origin specific
    assert (_line(french).code.code, _line(french).origin_code, _line(french).origin_specific) == ("C1", "2", "Francia")
    assert (_line(tunisian).code.code, _line(tunisian).origin_code) == ("C2", "4")


def test_p15_an_origin_other_than_the_tanks_asks_the_blend_designation():
    blend = tank("P3")
    _buy(supplier("IT"), blend, "500.00", origin_code="3")  # a blend of the EU already there
    spanish = supplier("ES")
    with pytest.raises(PurchaseError) as refused:
        _buy(spanish, blend, "200.00")
    warning = refused.value.extra["warnings"][0]
    assert (refused.value.status, refused.value.code) == (409, "confirmation_required")
    assert (warning["code"], warning["declared_origin_code"], warning["proposed_origin_code"]) == ("origin_tank_mismatch", "2", "3")
    with pytest.raises(PurchaseError) as refused:
        _buy(spanish, blend, "200.00", acknowledge=["origin_tank_mismatch"])
    assert refused.value.code == "reason_required"
    purchase, warnings = _buy(spanish, blend, "200.00", acknowledge=["origin_tank_mismatch"], reason=REASON)
    assert (purchase.declared_origin_code, purchase.origin_code, purchase.confirmation_reason) == ("2", "3", REASON)
    line = _line(purchase)
    assert (line.code.code, line.origin_code, line.origin_specific) == ("C1", "3", "")
    # the same origin as the tank's asks nothing
    assert _buy(supplier("IT"), tank(), "10.00")[1] == []


def test_a_dop_oil_from_a_third_country_and_the_declared_category():
    with pytest.raises(PurchaseError) as refused:
        _buy(supplier("TN"), tank(), "100.00", certification="dop", certification_name="Terra di Bari")
    assert (refused.value.status, refused.value.code) == (409, "dop_code_not_allowed")
    analysed = tank()
    _buy(supplier("IT"), analysed, "100.00")
    OilAnalysisFactory(sample=OilSampleFactory(tank=analysed, owner=None), proposed_category="virgin")
    _purchase, warnings = _buy(supplier("IT"), analysed, "100.00", category="evo")
    assert [(w["code"], w["declared_category"], w["analysis_category"]) for w in warnings] == [
        ("category_declared_unverified", "evo", "virgin")]
    reserved = tank(reserved_for="third_party")
    with pytest.raises(PurchaseError) as refused:
        _buy(supplier("IT"), reserved, "10.00")
    assert refused.value.extra["warnings"][0]["code"] == "tank_reserved_mismatch"
    for body, code in (({"category": "olive_oil"}, "invalid_category"), ({"kg": "0"}, "invalid_value"),
                       ({"kg": "1.001"}, "invalid_decimal"), ({"tank_id": 999999}, "invalid_tank"),
                       ({"origin_code": "99"}, "invalid_value")):
        with pytest.raises(PurchaseError) as refused:
            _buy(supplier("IT"), tank(), **{"kg": "10.00", **body})
        assert refused.value.code == code, body


def test_a_purchase_is_voided_its_load_reversed_and_its_c_line_cancelled():
    storage = tank()
    seller = supplier("IT")
    purchase, _warnings = _buy(seller, storage, "300.00", unit_price="6.0000")
    assert purchases.payables(supplier_id=seller.id)[0]["terms_days"] == 60  # the oil is not perishable
    payment, _w = purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "100.00", "method": "pos"},
                                                    actor=office())
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_oil_purchase(purchase.id, {"reason": "Olio restituito al fornitore"}, actor=office())
    assert refused.value.code == "oil_purchase_paid"
    purchases.void_supplier_payment(payment.id, {"void_kind": "entry_error", "reason": "Pagamento errato"}, actor=office())
    bulk_oil.void_oil_purchase(purchase.id, {"reason": "Olio restituito al fornitore"}, actor=office())
    assert stock.balance(storage, owner=None) == D("0.00")
    assert TankMovement.objects.filter(reverses_id=purchase.load_movement_id).exists()
    assert _line(purchase).status == "cancelled"
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_oil_purchase(purchase.id, {"reason": "Olio restituito al fornitore"}, actor=office())
    assert refused.value.code == "oil_purchase_voided"
    with pytest.raises(stock.StockError) as refused:
        stock.reverse(TankMovement.objects.get(pk=_buy(seller, storage, "10.00")[0].load_movement_id), reason=REASON,
                      actor=office())
    assert (refused.value.code, refused.value.extra["action"]) == ("use_source_action", "void_oil_purchase")


def test_the_self_invoice_of_the_oil_bought_from_an_exempt_producer():
    exempt = supplier(regime="agri_exempt")
    purchase, _warnings = _buy(exempt, tank(), "100.00", unit_price="7.0000")
    admin = UserFactory(role="admin")
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "purchase", "oil_purchase_ids": [purchase.id]}, actor=admin)
    assert refused.value.extra["threshold"] == "AGRI_COMPENSATION_OLIVE_OIL"
    compensation("AGRI_COMPENSATION_OLIVE_OIL", "8.80")
    einvoice, _warnings = drafts.create({"source": "purchase", "oil_purchase_ids": [purchase.id]}, actor=admin)
    line = einvoice.lines.get()
    assert (line.kind, line.total_price, line.vat_rate, line.oil_purchase_id, einvoice.series.code) == (
        "oil_purchase", D("700.00"), D("8.80"), purchase.id, "AF")
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_oil_purchase(purchase.id, {"reason": "Olio restituito al fornitore"}, actor=office())
    assert refused.value.code == "oil_purchase_invoiced"


# --- a customer's oil bought by the mill (P-08) ---------------------------------------------------


def test_p08_a_customers_oil_in_deposit_bought_by_the_mill():
    s1 = tank("S1")
    customer = sian_helpers.producer()
    sian_helpers.deposit(s1, customer=customer, kg="500.00")
    body = {"source": "customer_tank", "customer_id": customer.id, "from_tank_id": s1.id, "kg": "600.00"}
    with pytest.raises(stock.StockError) as refused:
        bulk_oil.record_oil_purchase(body, actor=office())
    assert (refused.value.code, refused.value.extra["available_kg"]) == ("stock_negative", "500.00")
    purchase, _warnings = bulk_oil.record_oil_purchase({**body, "kg": "200.00", "unit_price": "7.0000"}, actor=office())
    unload, load = purchase.unload_movement, purchase.load_movement
    assert (unload.kind, unload.owner_id, unload.kg, unload.storage_tank_id) == ("sold_to_mill_unload", customer.id, D("200.00"), s1.id)
    assert (load.kind, load.owner_id, load.kg, load.storage_tank_id) == ("purchase_load", None, D("200.00"), s1.id)
    assert (stock.balance(s1, owner=customer.id), stock.balance(s1, owner=None)) == (D("300.00"), D("200.00"))
    t6 = sian_helpers.line(sources.movement_key(unload.id))
    assert (t6.code.code, t6.customer_id, t6.is_third_party, str(t6.oil_kg), t6.document_type, t6.document_date) == (
        "T6", customer.id, True, "200.00", "see_notes", TODAY)
    assert t6.notes.startswith(sources.PURCHASE_T6_NOTE) and sources.INVOICE_PLACEHOLDER in t6.notes
    c0 = sian_helpers.line(sources.movement_key(load.id))
    assert (c0.code.code, c0.customer_id, c0.is_third_party, str(c0.oil_kg), c0.document_type) == (
        "C0", customer.id, False, "200.00", "see_notes")
    results = {r["code"]: r for r in checks.run([t6], policy=AdminPolicy.get_current())[t6.id]}
    assert results["document_required"]["passed"] is False and results["document_required"]["invoice_reference_missing"]


def test_p08_a_part_of_the_oil_given_back_at_once_bought_by_the_mill():
    customer = sian_helpers.producer()
    ticket, batch = sian_helpers.complete(customer=customer, kg="300.00", destination="t0a")
    p1 = tank("P1")
    body = {"source": "customer_milling", "customer_id": customer.id, "ticket_id": ticket.id, "tank_id": p1.id}
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.record_oil_purchase({**body, "kg": "301.00"}, actor=office())
    assert (refused.value.code, refused.value.extra["available_kg"]) == ("stock_negative", "300.00")
    purchase, _warnings = bulk_oil.record_oil_purchase({**body, "kg": "100.00"}, actor=office())
    assert purchase.unload_movement is None and purchase.load_movement.owner_id is None
    assert str(sian_helpers.batch_line(batch, "T0A").oil_kg) == "300.00"  # the T0A registers all the oil
    assert _line(purchase).code.code == "C0"
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.record_oil_purchase({**body, "kg": "201.00"}, actor=office())
    assert refused.value.extra["available_kg"] == "200.00"
    other_ticket, _batch = sian_helpers.complete(kg="50.00", destination="t0b", storage=tank())
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.record_oil_purchase({**body, "ticket_id": other_ticket.id, "kg": "10.00"}, actor=office())
    assert refused.value.code == "invalid_ticket"


# --- bulk sales (P-09) ----------------------------------------------------------------------------------


def _sale(buyer, storage, kg="5000.00", **fields):
    lines = fields.pop("lines", [{"tank_id": storage.id, "kg": kg, "unit_price": "8.0000", "vat_rate": "4.00"}])
    return bulk_oil.record_bulk_sale({"buyer_id": buyer.id if buyer else None, "lines": lines, **fields}, actor=office())


def test_p09_a_bulk_sale_registers_s1_its_ddt_and_its_deferred_invoice():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "6000.00")
    buyer = purchase_buyer("IT", sdi_recipient_code="ABC1234")
    sale, warnings = _sale(buyer, p1)
    assert [w["code"] for w in warnings] == ["invoice_suggestion"] and warnings[0]["document_type"] is None
    assert warnings[0]["td01_due"] == (TODAY + timedelta(days=12)).isoformat() and warnings[0]["td24_due"] == "2026-12-15"
    line = sale.lines.get()
    assert (line.category, line.kg, line.amount, sale.taxable_amount, sale.vat_amount, sale.total_amount) == (
        "evo", D("5000.00"), D("40000.00"), D("40000.00"), D("1600.00"), D("41600.00"))
    s1 = sian_helpers.line(sources.sale_key(line.id))
    assert (s1.code.code, s1.customer_id, s1.principal_customer_id, s1.tank_id, str(s1.oil_kg), s1.category) == (
        "S1", buyer.id, None, p1.id, "5000.00", "evo")
    assert stock.balance(p1, owner=None) == D("1000.00")
    note, _warnings = bulk_oil.issue_sale_note(sale.id, {}, actor=office())
    assert (note.kind, note.customer_id, note.lines.get().tank_movement_id) == ("oil_sale", buyer.id, line.tank_movement_id)
    s1.refresh_from_db()
    assert (s1.document_type, s1.document_number) == ("ddt", f"{note.number}/{note.year}")
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.issue_sale_note(sale.id, {}, actor=office())
    assert refused.value.code == "sale_in_ddt"
    admin = UserFactory(role="admin")
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "bulk_sale", "sale_ids": [sale.id]}, actor=admin)
    assert (refused.value.code, refused.value.extra["allowed"]) == ("document_type_required", ["TD01", "TD24"])
    policy(bulk_sale_invoice_mode="td24")
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id]}, actor=admin)
    invoice_line = einvoice.lines.get()
    assert (einvoice.document_type, einvoice.series.code, einvoice.customer_id, einvoice.issued_on) == ("TD24", "D", buyer.id,
                                                                                                         note.issued_on)
    assert (invoice_line.kind, invoice_line.delivery_note_id, invoice_line.total_price, invoice_line.vat_rate) == (
        "oil_sale", note.id, D("40000.00"), D("4.00"))
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "bulk_sale", "sale_ids": [sale.id]}, actor=admin)
    assert refused.value.code == "already_invoiced"
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_bulk_sale(sale.id, {"reason": "Vendita registrata per errore"}, actor=office())
    assert refused.value.code == "sale_in_ddt"


def test_p09_a_french_buyer_is_s2_and_oil_in_attesa_is_not_sold():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "1000.00")
    sale, _warnings = _sale(purchase_buyer("FR"), p1, "100.00")
    assert sian_helpers.line(sources.sale_key(sale.lines.get().id)).code.code == "S2"
    p2 = tank("P2")
    _buy(supplier("IT"), p2, "1000.00", category="pending")
    buyer = purchase_buyer("IT")
    with pytest.raises(PurchaseError) as refused:
        _sale(buyer, p2, "100.00")
    assert (refused.value.status, refused.value.code, refused.value.extra["tank_id"]) == (409, "category_unclassified_sale", p2.id)
    # the domain fix of wave H (M-5, guida v6 §7.7 p. 56): never with a confirmation, whatever the policy row holds
    policy(bulk_sale_unclassified="confirm")
    with pytest.raises(PurchaseError) as refused:
        _sale(buyer, p2, "100.00", acknowledge=["category_unclassified_sale"], reason=REASON)
    assert refused.value.code == "category_unclassified_sale"
    with pytest.raises(stock.StockError) as refused:
        _sale(buyer, p1, "5000.00")
    assert refused.value.code == "stock_negative"


def test_bulk_oil_is_never_sold_to_a_consumer_and_a_buyer_outside_the_oil_trade_confirms():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "1000.00")
    private = supplier("IT", regime="private", vat_number="01234567897")
    without_vat = supplier("IT", regime="ordinary")
    for consumer in (private, without_vat):
        with pytest.raises(PurchaseError) as refused:
            _sale(consumer, p1, "100.00")
        assert (refused.value.status, refused.value.code, refused.value.extra) == (
            409, "bulk_to_consumer_forbidden", {"customer_id": consumer.id, "field": "buyer_id"})
    trader = supplier("DE", regime="ordinary", vat_number="DE123456789")
    with pytest.raises(PurchaseError) as refused:
        _sale(trader, p1, "100.00", recipient_id=private.id)  # a triangulation towards a consumer
    assert (refused.value.code, refused.value.extra) == ("bulk_to_consumer_forbidden", {"customer_id": private.id,
                                                                                      "field": "recipient_id"})
    assert not BulkOilSale.objects.exists() and not TankMovement.objects.filter(kind="sale_unload").exists()
    assert not SianOperation.objects.filter(source_key__startswith="sale:").exists()
    # a VAT number without a SIAN code nor the flag of an oil operator (a restaurant): a confirmation
    restaurant = supplier("IT", regime="ordinary", vat_number="01234567897", sian_subject_code="")
    with pytest.raises(PurchaseError) as refused:
        _sale(restaurant, p1, "100.00")
    assert (refused.value.code, refused.value.extra["warnings"]) == ("confirmation_required", [
        {"code": "bulk_buyer_not_oil_operator", "severity": "warning", "confirm": True, "customer_id": restaurant.id}])
    with pytest.raises(PurchaseError) as refused:
        _sale(restaurant, p1, "100.00", acknowledge=["bulk_buyer_not_oil_operator"])
    assert refused.value.code == "reason_required"
    sale, _warnings = _sale(restaurant, p1, "100.00", acknowledge=["bulk_buyer_not_oil_operator"], reason=REASON)
    assert (sale.acknowledged, sale.confirmation_reason) == (["bulk_buyer_not_oil_operator"], REASON)
    Customer.objects.filter(pk=restaurant.pk).update(is_oil_operator=True)
    sale, _warnings = _sale(restaurant, p1, "100.00")
    assert (sale.acknowledged, sale.confirmation_reason) == ([], "")
    assert sale.buyer_id == restaurant.id and stock.balance(p1, owner=None) == D("800.00")


def test_a_buyer_abroad_is_suggested_an_invoice_issued_outside_the_mill():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "1000.00")
    policy(bulk_sale_invoice_mode="td24")
    for country, code in (("FR", "S2"), ("US", "S3")):
        sale, warnings = _sale(purchase_buyer(country), p1, "100.00")
        assert sian_helpers.line(sources.sale_key(sale.lines.get().id)).code.code == code
        (suggestion,) = [warning for warning in warnings if warning["code"] == "invoice_suggestion"]
        assert (suggestion["document_type"], suggestion["td01_due"], suggestion["td24_due"]) == ("external_invoice", None, None)
    _sale_it, warnings = _sale(purchase_buyer("IT"), p1, "100.00")
    assert [warning["document_type"] for warning in warnings if warning["code"] == "invoice_suggestion"] == ["TD24"]


def test_a_triangulation_a_deposit_and_a_transfer_between_sites():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "1000.00")
    buyer, recipient = purchase_buyer("DE"), purchase_buyer("IT")
    sale, _warnings = _sale(buyer, p1, "100.00", recipient_id=recipient.id)
    line = sian_helpers.line(sources.sale_key(sale.lines.get().id))
    assert (line.code.code, line.customer_id, line.principal_customer_id) == ("S2", recipient.id, buyer.id)
    deposit, _warnings = _sale(recipient, p1, "100.00", destination="third_party_deposit",
                               lines=[{"tank_id": p1.id, "kg": "100.00"}])
    assert sian_helpers.line(sources.sale_key(deposit.lines.get().id)).code.code == "S5"
    transfer, _warnings = bulk_oil.record_bulk_sale({"destination": "own_site", "lines": [{"tank_id": p1.id, "kg": "50.00"}]},
                                                    actor=office())
    line = sian_helpers.line(sources.sale_key(transfer.lines.get().id))
    assert (line.code.code, line.customer_id) == ("S4", None)
    note, _warnings = bulk_oil.issue_sale_note(transfer.id, {}, actor=office())
    assert note.customer_id is None and note.snapshot["recipient"]["own_site"] is True
    admin = UserFactory(role="admin")
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "bulk_sale", "sale_ids": [deposit.id], "document_type": "TD01"}, actor=admin)
    assert refused.value.code == "not_a_sale"


def test_a_sale_voided_after_its_ddt_and_the_alicomp_line():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "1000.00")
    buyer = purchase_buyer("IT")
    sale, _warnings = _sale(buyer, p1, "100.00")
    note, _warnings = bulk_oil.issue_sale_note(sale.id, {}, actor=office())
    key = sources.sale_key(sale.lines.get().id)
    delivery_notes.void(note.id, reason="DDT emesso per errore", actor=UserFactory(role="admin"))
    line = sian_helpers.line(key)
    assert (line.document_type, line.document_number) == ("", "")
    policy(einvoice_ali_comp="on")
    admin = UserFactory(role="admin")
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=admin)
    assert refused.value.code == "compensation_rate_missing"
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD24"}, actor=admin)
    assert refused.value.code in ("ddt_required", "compensation_rate_missing")
    compensation("AGRI_COMPENSATION_OLIVE_OIL", "8.80")
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=admin)
    assert einvoice.lines.get().other_data == [{"type": "ALI-COMP", "text": "Aliquota di compensazione", "number": "8.80"}]
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_bulk_sale(sale.id, {"reason": "Vendita registrata per errore"}, actor=office())
    assert refused.value.code == "sale_invoiced"
    einvoice.lines.all().delete()
    einvoice.delete()
    bulk_oil.void_bulk_sale(sale.id, {"reason": "Vendita registrata per errore"}, actor=office())
    assert stock.balance(p1, owner=None) == D("1000.00") and sian_helpers.line(key).status == "cancelled"
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_bulk_sale(sale.id, {"reason": "Vendita registrata per errore"}, actor=office())
    assert refused.value.code == "sale_voided"


def test_sale_validation():
    p1 = tank("P1")
    _buy(supplier("IT"), p1, "100.00")
    buyer = purchase_buyer("IT")
    for body, code in (({"lines": []}, "lines_required"),
                       ({"lines": [{"tank_id": p1.id, "kg": "10.00", "unit_price": "8.0000"}]}, "vat_rate_required"),
                       ({"lines": [{"tank_id": p1.id, "kg": "10.00", "unit_price": "8.0000", "vat_rate": "0"}]},
                        "vat_nature_required"),
                       ({"lines": [{"tank_id": p1.id, "kg": "1"}, {"tank_id": p1.id, "kg": "1"}]}, "invalid_value"),
                       ({"destination": "third_party_deposit", "recipient_id": buyer.id, "lines": [{"tank_id": p1.id, "kg": "1"}]},
                        "invalid_value")):
        with pytest.raises(PurchaseError) as refused:
            bulk_oil.record_bulk_sale({"buyer_id": buyer.id, **body}, actor=office())
        assert (refused.value.status, refused.value.code) == (400, code), body
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.record_bulk_sale({"lines": [{"tank_id": p1.id, "kg": "1"}]}, actor=office())
    assert refused.value.code == "invalid_value"


def test_the_bulk_oil_api(client):
    client.force_login(UserFactory(role="office"))
    p1 = tank("P1")
    seller = supplier("IT")
    response = _json(client, "post", "/api/v1/purchases/oil-purchases/",
                     {"supplier_id": seller.id, "tank_id": p1.id, "kg": "800.00", "category": "evo", "unit_price": "6.0000"})
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["kg"], data["amount"], data["tank_code"], data["supplier"]["id"]) == ("800.00", "4800.00", "P1", seller.id)
    assert data["payable"]["terms_days"] == 60
    buyer = purchase_buyer("IT")
    sale = _json(client, "post", "/api/v1/purchases/bulk-sales/",
                 {"buyer_id": buyer.id, "lines": [{"tank_id": p1.id, "kg": "300.00", "unit_price": "8.0000", "vat_rate": "4.00"}]})
    assert sale.status_code == 201, sale.content
    assert sale.json()["lines"][0]["category"] == "evo" and sale.json()["total_amount"] == "2496.00"
    note = _json(client, "post", f"/api/v1/purchases/bulk-sales/{sale.json()['id']}/delivery-note/")
    assert note.status_code == 201 and note.json()["delivery_note"]["status"] == "issued"
    assert DeliveryNote.objects.get(pk=note.json()["note_id"]).kind == "oil_sale"
    listing = client.get("/api/v1/purchases/bulk-sales/", {"buyer_id": buyer.id}).json()
    assert [row["id"] for row in listing["results"]] == [sale.json()["id"]]
    refused = _json(client, "post", "/api/v1/purchases/bulk-sales/", {"buyer_id": buyer.id, "lines": [{"tank_id": p1.id}]})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_value")
    voided = _json(client, "post", f"/api/v1/purchases/oil-purchases/{data['id']}/void/", {"reason": "Acquisto inserito due volte"})
    assert (voided.status_code, voided.json()["code"]) == (409, "stock_negative")  # 300 kg of it were sold
    assert OilPurchase.objects.get(pk=data["id"]).voided_at is None
    assert BulkOilSale.objects.count() == 1 and SianOperation.objects.filter(source_key__startswith="sale:").count() == 1


def test_the_rebuild_creates_the_own_accounts_drafts():
    from oilmill.services.sian import register

    p1 = tank("P1")
    purchase, _warnings = _buy(supplier("IT"), p1, "100.00")
    sale, _warnings = _sale(purchase_buyer("IT"), p1, "10.00")
    SianOperation.objects.all().delete()
    result = register.rebuild(actor=UserFactory(role="admin"))
    keys = set(SianOperation.objects.values_list("source_key", flat=True))
    assert {sources.movement_key(purchase.load_movement_id), sources.sale_key(sale.lines.get().id)} <= keys
    assert result["created"] >= 2


def test_the_origin_helpers():
    assert sources.merge_origins({("1", ""), ("2", "ES")}) == ("3", "")
    assert sources.merge_origins({("4", "TN"), ("4", "MA")}) == ("7", "")
    assert sources.merge_origins({("1", ""), ("4", "TN")}) == ("9", "")
    assert sources.merge_origins({("2", "ES")}) == ("2", "ES") and sources.merge_origins(set()) == ("", "")
    assert date(2026, 11, 25) == TODAY
