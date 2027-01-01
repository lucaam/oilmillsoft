"""WH-R, the counter sale with the cash register (docs/specs/parere-ondata-h.md §5; services.retail,
views/retail.py): the two phases of a sale (the draft books the stock, the confirmation records the
till's document), the payment split and the POS, the void and the return (quarantine or back on sale),
the sale without its document, the invoice on request, the daily close, the S0 drafts per period, every
refusal and warning of §5.4, the roles, the events after the commit, the privacy of the audit, the races
on the locks shared with the warehouse and the payments, the migration 0129 forward and back. The
criteria R-01…R-09 of §5.5 are named in the tests."""

import json
import threading
from datetime import timedelta

import pytest
from django.db import close_old_connections, connection
from django.db.migrations.executor import MigrationExecutor
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    BottlingRun,
    ByProductMovement,
    ByProductSale,
    EInvoice,
    FinishedGoodsMovement,
    FiscalDocument,
    FiscalDocumentCredit,
    Payment,
    ReconciliationItem,
    RetailSale,
    SianOperation,
)
from oilmill.services import credits, finished_goods, reconciliation, retail
from oilmill.services.einvoicing import rt
from oilmill.services.sian import sources
from oilmill.tests import retail_helpers as h
from oilmill.tests.bottling_helpers import STAFF, can, criteria_lot
from oilmill.tests.credit_helpers import collected_partita, pay
from oilmill.tests.factories import CustomerFactory, UserFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.retail_helpers import D, R, line, office_user
from oilmill.tests.sian_helpers import mark_sent
from oilmill.tests.stock_helpers import ROLES, login

pytestmark = pytest.mark.django_db
FGM = FinishedGoodsMovement


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return login(Client(), R.ROLE_ADMIN)


def _refused(call, status, code, error=retail.RetailError):
    with pytest.raises(error) as refused:
        call()
    assert (refused.value.status, refused.value.code) == (status, code), refused.value.as_dict()
    return refused.value


def _stock(run, fmt):
    return finished_goods.units_in_stock(run.id, fmt.id)


def _policy(**fields):
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(**fields)


def _items(code, **filters):
    return ReconciliationItem.objects.filter(code=code, status=ReconciliationItem.STATUS_OPEN, **filters)


# --- R-01: the sale, its document and the POS -----------------------------------------------------


def test_r01_a_sale_of_two_bottles_paid_cash_and_pos_records_its_document_and_lowers_the_stock(office):
    run, fmt, article, _item = h.counter(units=20)
    made = h.post(office, h.SALES, {"lines": [line(run, article, 2)], "amount_cash": "10.00", "amount_electronic": "14.00"})
    assert made.status_code == 201, made.content
    sale = made.json()["sale"]
    assert (sale["status"], sale["total_amount"], sale["amount_cash"], sale["amount_electronic"], sale["customer"]) == (
        "draft", "24.00", "10.00", "14.00", None)
    assert (sale["lines"][0]["unit_price"], sale["lines"][0]["vat_rate"], sale["lines"][0]["amount_gross"], sale["lines"][0]["liters"]) == (
        "12.0000", "4.00", "24.00", "1.50")
    # the draft books the two bottles: the warehouse still has them, nothing else may take them
    assert _stock(run, fmt) == 20 and finished_goods.available(run.id, fmt.id) == 18
    confirmed = h.post(office, f"{h.SALES}{sale['id']}/confirm/", h.document(number="0012-0034"))
    assert confirmed.status_code == 200, confirmed.content
    body = confirmed.json()["sale"]
    assert (body["status"], body["sold_on"], body["fiscal_document"]["number"]) == ("confirmed", timezone.localdate().isoformat(), "0012-0034")
    document = FiscalDocument.objects.get(pk=body["fiscal_document"]["id"])
    assert (document.kind, document.rt_document_kind, document.amount, document.amount_cash, document.amount_electronic,
            document.rt_serial, document.customer_id) == ("commercial", "sale", D("24.00"), D("10.00"), D("14.00"), h.SERIAL, None)
    assert document.vat_breakdown == [{"vat_rate": "4.00", "nature": "", "taxable": "23.08", "vat": "0.92"}]
    assert _stock(run, fmt) == 18 and finished_goods.available(run.id, fmt.id) == 18
    movement = FGM.objects.get(kind="retail_sale")
    assert (movement.retail_sale_id, movement.units, movement.liters) == (sale["id"], 2, D("1.50"))
    # the reconciliation compares the 14.00 of the document with the 14.00 collected on the POS: nothing
    assert not ReconciliationItem.objects.filter(status="open").exists()


def test_the_electronic_part_printed_other_than_the_pos_opens_rt_pos_mismatch():
    run, _fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 2)], amount_cash="10.00", amount_electronic="14.00")
    retail.confirm(sale.id, h.document(amount_cash="24.00", amount_electronic="0.00"), actor=office_user())
    item = _items("RT_POS_MISMATCH").get()
    assert (item.severity, item.details["amount_electronic"], item.details["pos_payments"]) == ("high", "0.00", "14.00")


def test_r02_a_document_of_23_for_a_sale_of_24_is_refused_and_nothing_is_written(office):
    run, fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 2)])
    for extra in ({"amount": "23.00"}, {"amount_cash": "23.00"}):
        answer = h.post(office, f"{h.SALES}{sale.id}/confirm/", h.document(**extra))
        assert answer.status_code == 409 and answer.json()["code"] == "rt_amount_mismatch", answer.content
        assert (answer.json()["sale_amount"], answer.json()["rt_amount"]) == ("24.00", "23.00")
    assert RetailSale.objects.get(pk=sale.id).status == "draft"
    assert not FiscalDocument.objects.exists() and _stock(run, fmt) == 20
    # the generic RT endpoint naming the counter sale goes through the same branch
    answer = h.post(office, "/api/v1/rt-documents/", {**h.document(), "amount_cash": "23.00", "retail_sale_id": sale.id})
    assert answer.status_code == 409 and answer.json()["code"] == "rt_amount_mismatch"
    ok = h.post(office, "/api/v1/rt-documents/", {**h.document(), "amount_cash": "24.00", "retail_sale_id": sale.id})
    assert ok.status_code == 201, ok.content
    assert RetailSale.objects.get(pk=sale.id).status == "confirmed" and _stock(run, fmt) == 18


def test_a_document_naming_a_counter_sale_links_no_partita_and_no_payment(office):
    """The counter takes its sale and its articles before the partite, the credits and the payments (retail.void):
    the generic RT endpoint naming a counter sale and linking them would take them the other way round."""
    run, fmt, article, _item = h.counter(units=20)
    customer = CustomerFactory()
    sale, _warnings = h.draft([line(run, article, 1)], customer_id=customer.id)
    _ticket, credit = collected_partita(customer)
    payment = pay(office, customer, "12.00", method="pos", document_pending_reason="Documento da registrare").json()["id"]
    for links in ({"payment_ids": [payment]}, {"credits": [{"credit_id": credit.id, "amount": "12.00"}]}):
        answer = h.post(office, "/api/v1/rt-documents/", {**h.document(), "amount_electronic": "12.00", "retail_sale_id": sale.id,
                                                          **links})
        assert answer.status_code == 400, answer.content
        assert (answer.json()["code"], answer.json()["field"]) == ("sale_document_without_links", "retail_sale_id")
    assert RetailSale.objects.get(pk=sale.id).status == "draft" and _stock(run, fmt) == 20
    assert not FiscalDocument.objects.exists() and not FiscalDocumentCredit.objects.exists()
    assert Payment.objects.get(pk=payment).fiscal_document_id is None


# --- R-03, R-04: the S0 per period ----------------------------------------------------------------


def _week(monkeypatch, run, article, *, period="weekly"):
    """Sales of 2 bottles (1.50 L) on Monday 23/11/2026 and 4 (3.00 L) on Saturday 28/11, recorded on
    Sunday 29/11 (their drafts made on their days)."""
    _policy(retail_s0_period=period)
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 11, 29, 18))
    return [h.sold(run, article, units, issued_on=h.at(2026, 11, day).date()) for day, units in ((23, 2), (28, 4))]


def test_r03_the_sales_of_a_week_are_one_s0_of_the_lot_dated_sunday(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 11, 29, 18))
    run, _fmt, article, _item = h.counter(units=20, performed_at=h.at(2026, 11, 20))
    _week(monkeypatch, run, article)
    key = sources.retail_key(run.id, "2026-W48")
    assert key == f"retail:{run.id}:2026-W48"
    line_ = SianOperation.objects.get(source_key=key)
    assert (line_.code.code, line_.oil_liters, line_.operation_date.isoformat(), line_.due_date.isoformat(), line_.bottling_run_id,
            line_.customer_id, line_.status) == ("S0", D("4.50"), "2026-11-29", "2026-12-05", run.id, None, "draft")
    assert (line_.category, line_.is_organic) == ("evo", False)
    assert "settimana 2026-W48" in line_.notes and run.lot_code in line_.notes


def test_r03_with_the_daily_period_two_lines(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 11, 29, 18))
    run, _fmt, article, _item = h.counter(units=20, performed_at=h.at(2026, 11, 20))
    _week(monkeypatch, run, article, period="daily")
    rows = {row.source_key: (row.oil_liters, row.operation_date.isoformat(), row.due_date.isoformat())
            for row in SianOperation.objects.filter(source_key__startswith="retail:")}
    assert rows == {f"retail:{run.id}:20261123": (D("1.50"), "2026-11-23", "2026-11-29"),
                    f"retail:{run.id}:20261128": (D("3.00"), "2026-11-28", "2026-12-04")}


def test_the_per_sale_period_is_one_line_per_sale(monkeypatch):
    run, _fmt, article, _item = h.counter(units=20)
    _policy(retail_s0_period="per_sale")
    sale = h.sold(run, article, 2)
    line_ = SianOperation.objects.get(source_key=f"retail:{run.id}:sale-{sale.id}")
    assert (line_.oil_liters, line_.operation_date) == (D("1.50"), timezone.localdate())
    assert sources.valid_key(f"retail:{run.id}:sale-{sale.id}") and not sources.valid_key(f"retail:{run.id}:sale")


def test_r04_the_void_of_saturday_lowers_the_draft_s0_and_corrects_an_exported_one(monkeypatch, admin):
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 11, 29, 18))
    run, fmt, article, _item = h.counter(units=20, performed_at=h.at(2026, 11, 20))
    _monday, saturday = _week(monkeypatch, run, article)
    key = sources.retail_key(run.id, "2026-W48")
    voided = h.post(admin, f"{h.SALES}{saturday.id}/void/", {**h.document(), "reason": "Scontrino annullato al banco"})
    assert voided.status_code == 200, voided.content
    assert voided.json()["sale"]["status"] == "voided"
    assert voided.json()["sale"]["void_document"]["rt_document_kind"] == "void"
    assert SianOperation.objects.get(source_key=key).oil_liters == D("1.50")
    assert _stock(run, fmt) == 18  # the 4 bottles of Saturday are back
    assert FiscalDocument.objects.get(pk=saturday.fiscal_document_id).voided_at is not None
    # with the S0 exported, another sale of the week is a revision ``update`` of it
    mark_sent(SianOperation.objects.get(source_key=key), status="exported")
    other = h.sold(run, article, 2, issued_on=h.at(2026, 11, 27).date())
    revisions = list(SianOperation.objects.filter(source_key=key).order_by("revision"))
    assert [(row.revision, row.action, row.oil_liters) for row in revisions] == [(0, "insert", D("1.50")), (1, "update", D("3.00"))]
    assert other.status == "confirmed"


def test_the_s0_endpoint_lists_the_counters_lines(office):
    run, _fmt, article, _item = h.counter(units=20)
    h.sold(run, article, 2)
    rows = office.get(h.S0).json()["results"]
    assert [(row["code"], row["oil_liters"], row["run"]["lot_code"], row["status"]) for row in rows] == [("S0", "1.50", run.lot_code, "draft")]


# --- R-05: the return -----------------------------------------------------------------------------


def test_r05_a_return_of_one_bottle_goes_to_quarantine_with_its_c8(admin):
    run, fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    sale_line = sale.lines.get()
    answer = h.post(admin, f"{h.SALES}{sale.id}/return/", {**h.document(), "lines": [{"line_id": sale_line.id, "units": 1}],
                                                           "reason": "Bottiglia con il tappo difettoso"})
    assert answer.status_code == 201, answer.content
    body = answer.json()
    assert (body["return"]["amount"], body["return"]["restocked"], body["sale"]["lines"][0]["returned_units"]) == ("12.00", False, 1)
    assert [warning["code"] for warning in body["warnings"]] == ["partial_return", "return_in_quarantine"]
    document = FiscalDocument.objects.get(pk=body["return"]["document"]["id"])
    assert (document.rt_document_kind, document.rt_original_id, document.amount) == ("return", sale.fiscal_document_id, D("12.00"))
    returned = FGM.objects.get(kind="return")
    assert (returned.quarantine, returned.units, returned.liters, returned.retail_sale_id) == (True, 1, D("0.75"), sale.id)
    assert finished_goods.available(run.id, fmt.id) == 18 and finished_goods.quarantine_by_format(run.id) == {fmt.id: 1}
    c8 = SianOperation.objects.get(source_key=sources.fg_movement_key(returned.id))
    # domain fix of wave H (M-2, guida v6 p. 68): the return's commercial document, not "vedi note"
    assert (c8.code.code, c8.oil_liters, c8.bottling_run_id, c8.document_type, c8.document_number, c8.document_date) == (
        "C8", D("0.75"), run.id, "commercial", document.number, document.issued_on)
    assert "consumatore finale" in c8.notes
    # a return beyond what is left of the sale
    over = h.post(admin, f"{h.SALES}{sale.id}/return/", {**h.document(), "lines": [{"line_id": sale_line.id, "units": 2}],
                                                         "reason": "Bottiglie restituite dal cliente"})
    assert over.status_code == 400 and over.json()["code"] == "return_exceeds_original"
    # the counter's return is reversed only by the counter
    refused = _refused(lambda: finished_goods.reverse_movement(returned.id, {"reason": "Reso registrato per errore"}, actor=office_user()),
                       409, "use_source_action", error=finished_goods.FinishedGoodsError)
    assert refused.extra["action"] == "retail_return"


def test_the_fiscal_cancellation_of_a_counter_document_is_the_counters_an_entry_error_waits_for_it_again(admin):
    run, fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    original = sale.fiscal_document
    url = f"/api/v1/fiscal-documents/{original.id}/void/"
    refused = h.post(admin, url, {"void_kind": "fiscal_cancellation", "reason": "Scontrino annullato al registratore",
                                  "corrective_number": "0001-0099", "corrective_date": timezone.localdate().isoformat()})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("retail_sale_id"), refused.json().get("action")) == (
        409, "use_source_action", sale.id, "void_retail_sale")
    sold_on = RetailSale.objects.get(pk=sale.id).sold_on.isoformat()
    assert refused.json().get("sold_on") == sold_on
    assert FiscalDocument.objects.get(pk=original.id).voided_at is None
    # the row of the document says it too, so the list disables what the server refuses
    row = next(item for item in admin.get("/api/v1/fiscal-documents/", {"page_size": 100}).json()["results"] if item["id"] == original.id)
    assert (row.get("retail_sale_id"), row.get("sold_on")) == (sale.id, sold_on)
    # the document entered wrong in the program (the till's slip is right): the sale waits for its document again
    voided = h.post(admin, url, {"void_kind": "entry_error", "reason": "Documento registrato con il numero sbagliato"})
    assert voided.status_code == 200, voided.content
    assert (RetailSale.objects.get(pk=sale.id).rt_document_pending, RetailSale.objects.get(pk=sale.id).status, _stock(run, fmt)) == (
        True, "confirmed", 18)
    recorded = h.post(admin, f"{h.SALES}{sale.id}/document/", h.document())
    assert recorded.status_code == 200, recorded.content
    assert (recorded.json()["sale"]["rt_document_pending"], recorded.json()["sale"]["fiscal_document"]["id"] != original.id) == (False, True)


def test_a_counter_document_voided_as_an_entry_error_opens_the_sales_item_at_once(admin):
    run, _fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    assert not _items("RETAIL_WITHOUT_RT_DOCUMENT").exists()
    voided = h.post(admin, f"/api/v1/fiscal-documents/{sale.fiscal_document_id}/void/",
                    {"void_kind": "entry_error", "reason": "Documento registrato con il numero sbagliato"})
    assert voided.status_code == 200, voided.content
    # the item opens in the void's transaction, not at the nightly scan
    item = _items("RETAIL_WITHOUT_RT_DOCUMENT").get()
    assert (item.retail_sale_id, item.details["cause"], item.details["amount"]) == (sale.id, "no_document", "24.00")


def test_the_document_of_a_counter_sale_is_voided_or_returned_only_from_the_counter(office):
    from oilmill.services.einvoicing.common import EInvoiceError

    run, fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    original = sale.fiscal_document
    for kind, amount, action in (("void", "24.00", "void_retail_sale"), ("return", "12.00", "retail_return")):
        refused = _refused(lambda kind=kind, amount=amount: rt.record(
            {"rt_document_kind": kind, **h.document(), "rt_original_id": original.id, "amount_cash": amount}, actor=office_user()),
            409, "use_source_action", error=EInvoiceError)
        assert refused.extra == {"document_id": original.id, "retail_sale_id": sale.id, "action": action}
    assert FiscalDocument.objects.get(pk=original.id).voided_at is None
    assert not FiscalDocument.objects.filter(rt_original=original).exists()
    assert (RetailSale.objects.get(pk=sale.id).status, _stock(run, fmt)) == ("confirmed", 18)
    voided = retail.void(sale.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=office_user())
    assert voided.status == "voided" and voided.void_document.rt_original_id == original.id and _stock(run, fmt) == 20


def test_a_return_with_restock_on_goes_back_on_sale_and_the_last_unit_takes_the_rest():
    _policy(retail_return_restock=True)
    run, fmt, article, _item = h.counter(units=20, non_member="10.0000")
    sale, _warnings = h.draft([line(run, article, 3)])
    sale, _warnings = retail.confirm(sale.id, h.document(), actor=office_user())
    sale_line = sale.lines.get()
    first, warnings = retail.return_sale(sale.id, {**h.document(), "lines": [{"line_id": sale_line.id, "units": 2}],
                                                   "reason": "Il cliente ha cambiato idea"}, actor=office_user())
    assert first.restocked and "return_in_quarantine" not in [warning["code"] for warning in warnings]
    assert finished_goods.available(run.id, fmt.id) == 19 and not finished_goods.quarantine_by_format(run.id)
    assert list(FGM.objects.filter(kind="restock").order_by("id").values_list("direction", "quarantine")) == [(-1, True), (1, False)]
    last, _warnings = retail.return_sale(sale.id, {**h.document(), "lines": [{"line_id": sale_line.id, "units": 1}],
                                                   "reason": "Il cliente ha cambiato idea"}, actor=office_user())
    assert (first.amount, last.amount) == (D("20.00"), D("10.00"))
    # the whole sale given back voids its document; the sale stands, without an item
    assert FiscalDocument.objects.get(pk=sale.fiscal_document_id).voided_at is not None
    assert not _items("RETAIL_WITHOUT_RT_DOCUMENT").exists()
    _refused(lambda: retail.void(sale.id, {**h.document(), "reason": "Annullo dopo il reso totale"}, actor=office_user()),
             409, "sale_has_returns")


def test_a_return_before_the_sale_and_a_document_of_another_customer_are_refused(office):
    from oilmill.services.einvoicing.common import EInvoiceError

    run, _fmt, article, _item = h.counter(units=20, performed_at=timezone.now() - timedelta(days=3))
    sale = h.sold(run, article, 2, issued_on=timezone.localdate() - timedelta(days=1))
    body = {**h.document(), "lines": [{"line_id": sale.lines.get().id, "units": 1}], "reason": "Bottiglia restituita dal cliente",
            "issued_on": (timezone.localdate() - timedelta(days=2)).isoformat()}
    refused = _refused(lambda: retail.return_sale(sale.id, body, actor=office_user()), 400, "date_before_original",
                       error=EInvoiceError)
    assert refused.extra["original_date"] == (timezone.localdate() - timedelta(days=1)).isoformat()
    # the generic RT endpoint naming another customer than the counter sale's
    draft, _warnings = h.draft([line(run, article, 1)])
    other = CustomerFactory()
    answer = h.post(office, "/api/v1/rt-documents/", {**h.document(), "amount_cash": "12.00", "retail_sale_id": draft.id,
                                                      "customer_id": other.id})
    assert answer.status_code == 400 and answer.json()["code"] == "rt_customer_mismatch"
    assert RetailSale.objects.get(pk=draft.id).status == "draft"


def test_restocking_from_the_quarantine(admin):
    run, fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    retail.return_sale(sale.id, {**h.document(), "lines": [{"line_id": sale.lines.get().id, "units": 2}],
                                 "reason": "Confezioni integre restituite"}, actor=office_user())
    assert admin.get(h.QUARANTINE).json()["results"][0]["units"] == 2
    over = h.post(admin, h.RESTOCK, {"run_id": run.id, "format_id": fmt.id, "units": 3, "reason": "Confezioni controllate e integre"})
    assert over.status_code == 409 and over.json()["code"] == "quarantine_insufficient" and over.json()["available_units"] == 2
    ok = h.post(admin, h.RESTOCK, {"run_id": run.id, "format_id": fmt.id, "units": 2, "reason": "Confezioni controllate e integre"})
    assert ok.status_code == 201, ok.content
    assert finished_goods.available(run.id, fmt.id) == 20 and not admin.get(h.QUARANTINE).json()["results"]
    restock = FGM.objects.filter(kind="restock").first()
    _refused(lambda: finished_goods.reverse_movement(restock.id, {"reason": "Rimessa in vendita sbagliata"}, actor=office_user()),
             409, "use_source_action", error=finished_goods.FinishedGoodsError)


# --- R-06: the cash limit -------------------------------------------------------------------------


def test_r06_cash_of_5000_is_refused(office):
    run, _fmt, article, _item = h.counter(units=20, non_member="2500.0000")
    answer = h.post(office, h.SALES, {"lines": [line(run, article, 2)]})
    assert answer.status_code == 400 and answer.json()["code"] == "cash_limit", answer.content
    assert (answer.json()["limit"], answer.json()["amount_cash"]) == ("5000.00", "5000.00")
    ok = h.post(office, h.SALES, {"lines": [line(run, article, 2)], "amount_cash": "4999.99", "amount_electronic": "0.01"})
    assert ok.status_code == 201, ok.content
    # the document printed all in cash is refused too
    sale_id = ok.json()["sale"]["id"]
    answer = h.post(office, f"{h.SALES}{sale_id}/confirm/", h.document(amount_cash="5000.00", amount_electronic="0.00"))
    assert answer.status_code == 400 and answer.json()["code"] == "cash_limit"


def test_the_cash_of_a_known_customer_in_the_window_asks_a_confirmation_with_a_note():
    customer = CustomerFactory()
    run, _fmt, article, _item = h.counter(units=500, kg="343.50", non_member="12.0000")
    h.sold(run, article, 300, customer_id=customer.id)  # 3600.00 in cash
    # 1440.00 more: 5040.00 of the customer's cash within the window
    refused = _refused(lambda: h.draft([line(run, article, 120)], customer_id=customer.id), 409, "confirmation_required")
    assert (refused.extra["warnings"][0]["code"], refused.extra["warnings"][0]["total"]) == ("cash_split_suspect", "5040.00")
    today = timezone.localdate()
    assert (refused.extra["warnings"][0].get("window_from"), refused.extra["warnings"][0].get("window_to")) == (
        (today - timedelta(days=7)).isoformat(), (today + timedelta(days=7)).isoformat())
    _refused(lambda: h.draft([line(run, article, 120)], customer_id=customer.id, acknowledge=["cash_split_suspect"]), 400, "note_required")
    sale, warnings = h.draft([line(run, article, 120)], customer_id=customer.id, acknowledge=["cash_split_suspect"],
                             notes="Due acquisti distinti per la festa")
    assert sale.acknowledged == ["cash_split_suspect"] and warnings[0]["acknowledged"] is True


@pytest.mark.parametrize("acknowledge, answer", [
    ("cash_split_suspect", (409, "confirmation_required")),
    ({"cash_split_suspect": True}, (409, "confirmation_required")),
    ([7, None, {"cash_split_suspect": 1}], (409, "confirmation_required")),
    (["cash_split_suspect", 7], (400, "note_required")),
])
def test_the_acknowledge_of_a_retail_sale_counts_only_the_strings_of_a_list(acknowledge, answer):
    customer = CustomerFactory()
    run, _fmt, article, _item = h.counter(units=500, kg="343.50", non_member="12.0000")
    h.sold(run, article, 300, customer_id=customer.id)
    sales = RetailSale.objects.count()
    _refused(lambda: h.draft([line(run, article, 120)], customer_id=customer.id, acknowledge=acknowledge), *answer)
    assert RetailSale.objects.count() == sales


# --- R-07: a sale without its document ------------------------------------------------------------


def test_r07_a_sale_confirmed_without_its_document_opens_the_item_that_resolves_with_the_document(office):
    run, fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 1)])
    answer = h.post(office, f"{h.SALES}{sale.id}/confirm/", {"rt_document_pending": True})
    assert answer.status_code == 200, answer.content
    assert answer.json()["warnings"][0] == {"code": "RETAIL_WITHOUT_RT_DOCUMENT", "severity": "high", "retail_sale_id": sale.id}
    assert answer.json()["sale"]["rt_document_pending"] is True and _stock(run, fmt) == 19
    item = _items("RETAIL_WITHOUT_RT_DOCUMENT").get()
    assert (item.severity, item.retail_sale_id, item.details["cause"]) == ("high", sale.id, "no_document")
    listed = office.get("/api/v1/reconciliation/items/").json()["results"]
    assert listed[0]["retail_sale"]["id"] == sale.id and "open_retail_sale" in listed[0]["actions"]
    # a return needs the document first
    assert h.post(office, f"{h.SALES}{sale.id}/return/", {**h.document(), "lines": [{"line_id": sale.lines.get().id, "units": 1}],
                                                          "reason": "Reso prima del documento"}).status_code == 403
    _refused(lambda: retail.return_sale(sale.id, {**h.document(), "lines": [{"line_id": sale.lines.get().id, "units": 1}],
                                                  "reason": "Reso prima del documento"}, actor=office_user()), 409, "rt_document_missing")
    recorded = h.post(office, f"{h.SALES}{sale.id}/document/", h.document())
    assert recorded.status_code == 200, recorded.content
    assert recorded.json()["sale"]["fiscal_document"]["amount"] == "12.00" and recorded.json()["sale"]["rt_document_pending"] is False
    assert ReconciliationItem.objects.get(pk=item.pk).status == "resolved"
    again = h.post(office, f"{h.SALES}{sale.id}/document/", h.document())
    assert again.status_code == 409 and again.json()["code"] == "sale_has_document"


def test_with_the_policy_warn_the_item_is_a_warning():
    _policy(retail_require_rt_document="warn")
    run, _fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 1)])
    _sale, warnings = retail.confirm(sale.id, {"rt_document_pending": True}, actor=office_user())
    assert warnings[0]["severity"] == "warning" and _items("RETAIL_WITHOUT_RT_DOCUMENT").get().severity == "warning"


def test_the_amount_not_collected_of_a_sale_stays_an_open_item_until_closed_by_hand(office, admin):
    run, _fmt, article, _item = h.counter(units=20)
    customer = CustomerFactory()
    sale = h.sold(run, article, 2, customer_id=customer.id, amount_cash="19.00", amount_not_collected="5.00")
    item = _items("RETAIL_NOT_COLLECTED").get()
    assert (item.retail_sale_id, item.customer_id, item.severity, item.details) == (
        sale.id, customer.id, "warning", {"retail_sale_id": sale.id, "amount": "5.00", "sold_on": timezone.localdate().isoformat()})
    listed = office.get("/api/v1/reconciliation/items/", {"code": "RETAIL_NOT_COLLECTED"}).json()["results"]
    assert [row["id"] for row in listed] == [item.id] and "open_retail_sale" in listed[0]["actions"]
    assert not _items("RETAIL_NOT_COLLECTED", retail_sale_id=h.sold(run, article, 1).id).exists()  # all collected
    # collected later: closed with a reason, never opened again by the scan
    reconciliation.close_item(item.id, "Incassato il giorno dopo in contanti", actor=admin.user)
    reconciliation.refresh(retail_sale=sale)
    assert ReconciliationItem.objects.get(pk=item.pk).status == "closed" and not _items("RETAIL_NOT_COLLECTED").exists()
    # the void of a sale takes its item away
    other = h.sold(run, article, 1, amount_cash="7.00", amount_not_collected="5.00")
    other_item = _items("RETAIL_NOT_COLLECTED", retail_sale_id=other.id).get()
    retail.void(other.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=office_user())
    assert ReconciliationItem.objects.get(pk=other_item.pk).status == "resolved"


# --- R-08: two cashiers, the last unit ------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_r08_two_cashiers_selling_the_last_unit_one_201_and_one_409():
    h.reseed()
    run, fmt, article, _item = h.counter(units=1, kg="0.69")
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def go(user):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        answer = h.post(client, h.SALES, {"lines": [line(run, article, 1)]})
        results.append((answer.status_code, answer.json().get("code")))
        connection.close()

    threads = [threading.Thread(target=go, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results, key=lambda row: row[0]) == [(201, None), (409, "lot_stock_negative")]
    assert finished_goods.available(run.id, fmt.id) == 0 and RetailSale.objects.count() == 1


# --- R-09: privacy --------------------------------------------------------------------------------


def test_r09_an_anonymous_sale_has_no_customer_and_the_audit_no_personal_data():
    customer = CustomerFactory(full_name="Mario Rossi Bianchi", tax_code="RSSMRA80A01H501U", phone="3331234567")
    run, _fmt, article, _item = h.counter(units=20)
    anonymous = h.sold(run, article, 1)
    assert anonymous.customer_id is None and FiscalDocument.objects.get(pk=anonymous.fiscal_document_id).customer_id is None
    invoiced = h.sold(run, article, 1, customer_id=customer.id, invoice_requested=True)
    EInvoice.objects.filter(retail_sale=invoiced).delete()  # the draft of its invoice, deleted by the office
    retail.void(invoiced.id, {**h.document(), "reason": "Errore di battitura al banco"}, actor=office_user())
    payloads = json.dumps([event.payload for event in AuditEvent.objects.filter(event_type__startswith="retail.")])
    assert payloads.count("retail_sale_id") >= 4
    for personal in ("Mario", "Rossi", "RSSMRA80A01H501U", "3331234567"):
        assert personal not in payloads


# --- the draft's rules ----------------------------------------------------------------------------


def test_the_draft_validates_its_body(office):
    run, _fmt, article, _item = h.counter(units=20)
    cases = [
        ({"lines": []}, 400, "invalid_lines"),
        ({"lines": [{"article_id": article.id, "run_id": run.id, "units": 0}]}, 400, "invalid_quantity"),
        ({"lines": [{"run_id": run.id, "units": 1}]}, 400, "invalid_article"),
        ({"lines": [{"article_id": article.id, "units": 1}]}, 400, "invalid_run"),
        ({"lines": [{"article_id": 999999, "run_id": run.id, "units": 1}]}, 400, "invalid_article"),
        ({"lines": [line(run, article, 1), line(run, article, 2)]}, 400, "duplicate_line"),
        ({"lines": [line(run, article, 1)], "amount_cash": "5.00"}, 400, "payment_split_mismatch"),
        ({"lines": [line(run, article, 1)], "amount_cash": "5.001", "amount_electronic": "7.00"}, 400, "invalid_decimal"),
        ({"lines": [line(run, article, 1)], "invoice_requested": True}, 400, "customer_required_for_invoice"),
        ({"lines": [{"tank_id": 3, "units": 1}]}, 409, "bulk_to_consumer_forbidden"),  # Reg. UE 2022/2104 art. 4
        ({"lines": [{"byproduct_id": 999999, "units": 1}]}, 400, "invalid_byproduct"),
    ]
    for body, status, code in cases:
        answer = h.post(office, h.SALES, body)
        assert (answer.status_code, answer.json().get("code")) == (status, code), (body, answer.content)
    assert not RetailSale.objects.exists()


def test_the_price_comes_from_the_list_with_its_own_rate():
    run, fmt, article, item = h.counter(units=20)
    item.vat_rate = None
    item.save(update_fields=["vat_rate"])
    _refused(lambda: h.draft([line(run, article, 1)]), 400, "vat_rate_required")
    item.is_active = False
    item.save(update_fields=["is_active"])
    _refused(lambda: h.draft([line(run, article, 1)]), 400, "price_missing")
    # a member pays the member's price; prices without VAT add it on top
    item.is_active, item.vat_rate, item.price_member = True, D("4.00"), D("10.0000")
    item.save(update_fields=["is_active", "vat_rate", "price_member"])
    member = CustomerFactory(is_member=True)
    sale, _warnings = h.draft([line(run, article, 1)], customer_id=member.id)
    assert sale.total_amount == D("10.00")
    _policy(price_list_vat_mode="excluded")
    sale, _warnings = h.draft([line(run, article, 1)])
    assert (sale.total_amount, sale.lines.get().amount) == (D("12.48"), D("12.00"))


def test_the_catalogue_says_whose_prices_it_shows_and_a_members_sale_takes_them(office):
    run, _fmt, article, item = h.counter(units=20)
    item.price_member = D("10.0000")
    item.save(update_fields=["price_member"])
    member = CustomerFactory(is_member=True)
    anonymous = office.get(h.CATALOGUE).json()
    assert (anonymous["customer_id"], anonymous["price_basis"], anonymous["products"][0]["unit_gross"]) == (
        None, "non_member", "12.00")
    priced = office.get(h.CATALOGUE, {"customer_id": member.id}).json()
    assert (priced["customer_id"], priced["price_basis"], priced["products"][0]["unit_gross"]) == (member.id, "member", "10.00")
    # the split on the catalogue of the customer adds up to the sale's total
    made = h.post(office, h.SALES, {"lines": [line(run, article, 2)], "customer_id": member.id, "amount_cash": "20.00"})
    assert made.status_code == 201, made.content
    assert made.json()["sale"]["total_amount"] == "20.00"


def test_the_lot_must_be_the_mills_labelled_of_the_articles_format_and_category():
    run, fmt, article, _item = h.counter(units=20)
    _customer, _storage, _order, customer_run, five, _one = criteria_lot()
    _refused(lambda: h.draft([line(customer_run, article, 1)]), 409, "lot_not_of_mill", error=finished_goods.FinishedGoodsError)
    other_format = h.article(can())
    h.price(other_format)
    _refused(lambda: h.draft([line(run, other_format, 1)]), 409, "article_format_mismatch")
    virgin = h.article(fmt, category="virgin")
    h.price(virgin)
    _refused(lambda: h.draft([line(run, virgin, 1)]), 409, "article_category_mismatch")
    BottlingRun.objects.filter(pk=run.pk).update(category="lampante")
    _refused(lambda: h.draft([line(run, article, 1)]), 409, "category_lampante_sale", error=finished_goods.FinishedGoodsError)
    BottlingRun.objects.filter(pk=run.pk).update(category="pending")
    # guida v6 §7.7 p. 56: the oil "in attesa di classificazione" is not put on sale, never with a
    # confirmation, with the code of the warehouse and the DDT; the counter does not offer it
    refused = _refused(lambda: h.draft([line(run, article, 1)]), 409, "category_unclassified_sale",
                       error=finished_goods.FinishedGoodsError)
    assert refused.extra == {"run_id": run.id, "lot_code": run.lot_code, "category": "pending"}
    _refused(lambda: h.draft([line(run, article, 1)], acknowledge=["category_unclassified_sale"]), 409,
             "category_unclassified_sale", error=finished_goods.FinishedGoodsError)
    office_client = login(Client(), R.ROLE_OFFICE)
    assert not [row for row in office_client.get(h.CATALOGUE).json()["products"] if row["run"]["id"] == run.id]
    BottlingRun.objects.filter(pk=run.pk).update(category="evo", labelled=False)
    _refused(lambda: h.draft([line(run, article, 1)]), 409, "lot_unlabelled")
    BottlingRun.objects.filter(pk=run.pk).update(labelled=True, reversed_at=timezone.now())
    _refused(lambda: h.draft([line(run, article, 1)]), 409, "lot_reversed", error=finished_goods.FinishedGoodsError)
    article.is_active = False
    article.save(update_fields=["is_active"])
    _refused(lambda: h.draft([line(run, article, 1)]), 409, "article_inactive")


def test_the_draft_books_the_stock_until_it_is_confirmed_cancelled_or_expired(office):
    run, fmt, article, _item = h.counter(units=3, kg="2.06")
    sale, _warnings = h.draft([line(run, article, 3)])
    # a gift of the warehouse cannot take the units booked
    refused = _refused(lambda: finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1},
                                                     actor=office_user()), 409, "lot_stock_negative", error=finished_goods.FinishedGoodsError)
    assert refused.extra["available_units"] == 0
    _refused(lambda: h.draft([line(run, article, 1)]), 409, "lot_stock_negative")
    catalogue = office.get(h.CATALOGUE).json()
    assert catalogue["products"] == []
    cancelled = h.post(office, f"{h.SALES}{sale.id}/cancel/")
    assert cancelled.status_code == 200 and cancelled.json()["sale"]["status"] == "cancelled"
    assert finished_goods.available(run.id, fmt.id) == 3
    row = office.get(h.CATALOGUE).json()["products"][0]
    assert (row["run"]["lot_code"], row["available_units"], row["unit_gross"], row["article"]["id"]) == (run.lot_code, 3, "12.00", article.id)
    again = h.post(office, f"{h.SALES}{sale.id}/confirm/", h.document())
    assert again.status_code == 409 and again.json()["code"] == "sale_not_draft"
    # an expired draft books nothing; its confirmation checks the stock again
    late, _warnings = h.draft([line(run, article, 3)])
    RetailSale.objects.filter(pk=late.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
    assert finished_goods.available(run.id, fmt.id) == 3
    finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1}, actor=office_user())
    answer = h.post(office, f"{h.SALES}{late.id}/confirm/", h.document())
    assert answer.status_code == 409 and answer.json()["code"] == "lot_stock_negative"
    assert RetailSale.objects.get(pk=late.pk).status == "draft" and not FiscalDocument.objects.exists()


# --- the by-products ------------------------------------------------------------------------------


def test_a_bag_of_pit_at_the_counter_is_a_byproduct_sale_of_the_counter():
    run, _fmt, article, _item = h.counter(units=20)
    product = h.pit(units=10)
    sale, _warnings = h.draft([line(run, article, 1), {"byproduct_id": product.id, "units": 2}], amount_cash="20.00",
                              amount_electronic="0.00")
    assert sale.total_amount == D("20.00")
    _refused(lambda: h.draft([{"byproduct_id": product.id, "units": 9}]), 409, "stock_negative")
    sale, _warnings = retail.confirm(sale.id, h.document(), actor=office_user())
    bp = ByProductSale.objects.get(retail_sale=sale)
    assert (bp.fiscal_document_id, bp.amount, bp.method, bp.customer_id) == (sale.fiscal_document_id, D("8.00"), "cash", None)
    assert ByProductMovement.objects.filter(sale=bp, kind="sale").get().units == 2
    assert not ReconciliationItem.objects.filter(status="open").exists()
    _refused(lambda: retail.return_sale(sale.id, {**h.document(), "reason": "Sacco rotto restituito",
                                                  "lines": [{"line_id": sale.lines.get(kind="byproduct").id, "units": 1}]},
                                        actor=office_user()), 409, "byproduct_return_not_supported")
    retail.void(sale.id, {**h.document(), "reason": "Vendita sbagliata al banco"}, actor=office_user())
    assert ByProductSale.objects.get(pk=bp.pk).voided_at is not None


def test_the_pit_of_a_sale_without_its_document_has_the_counters_item_only():
    product = h.pit(units=10)
    sale, _warnings = h.draft([{"byproduct_id": product.id, "units": 1}])
    retail.confirm(sale.id, {"rt_document_pending": True}, actor=office_user())
    assert list(ReconciliationItem.objects.filter(status="open").values_list("code", flat=True)) == ["RETAIL_WITHOUT_RT_DOCUMENT"]
    retail.record_document(sale.id, h.document(), actor=office_user())
    assert ByProductSale.objects.get(retail_sale=sale).fiscal_document_id == RetailSale.objects.get(pk=sale.id).fiscal_document_id
    assert not ReconciliationItem.objects.filter(status="open").exists()


# --- the invoice on request -----------------------------------------------------------------------


def test_the_invoice_asked_within_the_sale_is_a_td01_draft_referring_to_the_commercial_document():
    customer = CustomerFactory()
    run, _fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 2)], customer_id=customer.id, invoice_requested=True)
    sale, warnings = retail.confirm(sale.id, h.document(number="0003-0011"), actor=office_user())
    assert "invoice_double_count_unverified" in [warning["code"] for warning in warnings]
    einvoice = EInvoice.objects.get(retail_sale=sale)
    assert (einvoice.document_type, einvoice.source, einvoice.customer_id, einvoice.status, einvoice.total_amount) == (
        "TD01", "retail_sale", customer.id, "draft", D("24.00"))
    assert "0003-0011" in einvoice.notes and h.SERIAL in einvoice.notes
    assert f"lotto {run.lot_code}" in einvoice.lines.get().description
    assert FiscalDocument.objects.get(pk=sale.fiscal_document_id).customer_id == customer.id


def test_the_invoice_asked_after_the_sale_warns(office):
    customer = CustomerFactory()
    run, _fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 1)
    assert h.post(office, f"{h.SALES}{sale.id}/invoice/", {}).json()["code"] == "customer_required_for_invoice"
    answer = h.post(office, f"{h.SALES}{sale.id}/invoice/", {"customer_id": customer.id})
    assert answer.status_code == 201, answer.content
    assert [warning["code"] for warning in answer.json()["warnings"]][-2:] == ["invoice_double_count_unverified",
                                                                             "invoice_requested_after_sale"]
    assert RetailSale.objects.get(pk=sale.id).customer_id == customer.id
    again = h.post(office, f"{h.SALES}{sale.id}/invoice/", {"customer_id": customer.id})
    assert again.status_code == 409 and again.json()["code"] == "already_invoiced"
    # the void waits for the invoice; then the void document is the anonymous original's
    body = {**h.document(), "reason": "Scontrino annullato al banco"}
    refused = _refused(lambda: retail.void(sale.id, body, actor=office_user()), 409, "sale_invoiced")
    assert refused.extra["einvoice_id"] == answer.json()["einvoice_id"]
    EInvoice.objects.filter(pk=answer.json()["einvoice_id"]).delete()
    voided = retail.void(sale.id, body, actor=office_user())
    assert voided.status == "voided" and voided.void_document.customer_id is None


# --- the daily close ------------------------------------------------------------------------------


def test_the_daily_close_matches_its_documents_or_opens_the_mismatch(office, admin):
    run, _fmt, article, _item = h.counter(units=20)
    h.sold(run, article, 2, amount_cash="10.00", amount_electronic="14.00")
    sale = h.sold(run, article, 1)
    retail.void(sale.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=office_user())
    body = {"rt_serial": h.SERIAL, "z_number": "0012", "total_amount": "24.00", "amount_cash": "10.00", "amount_electronic": "14.00"}
    made = h.post(office, h.CLOSES, body)
    assert made.status_code == 201, made.content
    assert made.json()["warnings"] == [] and made.json()["close"]["comparison"]["matches"] is True
    assert made.json()["close"]["comparison"]["documents"] == 3
    again = h.post(office, h.CLOSES, body)
    assert again.status_code == 409 and again.json()["code"] == "daily_close_exists"
    close_id = made.json()["close"]["id"]
    # a document recorded after the close changes its comparison
    h.sold(run, article, 1)
    item = _items("RT_DAILY_TOTAL_MISMATCH").get()
    assert (item.rt_daily_close_id, item.details["difference_total"], item.severity) == (close_id, "-12.00", "warning")
    assert h.post(office, f"{h.CLOSES}{close_id}/void/", {"reason": "Totale copiato male dalla chiusura"}).status_code == 403
    voided = h.post(admin, f"{h.CLOSES}{close_id}/void/", {"reason": "Totale copiato male dalla chiusura"})
    assert voided.status_code == 200 and ReconciliationItem.objects.get(pk=item.pk).status == "resolved"
    wrong = h.post(office, h.CLOSES, {**body, "total_amount": "36.00", "amount_cash": "22.00"})
    assert wrong.status_code == 201 and wrong.json()["warnings"] == []
    for bad, code in (({**body, "z_number": "12"}, "invalid_z_number"), ({**body, "rt_serial": ""}, "rt_serial_required"),
                      ({**body, "amount_cash": "1.00"}, "payment_split_mismatch")):
        answer = h.post(office, h.CLOSES, {**bad, "closed_on": (timezone.localdate() - timedelta(days=1)).isoformat()})
        assert answer.status_code == 400 and answer.json()["code"] == code
    day = office.get(h.DAY).json()
    assert day["sales"]["confirmed"] == 2 and day["registers"][0]["rt_serial"] == h.SERIAL
    assert day["registers"][0]["close"]["comparison"]["matches"] is True


def test_a_document_without_its_payment_split_counts_on_either_payment_of_the_close(office, admin):
    run, _fmt, article, _item = h.counter(units=20)
    h.sold(run, article, 2, amount_cash="10.00", amount_electronic="14.00")
    # a commercial document of the register recorded among the fiscal documents, without its split
    credits.create_document({"kind": "commercial", "number": "0001-0099", "rt_serial": h.SERIAL,
                             "issued_on": timezone.localdate().isoformat(), "amount": "10.00"}, actor=office_user())
    body = {"rt_serial": h.SERIAL, "z_number": "0013", "total_amount": "34.00", "amount_cash": "20.00",
            "amount_electronic": "14.00"}
    made = h.post(office, h.CLOSES, body)
    assert made.status_code == 201, made.content
    comparison = made.json()["close"]["comparison"]
    assert (comparison["matches"], comparison["expected_unsplit"], comparison["difference_cash"],
            comparison["difference_electronic"], made.json()["warnings"]) == (True, "10.00", "10.00", "0.00", [])
    assert not _items("RT_DAILY_TOTAL_MISMATCH").exists()
    # the unsplit amount goes to the payments once: more than it on one payment is a mismatch
    close_id = made.json()["close"]["id"]
    assert h.post(admin, f"{h.CLOSES}{close_id}/void/", {"reason": "Totale copiato male dalla chiusura"}).status_code == 200
    wrong = h.post(office, h.CLOSES, {**body, "amount_cash": "30.00", "amount_electronic": "4.00"})
    assert wrong.status_code == 201 and wrong.json()["close"]["comparison"]["matches"] is False
    assert [w["code"] for w in wrong.json()["warnings"]] == ["RT_DAILY_TOTAL_MISMATCH"]
    day = office.get(h.DAY).json()
    assert (day["registers"][0]["total"], day["registers"][0]["cash"], day["registers"][0]["unsplit"]) == ("34.00", "10.00", "10.00")


# --- roles ----------------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_the_counter_by_role(role):
    run, _fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 2)
    client = login(Client(), role)
    staff, admins = role in STAFF, role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN)
    for url in (h.CATALOGUE, h.SALES, f"{h.SALES}{sale.id}/", h.CLOSES, h.DAY, h.S0, h.QUARANTINE, h.RT_STATUS, h.POLICY):
        assert client.get(url).status_code == (200 if staff else 403), (role, url)
    assert h.post(client, h.SALES, {"lines": [line(run, article, 1)]}).status_code == (201 if staff else 403)
    assert h.post(client, f"{h.SALES}{sale.id}/void/", {**h.document(), "reason": "Scontrino annullato al banco"}).status_code == (
        200 if admins else 403)
    assert h.post(client, h.RESTOCK, {}).status_code == (400 if admins else 403)
    assert client.patch(h.POLICY, json.dumps({"retail_void_roles": "staff"}), content_type="application/json").status_code == (
        200 if admins else 403)


def test_anonymous_users_get_401_or_403():
    client = Client()
    for url in (h.CATALOGUE, h.SALES, h.CLOSES):
        assert client.get(url).status_code in (401, 403)


def test_a_void_by_the_office_follows_the_policy(office):
    run, _fmt, article, _item = h.counter(units=20)
    sale = h.sold(run, article, 1)
    body = {**h.document(), "reason": "Scontrino annullato al banco"}
    assert h.post(office, f"{h.SALES}{sale.id}/void/", body).status_code == 403
    _policy(retail_void_roles="staff")
    answer = h.post(office, f"{h.SALES}{sale.id}/void/", body)
    assert answer.status_code == 200, answer.content
    again = h.post(office, f"{h.SALES}{sale.id}/void/", {**h.document(), "reason": "Scontrino annullato al banco"})
    assert again.status_code == 409 and again.json()["code"] == "sale_voided"
    short = h.post(office, f"{h.SALES}{h.sold(run, article, 1).id}/void/", {**h.document(), "reason": "corto"})
    assert short.status_code == 400 and short.json()["code"] == "reason_required"
    other = h.sold(run, article, 1)
    wrong = h.post(office, f"{h.SALES}{other.id}/void/", {**h.document(), "amount": "11.00", "reason": "Scontrino annullato al banco"})
    assert wrong.status_code == 400 and wrong.json()["code"] == "void_amount_mismatch"


# --- the RT adapter and the events ----------------------------------------------------------------


def test_the_manual_adapter_issues_nothing_and_knows_its_last_document(office):
    adapter = rt.rt_adapter("manual")
    assert adapter.status() == {"adapter": "manual", "issues": False, "connected": None}
    assert adapter.last_document() is None
    for call in (lambda: adapter.issue(None, idempotency_key="k"), lambda: adapter.void(None), lambda: adapter.refund(None, [])):
        with pytest.raises(NotImplementedError):
            call()
    run, _fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 1)])
    retail.confirm(sale.id, h.document(number="0007-0042"), actor=office_user())
    status = office.get(h.RT_STATUS).json()
    assert (status["issues"], status["last_document"]["number"], status["last_document"]["rt_serial"]) == (False, "0007-0042", h.SERIAL)
    assert RetailSale.objects.get(pk=sale.id).idempotency_key is not None


def test_the_events_leave_after_the_commit_with_ids_only(office, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    sent = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: sent.append((group, message["payload"])))
    run, _fmt, article, _item = h.counter(units=20)
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        made = h.post(office, h.SALES, {"lines": [line(run, article, 1)]})
    assert made.status_code == 201 and callbacks and not sent
    for callback in callbacks:
        callback()
    events = [payload for _group, payload in sent if payload["event"] == "retail.updated"]
    assert events and {"id": made.json()["sale"]["id"], "status": "draft"}.items() <= events[0].items()
    assert set(events[0]) <= {"event", "id", "status", "actor_id"}

    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    with django_capture_on_commit_callbacks(execute=True):
        confirmed = h.post(office, f"{h.SALES}{made.json()['sale']['id']}/confirm/", h.document())
    assert confirmed.status_code == 200  # Redis down never fails a sale


def test_the_nightly_scan_finds_the_counters_items():
    run, _fmt, article, _item = h.counter(units=20)
    sale, _warnings = h.draft([line(run, article, 1)])
    retail.confirm(sale.id, {"rt_document_pending": True}, actor=office_user())
    ReconciliationItem.objects.all().delete()
    counts = reconciliation.scan()
    assert counts["opened"] >= 1 and _items("RETAIL_WITHOUT_RT_DOCUMENT", retail_sale_id=sale.id).exists()


def test_the_rebuild_creates_the_missing_s0():
    from oilmill.services.sian import register

    run, _fmt, article, _item = h.counter(units=20)
    h.sold(run, article, 2)
    SianOperation.objects.filter(source_key__startswith="retail:").delete()
    result = register.rebuild(actor=None)
    assert SianOperation.objects.filter(source_key__startswith="retail:").get().oil_liters == D("1.50")
    assert result["created"] >= 1


# --- the races on the shared locks ----------------------------------------------------------------

LOT_LOCKS = ((finished_goods, "lock_runs"),)
REFUSALS = (retail.RetailError, finished_goods.FinishedGoodsError, credits.CreditError)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["draft", "gift"])
def test_a_draft_racing_a_gift_of_the_same_lot_never_takes_the_stock_below_zero(monkeypatch, first):
    """Both lock the lot first: the second waits, then sees the first's units gone (or booked)."""
    h.reseed()
    run, fmt, article, _item = h.counter(units=1, kg="0.69")
    actor = office_user()
    booking = ("draft", lambda: retail.create_sale({"lines": [line(run, article, 1)]}, actor=actor), LOT_LOCKS)
    gift = ("gift", lambda: finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1}, actor=actor),
            LOT_LOCKS)
    leader, follower = (booking, gift) if first == "draft" else (gift, booking)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    loser = "gift" if first == "draft" else "draft"
    assert result["outcomes"] == {first: "ok", loser: "lot_stock_negative"}
    assert finished_goods.available(run.id, fmt.id) == 0
    connection.close()


@pytest.mark.django_db(transaction=True)
def test_a_confirmation_racing_a_gift_of_its_lot_keeps_its_booking(monkeypatch):
    """The confirmation holds the sale and then waits for the lot a gift holds; the gift sees the units
    still booked by the draft (its confirmation is not committed) and is refused; the sale goes on."""
    h.reseed()
    run, fmt, article, _item = h.counter(units=2, kg="1.37")
    actor = office_user()
    sale, _warnings = retail.create_sale({"lines": [line(run, article, 2)]}, actor=actor)
    confirmation = ("confirm", lambda: retail.confirm(sale.id, h.document(), actor=actor), ((retail, "_locked_sale"),))
    gift = ("gift", lambda: finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1}, actor=actor),
            LOT_LOCKS)
    result = interleave(monkeypatch, gift, confirmation, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["outcomes"] == {"gift": "lot_stock_negative", "confirm": "ok"}
    assert finished_goods.units_in_stock(run.id, fmt.id) == 0 and RetailSale.objects.get(pk=sale.id).status == "confirmed"
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["void", "payment"])
def test_the_void_of_a_customers_sale_racing_a_payment_of_the_customer_never_deadlocks(monkeypatch, first):
    """The void locks the customer, then the sale, the RT document, the lot; a payment of the same
    customer locks the customer, then its credit: they meet at the customer."""
    from oilmill.tests import einvoice_helpers as eh
    from oilmill.tests.credit_helpers import collected_partita

    h.reseed()
    eh.reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    run, _fmt, article, _item = h.counter(units=5, kg="3.44")
    actor = UserFactory(role=R.ROLE_ADMIN)
    sale = h.sold(run, article, 1, actor=actor, customer_id=customer.id)
    void = ("void", lambda: retail.void(sale.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=actor),
            ((credits, "lock_customer"),))
    body = {"customer_id": customer.id, "amount": "5.00", "method": "pos", "auto_allocate": False,
            "allocations": [{"credit_id": credit.id, "amount": "5.00"}], "document_pending_reason": "Documento da emettere"}
    payment = ("payment", lambda: credits.record_payment(body, actor=actor), ((credits, "lock_customer"),))
    leader, follower = (void, payment) if first == "void" else (payment, void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"void": "ok", "payment": "ok"}
    assert RetailSale.objects.get(pk=sale.id).status == "voided"
    connection.close()


# an anonymous sale's document names no customer, so it certifies a payment of any customer: its void
# and its return take that customer before the sale, as the void of the document does (§1.4)
SALE_LOCKS = ((retail, "_locked_sale"),)
ENTRY_ERROR = {"void_kind": "entry_error", "reason": "Numero errato"}


def _anonymous_sale_paid_by(customer, actor):
    """An anonymous sale of one bottle (12.00) whose commercial document certifies a POS payment of ``customer``."""
    h.reseed()
    run, _fmt, article, _item = h.counter(units=5, kg="3.44")
    sale = h.sold(run, article, 1, actor=actor)
    assert (sale.customer_id, sale.fiscal_document.customer_id) == (None, None)
    paid, _warnings = credits.record_payment({"customer_id": customer.id, "amount": "12.00", "method": "pos", "auto_allocate": False,
                                              "fiscal_document_id": sale.fiscal_document_id}, actor=actor)
    assert paid.fiscal_document_id == sale.fiscal_document_id
    return sale, paid


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["void", "document"])
def test_the_void_of_an_anonymous_sale_racing_the_void_of_its_document_never_deadlocks(monkeypatch, first):
    """The void of the document (entry error) locks the customer of its payment, then the sale. The sale's
    void took the sale and only then, in the RT void, that customer: a deadlock. Now both meet at the
    customer; the first wins, the second finds the document voided or the sale without it."""
    actor = UserFactory(role=R.ROLE_ADMIN)
    sale, paid = _anonymous_sale_paid_by(CustomerFactory(), actor)
    original = sale.fiscal_document_id
    void = ("void", lambda: retail.void(sale.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=actor),
            SALE_LOCKS)
    document = ("document", lambda: credits.void_document(original, ENTRY_ERROR, actor=actor), ((credits, "lock_customer"),))
    leader, follower = (void, document) if first == "void" else (document, void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the payment's customer
    expected = {"void": "ok", "document": "document_voided"} if first == "void" else {"document": "ok", "void": "ok"}
    assert result["outcomes"] == expected
    voided = RetailSale.objects.get(pk=sale.id)
    assert voided.status == "voided"
    assert FiscalDocument.objects.get(pk=original).void_kind == ("fiscal_cancellation" if first == "void" else "entry_error")
    assert list(FiscalDocument.objects.filter(rt_original_id=original).values_list("rt_document_kind", flat=True)) == (
        ["void"] if first == "void" else [])
    assert voided.void_document_id == (FiscalDocument.objects.get(rt_original_id=original).id if first == "void" else None)
    assert AuditEvent.objects.get(event_type="fiscal_document.voided").payload["payment_ids"] == [paid.id]
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["return", "document"])
def test_the_return_of_an_anonymous_sale_racing_the_void_of_its_document_never_deadlocks(monkeypatch, first):
    """The return of the whole sale records the RT return, which voids the original and so locks the customer
    of its payment: before the sale, as the void of the document takes them."""
    actor = UserFactory(role=R.ROLE_ADMIN)
    sale, paid = _anonymous_sale_paid_by(CustomerFactory(), actor)
    original = sale.fiscal_document_id
    body = {**h.document(), "lines": [{"line_id": sale.lines.get().id, "units": 1}], "reason": "Bottiglia resa dal cliente"}
    returned = ("return", lambda: retail.return_sale(sale.id, body, actor=actor), SALE_LOCKS)
    document = ("document", lambda: credits.void_document(original, ENTRY_ERROR, actor=actor), ((credits, "lock_customer"),))
    leader, follower = (returned, document) if first == "return" else (document, returned)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    expected = ({"return": "ok", "document": "document_voided"} if first == "return"
                else {"document": "ok", "return": "rt_document_missing"})
    assert result["outcomes"] == expected
    assert FiscalDocument.objects.get(pk=original).void_kind == ("fiscal_cancellation" if first == "return" else "entry_error")
    assert list(FiscalDocument.objects.filter(rt_original_id=original).values_list("rt_document_kind", flat=True)) == (
        ["return"] if first == "return" else [])
    assert RetailSale.objects.get(pk=sale.id).returns.count() == (1 if first == "return" else 0)
    assert AuditEvent.objects.get(event_type="fiscal_document.voided").payload["payment_ids"] == [paid.id]
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["void", "payment"])
def test_the_void_of_an_anonymous_sale_racing_the_void_of_the_payment_its_document_certifies_never_deadlocks(monkeypatch,
                                                                                                             first):
    """The void of the payment locks its customer and the payment, then its items and its document's: never
    the sale. Both go through, and they meet at the customer."""
    actor = UserFactory(role=R.ROLE_ADMIN)
    sale, paid = _anonymous_sale_paid_by(CustomerFactory(), actor)
    void = ("void", lambda: retail.void(sale.id, {**h.document(), "reason": "Scontrino annullato al banco"}, actor=actor),
            SALE_LOCKS)
    payment = ("payment", lambda: credits.void_payment(paid.id, ENTRY_ERROR, actor=actor), ((credits, "_locked_payment"),))
    leader, follower = (void, payment) if first == "void" else (payment, void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"void": "ok", "payment": "ok"}
    assert RetailSale.objects.get(pk=sale.id).status == "voided"
    assert Payment.objects.get(pk=paid.id).voided_at is not None
    assert FiscalDocument.objects.get(pk=sale.fiscal_document_id).void_kind == "fiscal_cancellation"
    connection.close()


@pytest.mark.django_db(transaction=True)
def test_two_confirmations_of_the_same_draft_confirm_it_once():
    h.reseed()
    run, fmt, article, _item = h.counter(units=5, kg="3.44")
    sale, _warnings = retail.create_sale({"lines": [line(run, article, 2)]}, actor=office_user())
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def go(user, number):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        answer = h.post(client, f"{h.SALES}{sale.id}/confirm/", h.document(number=number))
        results.append((answer.status_code, answer.json().get("code")))
        connection.close()

    threads = [threading.Thread(target=go, args=(user, f"0009-000{index}")) for index, user in enumerate(users, start=1)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results, key=lambda row: row[0]) == [(200, None), (409, "sale_not_draft")]
    assert FiscalDocument.objects.count() == 1 and finished_goods.units_in_stock(run.id, fmt.id) == 3


# --- the migration 0129 ---------------------------------------------------------------------------


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_the_wh_r_migration_goes_back_and_forward_and_refuses_with_counter_sales():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        h.reseed()
        run, _fmt, article, _item = h.counter(units=5, kg="3.44")
        h.draft([line(run, article, 1)])
        with pytest.raises(RuntimeError, match="1 vendite al banco"):
            _migrate("0126_whe_backfill_lot_cold_flags")
        RetailSale.objects.all().delete()
        apps = _migrate("0126_whe_backfill_lot_cold_flags")
        assert "oilmill_retailsale" not in set(connection.introspection.table_names())
        assert not hasattr(apps.get_model("oilmill", "FinishedGoodsMovement"), "retail_sale")
        _migrate(leaf)
        assert {"oilmill_retailsale", "oilmill_rtdailyclose", "oilmill_retailreturn"} <= set(connection.introspection.table_names())
    finally:
        _migrate(leaf)
