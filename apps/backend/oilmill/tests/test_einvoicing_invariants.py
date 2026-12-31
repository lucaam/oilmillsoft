"""WG-F fix round of wave G (the backend review #1-#11 and the domain review F-1-F-7 of the e-invoicing):
the partita invoiced again after a certified credit note, the charges of an invoiced partita, the links
of an SdI document, the lock orders of the generation and of the RT voids, the safe receipt parser,
the control characters, the upload limit, the date of the effettuazione, the series of the deferred
invoices, the DDT of a TD24 of goods, the stamp duty of N3.5, the natures from 2027, the resend
window and the signed files."""

import base64
import importlib
import threading
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.core.files.uploadedfile import InMemoryUploadedFile
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test.client import BOUNDARY, encode_multipart
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    EInvoice,
    EInvoiceLine,
    EInvoiceSeries,
    FiscalDocument,
    FiscalDocumentCredit,
    OilSettlement,
    Payment,
    PaymentAllocation,
    UserProfile,
    VatNatureCode,
)
from oilmill.services import archive, credits, pricing
from oilmill.services.einvoicing import drafts, issue, parties, receipts, rt, tables
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import collected_partita, login, patch, post
from oilmill.tests.factories import ByProductSaleFactory, ByProductSaleLineFactory, CustomerFactory, DeliveryNoteFactory

D = Decimal
R = UserProfile
URL = "/api/v1/einvoices/"
pytestmark = pytest.mark.django_db
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
VAT_SEED = importlib.import_module("oilmill.migrations.0077_fiscal_review_seed_vat_rate")
CODES = importlib.import_module("oilmill.migrations.0082_adm4_seed_operation_codes")
CODE_O0 = importlib.import_module("oilmill.migrations.0085_sian_fix_seed_code_o0")
REASON = "Storno per errore di prezzo"
# a body encoded beforehand (the client encodes only a dict sent as its own MULTIPART_CONTENT)
ENCODED = f"multipart/form-data; boundary={BOUNDARY}"


@pytest.fixture
def mill():
    return h.configure_mill()


def _now(monkeypatch, *args, client=None):
    moment = h.aware(*args)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    if client is not None:
        client.force_login(client.user)
    return moment


def _delivered(customer, **extra):
    ticket = h.closed_partita(customer, **extra)
    OilSettlement.objects.create(ticket=ticket, payment_mode="cash", amount_total=D("104.00"), amount_due_cash=D("104.00"))
    return ticket


def _credited(einvoice, sdi_id="4410999"):
    """``einvoice`` delivered, then reversed by a delivered credit note: ``(einvoice, note)``."""
    h.import_kind(einvoice, "RC")
    note, _warnings = drafts.credit_note(einvoice.id, {"reason": REASON}, actor=None)
    note = h.generated(note)
    h.import_kind(note, "RC", sdi_id=sdi_id)
    return EInvoice.objects.get(pk=einvoice.id), EInvoice.objects.get(pk=note.id)


def _reseed_everything():
    """The data of the migrations a threaded test needs after a flush."""
    THRESHOLDS.seed_thresholds(django_apps, None)
    NO_BROADBAND.seed(django_apps, None)
    VAT_SEED.seed(django_apps, None)
    CODES.seed_codes(django_apps, None)
    CODE_O0.seed(django_apps, None)
    h.reseed()


# --- #1: a partita reversed by a certified credit note is invoiced again ---------------------------


def test_a_partita_reversed_by_a_certified_credit_note_is_invoiced_again(client, mill):
    customer = h.company_customer()
    ticket = _delivered(customer)
    original = h.generated(h.partita_draft([ticket]))
    h.import_kind(original, "RC")
    note, _warnings = drafts.credit_note(original.id, {"reason": REASON}, actor=None)
    note = h.generated(note)
    with pytest.raises(EInvoiceError) as busy:  # the note is not certified yet: the invoice still bills it
        drafts.create({"source": "partita", "ticket_ids": [ticket.id]}, actor=None)
    assert (busy.value.code, busy.value.extra["einvoice_id"], busy.value.extra["status"]) == (
        "already_invoiced", original.id, "delivered")
    h.import_kind(note, "RC", sdi_id="4410999")
    assert FiscalDocument.objects.get(pk=original.fiscal_document_id).voided_at is not None
    admin = login(client, R.ROLE_ADMIN)
    detail = admin.get(f"{URL}{original.id}/").json()
    assert detail["credited"] is True and "credit_note" not in detail["actions"]
    again = post(admin, URL, {"source": "partita", "ticket_ids": [ticket.id]})
    assert again.status_code == 201, again.json()
    replacement = h.generated(EInvoice.objects.get(pk=again.json()["id"]))
    assert drafts.number_text(replacement) == "A/3"  # after the invoice A/1 and its credit note A/2
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("0.00")  # generated: not yet
    h.import_kind(replacement, "RC", sdi_id="4411000")
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("104.00")
    assert set(FiscalDocumentCredit.objects.filter(ticket=ticket).values_list("document_id", flat=True)) == {
        original.fiscal_document_id, replacement.fiscal_document_id}
    assert admin.get(f"{URL}{replacement.id}/").json()["credited"] is False


def test_the_override_of_an_administrator_is_reachable_once_the_invoice_is_reversed(mill):
    customer = h.company_customer()
    ticket = _delivered(customer)
    _credited(h.generated(h.partita_draft([ticket])))
    # meanwhile the commercialista certified the partita with an invoice of another software
    credits.create_document({"kind": "invoice", "number": "FIC-12", "issued_on": timezone.localdate().isoformat(),
                             "amount": "104.00", "customer_id": customer.id,
                             "credits": [{"ticket_id": ticket.id, "amount": "104.00"}]}, actor=None)
    with pytest.raises(EInvoiceError) as certified:
        drafts.create({"source": "partita", "ticket_ids": [ticket.id]}, actor=None)
    assert certified.value.code == "already_certified"
    einvoice, _warnings = drafts.create({"source": "partita", "ticket_ids": [ticket.id],
                                         "override_reason": "La fattura FIC sarà annullata dal commercialista"}, actor=None)
    assert einvoice.certification_override_reason and einvoice.total_amount == D("104.00")


def test_a_sale_reversed_by_a_certified_credit_note_is_invoiced_again(mill):
    customer = h.company_customer()
    sale = ByProductSaleFactory(customer=customer)
    ByProductSaleLineFactory(sale=sale)
    original, _warnings = drafts.create({"source": "byproduct_sale", "sale_id": sale.id}, actor=None)
    _credited(h.generated(original))
    again, _warnings = drafts.create({"source": "byproduct_sale", "sale_id": sale.id}, actor=None)
    again = h.generated(again)
    sale.refresh_from_db()
    assert sale.fiscal_document_id == again.fiscal_document_id


# --- #2: the charges of an invoiced partita -------------------------------------------------------


def test_the_charges_of_an_invoiced_partita_are_not_reopened(client, mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    draft = h.partita_draft([ticket])
    with pytest.raises(pricing.ChargesError) as refused:
        pricing.reopen(ticket, None)
    assert (refused.value.status, refused.value.code, refused.value.extra) == (
        409, "charges_invoiced", {"einvoice_id": draft.id, "einvoice_status": "draft"})
    url = f"/api/v1/queue-tickets/{ticket.id}/charges/reopen/"
    assert post(client, url, {}).status_code in (401, 403)
    for role in (R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER):
        login(client, role)
        assert post(client, url, {}).status_code == 403, role
    admin = login(client, R.ROLE_ADMIN)
    response = post(admin, url, {})
    assert (response.status_code, response.json()["code"], response.json()["einvoice_id"],
            response.json()["einvoice_status"]) == (409, "charges_invoiced", draft.id, "draft")
    einvoice = h.generated(draft)
    h.import_kind(einvoice, "RC")
    assert post(admin, url, {}).json()["einvoice_status"] == "delivered"
    note, _warnings = drafts.credit_note(einvoice.id, {"reason": REASON}, actor=None)
    h.import_kind(h.generated(note), "RC", sdi_id="4410999")
    reopened = post(admin, url, {})
    assert reopened.status_code == 200, reopened.json()
    ticket.refresh_from_db()
    assert ticket.charges_closed_at is None
    line = EInvoiceLine.objects.get(einvoice=einvoice)  # the reversed invoice keeps its line, without the charge
    assert (line.charge_id, line.ticket_id, line.amount_gross) == (None, ticket.id, D("104.00"))
    event = AuditEvent.objects.filter(event_type="charges.reopened").latest("id")
    assert event.payload["detached_einvoice_line_ids"] == [line.id]
    pricing.close(ticket, None)  # closed again, invoiced again
    assert h.generated(h.partita_draft([ticket])).status == "generated"


def test_a_discarded_invoice_does_not_hold_the_charges(mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    einvoice = h.generated(h.partita_draft([ticket]))
    h.import_kind(einvoice, "NS", errors=[("00305", "IdFiscaleIVA non valido")])
    with pytest.raises(pricing.ChargesError) as rejected:
        pricing.reopen(ticket, None)
    assert rejected.value.extra == {"einvoice_id": einvoice.id, "einvoice_status": "rejected"}
    issue.discard(einvoice.id, {"reason": "Scartata, sarà riemessa"}, actor=None)
    pricing.reopen(ticket, None)
    assert EInvoiceLine.objects.get(einvoice=einvoice).charge_id is None


def test_the_delivery_of_an_invoiced_partita_is_not_undone(client, mill):
    """The undo of a delivery reopens the charges: with an e-invoice it was a ProtectedError (500)."""
    from oilmill.models import CustomerCampaignProfile
    from oilmill.tests import stock_helpers
    from oilmill.tests.factories import AdminPolicyFactory, CustomerCampaignProfileFactory

    AdminPolicyFactory(molenda_tank_required=False)
    stock_helpers.price_list()
    customer = h.company_customer()
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=CustomerCampaignProfile.FASCICOLO_PRESENT)
    ticket, _batch = stock_helpers.milled(customer=customer)
    office = login(client, R.ROLE_OFFICE)
    url = f"/api/v1/queue-tickets/{ticket.id}/delivery/"
    delivered = post(office, url, {"payment_mode": "oil", "acknowledge": ["molenda_without_tank"]})
    assert delivered.status_code in (200, 201), delivered.json()
    h.generated(h.partita_draft([ticket]))
    refused = post(office, f"{url}undo/", {})
    assert (refused.status_code, refused.json()["code"]) == (409, "charges_invoiced")
    assert OilSettlement.objects.filter(ticket=ticket).exists()  # nothing undone


# --- #3: the links of an SdI document ---------------------------------------------------------------


def test_the_links_of_an_einvoice_are_not_changed_by_hand(client, mill):
    customer = h.company_customer()
    ticket = _delivered(customer)
    other = _delivered(customer)
    invoice = h.generated(h.partita_draft([ticket]))
    h.import_kind(invoice, "RC")
    link = FiscalDocumentCredit.objects.get(document_id=invoice.fiscal_document_id)
    with pytest.raises(credits.CreditError) as unlinked:
        credits.unlink_credit(invoice.fiscal_document_id, link.id, actor=None)
    assert (unlinked.value.status, unlinked.value.code) == (409, "einvoice_links_immutable")
    with pytest.raises(credits.CreditError) as linked:
        credits.link_credit(invoice.fiscal_document_id, {"ticket_id": other.id, "amount": "1.00"}, actor=None)
    assert linked.value.code == "einvoice_links_immutable"
    office = login(client, R.ROLE_OFFICE)
    url = f"/api/v1/fiscal-documents/{invoice.fiscal_document_id}/credits/"
    added = post(office, url, {"ticket_id": other.id, "amount": "1.00"})
    assert (added.status_code, added.json()["code"]) == (409, "einvoice_links_immutable")
    removed = office.delete(f"{url}{link.id}/")
    assert (removed.status_code, removed.json()["code"]) == (409, "einvoice_links_immutable")
    assert list(FiscalDocumentCredit.objects.filter(document_id=invoice.fiscal_document_id).values_list(
        "ticket_id", flat=True)) == [ticket.id]
    # a manual document keeps its links editable
    manual = credits.create_document({"kind": "invoice", "number": "M-1", "issued_on": timezone.localdate().isoformat(),
                                      "amount": "50.00", "customer_id": customer.id}, actor=None)
    assert credits.link_credit(manual.id, {"ticket_id": other.id, "amount": "50.00"}, actor=None).ticket_id == other.id


def test_a_payment_documented_by_an_einvoice_adds_no_link_to_it(client, mill):
    customer = h.company_customer()
    invoiced, _credit = collected_partita(customer)
    pricing.close(invoiced, None)
    other, other_credit = collected_partita(customer)
    pricing.close(other, None)
    other_credit.refresh_from_db()
    einvoice = h.generated(h.partita_draft([invoiced]))
    before = list(FiscalDocumentCredit.objects.filter(document_id=einvoice.fiscal_document_id).values_list("id", flat=True))
    payment, _warnings = credits.record_payment({
        "customer_id": customer.id, "amount": "10.00", "method": "pos", "auto_allocate": False,
        "allocations": [{"credit_id": other_credit.id, "amount": "10.00"}],
        "document_pending_reason": "Documento da emettere"}, actor=None)
    credits.link_payment_document(payment.id, {"fiscal_document_id": einvoice.fiscal_document_id}, actor=None)
    after = list(FiscalDocumentCredit.objects.filter(document_id=einvoice.fiscal_document_id).values_list("id", flat=True))
    assert after == before and Payment.objects.get(pk=payment.id).fiscal_document_id == einvoice.fiscal_document_id


# --- #4: the lock order of the generation ---------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_a_generation_and_the_void_of_its_payment_never_deadlock(monkeypatch):
    """The generation holds the credits (and, after review #4, the payment before them) while a
    void of the payment starts: before the fix the generation then waited for the payment the void
    held, the void for the credits (Postgres: deadlock detected)."""
    _reseed_everything()
    h.configure_mill()
    customer = h.company_customer()
    ticket, credit = collected_partita(customer)
    pricing.close(ticket, None)
    credit.refresh_from_db()
    payment, _warnings = credits.record_payment({
        "customer_id": customer.id, "amount": str(credit.amount_due), "method": "pos", "auto_allocate": False,
        "allocations": [{"credit_id": credit.id, "amount": str(credit.amount_due)}],
        "document_pending_reason": "Fattura elettronica da emettere"}, actor=None)
    draft = h.partita_draft([ticket])
    held = threading.Event()
    locked_credits = credits._locked_credits

    def slow(credit_ids, **kwargs):
        result = locked_credits(credit_ids, **kwargs)
        if threading.current_thread().name == "generate" and not held.is_set():
            held.set()
            threading.Event().wait(1.0)  # holds what it locked while the void starts
        return result

    monkeypatch.setattr(credits, "_locked_credits", slow)
    errors = []

    def run(name):
        try:
            if name == "generate":
                issue.generate(draft.id, actor=None)
            else:
                held.wait(timeout=10)
                credits.void_payment(payment.id, {"void_kind": "entry_error", "reason": "Inserito per errore"}, actor=None)
        except Exception as exc:  # noqa: BLE001 (reported below)
            errors.append((name, exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(name,), name=name) for name in ("generate", "void")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    einvoice = EInvoice.objects.get(pk=draft.id)
    payment.refresh_from_db()
    assert einvoice.status == "generated" and payment.fiscal_document_id == einvoice.fiscal_document_id
    assert payment.voided_at is not None


# --- #8: the receipt parser ------------------------------------------------------------------------------

NS = "http://www.fatturapa.gov.it/sdi/messaggi/v1.0"


def test_a_doctype_is_refused_wherever_it_stands_and_any_encoding_but_utf8():
    after_a_long_comment = ("<?xml version='1.0' encoding='UTF-8'?><!--" + "x" * 5000 + "-->"
                            "<!DOCTYPE r [<!ENTITY f 'IT01234567897_00001.xml'>]>"
                            f"<types:RicevutaConsegna xmlns:types='{NS}'><IdentificativoSdI>1</IdentificativoSdI>"
                            "<NomeFile>&f;</NomeFile></types:RicevutaConsegna>")
    internal = ('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY b "IT01234567897_00001.xml">]>'
                f'<types:RicevutaConsegna xmlns:types="{NS}"><NomeFile>&b;</NomeFile></types:RicevutaConsegna>')
    laughs = ('<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;">]>'
              f'<types:RicevutaConsegna xmlns:types="{NS}"><NomeFile>&b;</NomeFile></types:RicevutaConsegna>')
    external = ('<?xml version="1.0"?><!DOCTYPE r SYSTEM "file:///etc/passwd">'
                f'<types:RicevutaConsegna xmlns:types="{NS}"><NomeFile>a.xml</NomeFile></types:RicevutaConsegna>')
    plain = h.receipt_xml("RC", "IT01234567897_00001.xml", hash_value="ab" * 32).decode()
    utf16 = plain.replace('encoding="UTF-8"', 'encoding="UTF-16"')
    cases = [
        (after_a_long_comment.encode(), "doctype"),
        (internal.encode(), "doctype"),
        (laughs.encode(), "doctype"),
        (external.encode(), "doctype"),
        (utf16.encode("utf-16"), "encoding"),  # with its byte order mark
        (utf16.encode("utf-16-le"), "encoding"),  # without
        (plain.replace("UTF-8", "ISO-8859-1").encode("latin-1"), "encoding"),
        (b"<x>", "syntax"),
    ]
    for content, reason in cases:
        with pytest.raises(EInvoiceError) as refused:
            receipts.parse(content)
        assert (refused.value.status, refused.value.code, refused.value.extra["reason"]) == (400, "receipt_invalid", reason)
    # UTF-8 with or without its byte order mark is read; the predefined entities stay
    assert receipts.parse(b"\xef\xbb\xbf" + plain.encode())["file_name"] == "IT01234567897_00001.xml"
    assert receipts.parse(b'<?xml version="1.0"?>' + f'<t:NotificaScarto xmlns:t="{NS}"><NomeFile>a&amp;b.xml</NomeFile>'
                          '</t:NotificaScarto>'.encode())["file_name"] == "a&b.xml"
    # the check of the generated file reads it the same way
    from oilmill.services.einvoicing import schema

    for content, reason in ((after_a_long_comment.encode(), "doctype"), (utf16.encode("utf-16"), "encoding")):
        assert schema.validate(content, "1.2.3") == [
            {"code": "xml", "path": "", "message": "XML non leggibile.", "reason": reason}]


def test_a_receipt_without_its_hash_is_refused(client, mill):
    office = login(client, R.ROLE_OFFICE)
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    issue.mark_sent(einvoice.id, {}, actor=None)
    for kind in ("RC", "MC", "NS"):
        content = h.receipt_xml(kind, einvoice.file_name, hash_value=False, errors=[("00305", "x")])
        response = office.post(f"{URL}receipts/", {"file": h.upload(content, f"{kind}.xml")})
        assert (response.status_code, response.json()["code"], response.json()["kind"]) == (
            400, "receipt_hash_missing", kind)
    einvoice.refresh_from_db()
    assert einvoice.status == "sent" and not einvoice.receipts.exists()


# --- #9: the voids and returns of the cash register -----------------------------------------------------

RT_URL = "/api/v1/rt-documents/"


def _sale(**extra):
    return {"rt_serial": "99MEY123456", "number": "0042-0007", "amount_cash": "30.00", "amount_electronic": "20.00", **extra}


def test_a_void_or_return_is_never_before_its_original_nor_of_another_customer(client):
    admin = login(client, R.ROLE_ADMIN)
    customer, stranger = CustomerFactory(), CustomerFactory()
    two_days_ago = (timezone.localdate() - timedelta(days=2)).isoformat()
    original = post(admin, RT_URL, _sale(customer_id=customer.id, issued_on=two_days_ago)).json()
    earlier = (timezone.localdate() - timedelta(days=3)).isoformat()
    for kind, amounts in (("return", {"amount_cash": "10.00", "amount_electronic": None}), ("void", {})):
        refused = post(admin, RT_URL, _sale(number="0042-0008", rt_document_kind=kind, rt_original_id=original["id"],
                                            issued_on=earlier, **amounts))
        assert (refused.status_code, refused.json()["code"], refused.json()["original_date"]) == (
            400, "date_before_original", two_days_ago), kind
        mismatch = post(admin, RT_URL, _sale(number="0042-0008", rt_document_kind=kind, rt_original_id=original["id"],
                                             customer_id=stranger.id, **amounts))
        assert (mismatch.status_code, mismatch.json()["code"]) == (400, "rt_customer_mismatch"), kind
    same = post(admin, RT_URL, _sale(number="0042-0009", rt_document_kind="return", rt_original_id=original["id"],
                                     customer_id=customer.id, issued_on=two_days_ago, amount_cash="10.00",
                                     amount_electronic=None))
    assert same.status_code == 201 and same.json()["customer_id"] == customer.id
    assert FiscalDocument.objects.filter(rt_original_id=original["id"]).count() == 1  # the refused ones left nothing


@pytest.mark.django_db(transaction=True)
def test_a_void_and_the_allocation_of_its_payment_never_deadlock(monkeypatch):
    """The allocation of the original's payment holds the payment and the credit, then locks the
    document: before review #9 the void held the document and waited for the payment."""
    _reseed_everything()
    customer = h.company_customer()
    _ticket, credit = collected_partita(customer)
    payment, _warnings = credits.record_payment({
        "customer_id": customer.id, "amount": "50.00", "method": "pos", "auto_allocate": False,
        "fiscal_document": {"kind": "commercial", "rt_serial": "99MEY123456", "number": "0042-0007",
                            "issued_on": timezone.localdate().isoformat(), "amount": "50.00"}}, actor=None)
    original_id = payment.fiscal_document_id
    held = threading.Event()
    locked_credits = credits._locked_credits

    def slow(credit_ids, **kwargs):
        result = locked_credits(credit_ids, **kwargs)
        if threading.current_thread().name == "allocate" and not held.is_set():
            held.set()
            threading.Event().wait(1.0)
        return result

    monkeypatch.setattr(credits, "_locked_credits", slow)
    errors = []

    def run(name):
        try:
            if name == "allocate":
                credits.allocate(payment.id, {"credit_id": credit.id, "amount": "50.00"}, actor=None)
            else:
                held.wait(timeout=10)
                rt.record({"rt_serial": "99MEY123456", "number": "0042-0008", "amount_electronic": "50.00",
                           "rt_document_kind": "void", "rt_original_id": original_id}, actor=None)
        except Exception as exc:  # noqa: BLE001 (reported below)
            errors.append((name, exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(name,), name=name) for name in ("allocate", "void")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert FiscalDocument.objects.get(pk=original_id).voided_at is not None
    assert PaymentAllocation.objects.filter(payment=payment, credit=credit).exists()


# --- #10: the control characters ------------------------------------------------------------------------


def test_the_control_characters_never_reach_the_file(mill):
    assert parties.latin("Ma\x00ri\x01o\x7f\x85Rossi\x9f\tS.r.l.\x08", 60) == "Ma ri o Rossi S.r.l."  # spaces
    assert parties.basic_latin("Via\x02Roma\x1b", 20) == "Via Roma"
    assert all(parties.latin(f"a{chr(code)}b", 10) == "a b" for code in (*range(0x01, 0x20), *range(0x7F, 0xA0)))
    customer = h.company_customer(full_name="Oleificio\x07 Cliente\x1b S.r.l.")  # Postgres refuses NUL itself
    einvoice = h.generated(h.free_draft(customer, [{"description": "Molitura\x0b\x01 olive\x1f", "unit_price": "10.40",
                                                    "vat_rate": "4.00"}]))
    root = h.xml_of(einvoice)
    assert h.find(root, "FatturaElettronicaBody/DatiBeniServizi/DettaglioLinee/Descrizione") == "Molitura olive"
    assert h.find(root, "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici/Anagrafica/Denominazione") == (
        "Oleificio Cliente S.r.l.")


# --- #11: the upload reads at most the limit ---------------------------------------------------------------


def test_the_receipts_upload_reads_at_most_the_limit(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    content = h.receipt_xml("RC", einvoice.file_name)
    # the bodies encoded before the reads are recorded (the test client reads its files too)
    small, large = (encode_multipart(BOUNDARY, {"file": h.upload(content, name)}) for name in ("a.xml", "b.xml"))
    reads = []
    proxied = InMemoryUploadedFile.read  # FileProxyMixin: a property giving the file's read

    def recording(upload):
        read = proxied.fget(upload)

        def call(*args):
            reads.append(args)
            return read(*args)
        return call

    monkeypatch.setattr(InMemoryUploadedFile, "read", property(recording))
    monkeypatch.setattr(archive, "max_bytes", lambda: len(content) + 10)
    response = office.post(f"{URL}receipts/", small, content_type=ENCODED)
    assert response.status_code == 201, response.json()
    assert reads == [(len(content) + 11,)]  # never the whole file
    reads.clear()
    monkeypatch.setattr(archive, "max_bytes", lambda: 100)
    too_large = office.post(f"{URL}receipts/", large, content_type=ENCODED)
    assert (too_large.status_code, too_large.json()["code"], too_large.json()["max_bytes"]) == (400, "file_too_large", 100)
    assert reads == []  # refused from its size, not read


# --- F-1: the date of the effettuazione -----------------------------------------------------------------------


def _paid(office, customer, ticket, credit, received_on):
    pricing.close(ticket, None)
    credit.refresh_from_db()
    paid, _warnings = credits.record_payment({
        "customer_id": customer.id, "amount": str(credit.amount_due), "method": "pos", "auto_allocate": False,
        "received_on": received_on, "allocations": [{"credit_id": credit.id, "amount": str(credit.amount_due)}],
        "document_pending_reason": "Fattura elettronica da emettere"}, actor=None)
    return paid


def test_f1_an_immediate_invoice_is_dated_and_late_on_its_effettuazione(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 11, 20, 10, 0, client=office)
    customer = h.company_customer()
    ticket, credit = collected_partita(customer, completed_at=h.aware(2026, 11, 3, 10, 0))
    _paid(office, customer, ticket, credit, "2026-11-05")
    assert drafts.effettuazione(ticket) == (date(2026, 11, 5), date(2026, 11, 5))
    response = post(office, URL, {"source": "partita", "ticket_ids": [ticket.id]})
    assert response.status_code == 201 and response.json()["issued_on"] == "2026-11-05"  # the payment, not today
    generated = post(office, f"{URL}{response.json()['id']}/generate/", {})
    assert generated.status_code == 200, generated.json()
    late = [warning for warning in generated.json()["warnings"] if warning["code"] == "invoice_late"]
    assert late == [{"code": "invoice_late", "severity": "warning", "days": 15, "term_days": 12,
                     "effettuazione": "2026-11-05", "ticket_id": ticket.id}]


def test_f1_without_a_payment_the_operation_and_the_molenda_count(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 11, 20, 10, 0, client=office)
    customer = h.company_customer()
    unpaid = h.closed_partita(customer, completed_at=h.aware(2026, 11, 3, 10, 0))
    assert drafts.effettuazione(unpaid) == (date(2026, 11, 3), date(2026, 11, 3))
    draft = h.partita_draft([unpaid])
    assert draft.issued_on == date(2026, 11, 3)
    # the office dates it today: the term runs from the operation anyway
    drafts.update(draft.id, {"issued_on": "2026-11-20"}, actor=None)
    warnings = issue.checks(EInvoice.objects.get(pk=draft.id))["warnings"]
    assert {warning["code"]: warning for warning in warnings}["invoice_late"]["effettuazione"] == "2026-11-03"
    # the oil of the molenda given at the delivery is a payment in kind; the cash comes later
    ticket, credit = collected_partita(customer, completed_at=h.aware(2026, 11, 2, 10, 0))
    OilSettlement.objects.create(ticket=ticket, payment_mode="oil", molenda_kg=D("4.80"), amount_total=D("104.00"),
                                 amount_settled_in_oil=D("47.04"), amount_due_cash=D("56.96"),
                                 delivered_at=h.aware(2026, 11, 4, 9, 0))
    _paid(office, customer, ticket, credit, "2026-11-10")
    assert drafts.effettuazione(ticket) == (date(2026, 11, 4), date(2026, 11, 10))


def test_f1_an_invoice_dated_before_the_payment_runs_from_its_date(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 11, 20, 10, 0, client=office)
    customer = h.company_customer()
    ticket, credit = collected_partita(customer, completed_at=h.aware(2026, 11, 3, 10, 0))
    _paid(office, customer, ticket, credit, "2026-11-18")
    draft = h.partita_draft([ticket], issued_on="2026-11-04")
    late = {warning["code"]: warning for warning in issue.checks(draft)["warnings"]}["invoice_late"]
    assert (late["days"], late["effettuazione"], "ticket_id" in late) == (16, "2026-11-04", False)


# --- F-2: the series of the deferred invoices ------------------------------------------------------------


def test_f2_a_deferred_invoice_of_last_month_is_numbered_in_its_own_series(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    customer = h.company_customer()
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    h.generated(h.free_draft(customer, lines, issued_on="2026-12-02"))  # A/1 of December
    november = h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))
    draft = h.partita_draft([november], document_type="TD24")
    assert (draft.series.code, draft.issued_on) == ("D", date(2026, 11, 25))
    generated = post(office, f"{URL}{draft.id}/generate/", {})
    assert generated.status_code == 200, generated.json()
    assert (generated.json()["series"], generated.json()["number_text"]) == ("D", "D/1")
    # in the series A the same TD24 would follow the TD01 of December with an earlier date
    other = h.closed_partita(customer, completed_at=h.aware(2026, 11, 26, 10, 0))
    in_a = h.partita_draft([other], document_type="TD24", series="A")
    refused = post(office, f"{URL}{in_a.id}/generate/", {})
    assert (refused.status_code, refused.json()["code"]) == (409, "date_before_previous")
    assert EInvoiceSeries.objects.get(code="D").document_types == ["TD24"]


def test_f2_a_change_of_type_takes_the_series_and_date_of_the_new_type(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    customer = h.company_customer()
    november = h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))
    draft = h.partita_draft([november])
    assert (draft.series.code, draft.issued_on) == ("A", date(2026, 11, 25))
    deferred = patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"})
    assert (deferred.json()["series"], deferred.json()["issued_on"]) == ("D", "2026-11-25")
    back = patch(office, f"{URL}{draft.id}/", {"document_type": "TD01", "issued_on": "2026-12-03"})
    assert (back.json()["series"], back.json()["issued_on"]) == ("A", "2026-12-03")
    chosen = patch(office, f"{URL}{draft.id}/", {"document_type": "TD24", "series": "A"})
    assert chosen.json()["series"] == "A"


# --- F-3: a TD24 of goods names its DDT ----------------------------------------------------------------------


def test_f3_a_deferred_invoice_of_goods_without_a_ddt_is_refused(client, mill):
    office = login(client, R.ROLE_OFFICE)
    customer = h.company_customer()
    note = DeliveryNoteFactory(customer=customer)
    lines = [{"description": "Sansa vergine", "quantity": "1000", "unit_price": "0.0500", "vat_rate": "10.00",
              "delivery_note_id": note.id},
             {"description": "Nocciolino", "quantity": "10", "unit_price": "5.00", "vat_rate": "10.00"}]
    draft = h.free_draft(customer, lines, document_type="TD24")
    checks = office.get(f"{URL}{draft.id}/checks/").json()
    assert [(error["code"], error["line_number"]) for error in checks["errors"]] == [("deferred_requires_ddt", 2)]
    refused = post(office, f"{URL}{draft.id}/generate/", {})
    assert (refused.status_code, refused.json()["code"], refused.json()["line_number"]) == (400, "deferred_requires_ddt", 2)
    sale = ByProductSaleFactory(customer=customer)
    ByProductSaleLineFactory(sale=sale)
    sold, _warnings = drafts.create({"source": "byproduct_sale", "sale_id": sale.id, "document_type": "TD24"}, actor=None)
    assert [error["code"] for error in issue.checks(sold)["errors"]] == ["deferred_requires_ddt"]
    assert h.generated(h.free_draft(customer, lines[:1], document_type="TD24")).status == "generated"


# --- F-4, F-6: the natures -------------------------------------------------------------------------------------


def test_f4_a_sale_to_a_habitual_exporter_pays_the_stamp_duty(mill):
    row = VatNatureCode.objects.get(code="N3.5", valid_from=date(2021, 1, 1))
    assert (row.stamp_duty, row.verified, "da riscontrare" in row.source) == (True, False, True)
    einvoice = h.free_draft(h.company_customer(), [{"description": "Olio a esportatore abituale", "unit_price": "100.00",
                                                    "vat_rate": "0", "vat_nature": "N3.5"}])
    assert (einvoice.stamp_duty_virtual, einvoice.stamp_duty_amount) == (True, D("2.00"))


def test_f6_the_natures_from_2027_cite_the_consolidated_text(monkeypatch, client, mill):
    old = {row.code for row in VatNatureCode.objects.filter(valid_from=date(2021, 1, 1))}
    new = VatNatureCode.objects.filter(valid_from=date(2027, 1, 1))
    assert {row.code for row in new} == old and all(len(row.description) <= 100 for row in new)
    assert {row.code for row in new if row.stamp_duty} == {"N1", "N2.1", "N2.2", "N3.5", "N4"}
    assert "D.Lgs. 10/2026" in tables.nature("N3.5", date(2027, 1, 1), "1.2.3").description
    assert "D.Lgs. 10/2026" not in tables.nature("N3.5", date(2026, 12, 31), "1.2.3").description
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2027, 1, 12, 10, 0, client=office)
    einvoice = h.generated(h.free_draft(h.company_customer(), [
        {"description": "Olio a esportatore abituale", "unit_price": "100.00", "vat_rate": "0", "vat_nature": "N3.5"}]))
    root = h.xml_of(einvoice)
    assert einvoice.schema_version == "1.2.4"
    assert h.find(root, "FatturaElettronicaBody/DatiBeniServizi/DatiRiepilogo/RiferimentoNormativo") == (
        "Non imponibili: dichiarazioni d'intento (artt. 45 c. 1 lett. d), 46 e 47 D.Lgs. 10/2026)")
    tables_view = office.get(f"{URL}code-tables/", {"date": "2027-01-12"}).json()
    assert {row["code"]: row for row in tables_view["vat_natures"]}["N1"]["description"] == "Escluse ex art. 29 D.Lgs. 10/2026"


# --- F-7: the resend window, the signed files ----------------------------------------------------------------


def test_f7_the_five_days_run_from_the_rejection_not_from_its_import(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    notified = timezone.now() - timedelta(days=4)
    _receipt, rejected, _warnings = h.import_kind(einvoice, "NS", errors=[("00311", "Codice destinatario")],
                                                  received=notified)
    assert timezone.localtime(rejected.rejected_at).date() == timezone.localtime(notified).date()
    later = timezone.now() + timedelta(days=2)
    monkeypatch.setattr(timezone, "now", lambda: later)
    office.force_login(office.user)
    response = post(office, f"{URL}{einvoice.id}/regenerate/", {})
    assert response.status_code == 200, response.json()
    warning = {warning["code"]: warning for warning in response.json()["warnings"]}["resend_after_5_days"]
    assert (warning["days"], warning["notified_on"]) == (6, timezone.localtime(notified).date().isoformat())


def test_f7_a_receipt_of_a_signed_file_is_accepted(client, mill):
    office = login(client, R.ROLE_OFFICE)
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    content = h.receipt_xml("RC", f"{einvoice.file_name}.p7m", hash_value="ab" * 32)
    response = office.post(f"{URL}receipts/", {"file": h.upload(content)})
    assert response.status_code == 201, response.json()
    (result,) = response.json()["results"]
    assert result["einvoice"]["status"] == "delivered"
    assert [warning["code"] for warning in result["warnings"]] == ["receipt_hash_signed_file"]
    # an unsigned file keeps the check
    other = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                               "vat_rate": "4.00"}]))
    mismatch = office.post(f"{URL}receipts/", {"file": h.upload(h.receipt_xml("RC", other.file_name, hash_value="ab" * 32))})
    assert mismatch.json()["code"] == "receipt_hash_mismatch"


def _der(tag, content):
    size = len(content)
    if size < 0x80:
        return bytes([tag, size]) + content
    octets = size.to_bytes((size.bit_length() + 7) // 8, "big")
    return bytes([tag, 0x80 | len(octets)]) + octets + content


def _p7m(content, *, indefinite=False):
    """A CMS SignedData around ``content`` (no signer: the parser reads the content only)."""
    data_type = _der(0x06, bytes.fromhex("2a864886f70d010701"))
    if indefinite:  # BER: [0] and a constructed OCTET STRING of chunks, indefinite lengths
        chunks = b"".join(_der(0x04, content[start:start + 100]) for start in range(0, len(content), 100))
        econtent = b"\xa0\x80\x24\x80" + chunks + b"\x00\x00\x00\x00"
    else:
        econtent = _der(0xA0, _der(0x04, content))
    signed = _der(0x30, _der(0x02, b"\x01") + _der(0x31, b"") + _der(0x30, data_type + econtent) + _der(0x31, b""))
    return _der(0x30, _der(0x06, receipts.SIGNED_DATA_OID) + _der(0xA0, signed))


def test_f7_a_receipt_in_a_signed_envelope_is_read_from_its_content(client, mill):
    office = login(client, R.ROLE_OFFICE)
    customer = h.company_customer()
    invoices = [h.generated(h.free_draft(customer, [{"description": f"Riga {n}", "unit_price": "10.40",
                                                     "vat_rate": "4.00"}])) for n in range(3)]
    envelopes = [_p7m(h.receipt_xml("RC", invoices[0].file_name, sdi_id="1")),
                 _p7m(h.receipt_xml("MC", invoices[1].file_name, sdi_id="2"), indefinite=True),
                 base64.encodebytes(_p7m(h.receipt_xml("RC", invoices[2].file_name, sdi_id="3")))]
    statuses = []
    # the name uploaded may not say it is signed: the archive keeps it with the extension of its bytes
    for envelope, name in zip(envelopes, ("ricevuta.xml.p7m", "ricevuta.xml", "ricevuta"), strict=True):
        response = office.post(f"{URL}receipts/", {"file": h.upload(envelope, name)})
        assert response.status_code == 201, response.json()
        statuses.append(response.json()["results"][0]["einvoice"]["status"])
    assert statuses == ["delivered", "issued_not_delivered", "delivered"]
    stored = EInvoice.objects.get(pk=invoices[0].id).receipts.get()
    assert bytes(stored.file.content) == envelopes[0] and stored.file.content_type == "application/pkcs7-mime"
    assert [EInvoice.objects.get(pk=invoice.id).receipts.get().file.filename for invoice in invoices] == [
        "ricevuta.xml.p7m", "ricevuta.xml.p7m", "ricevuta.xml.p7m"]
    for broken in (b"\x30\x03\x02\x01", _der(0x30, _der(0x06, bytes.fromhex("2a864886f70d010701")))):
        assert office.post(f"{URL}receipts/", {"file": h.upload(broken, "x.p7m")}).json()["code"] == "receipt_invalid"
    with pytest.raises(EInvoiceError):
        receipts.parse(_p7m(b'<!DOCTYPE r [<!ENTITY a "b">]><r>&a;</r>'))  # the content is read as safely


def test_a_receipt_is_archived_with_the_extension_of_its_content():
    name = issue.receipt_file_name
    assert name("IT01_RC_001.xml", "IT01_00001.xml", "RC", signed=False) == "IT01_RC_001.xml"
    assert name("IT01_RC_001.xml.p7m", "IT01_00001.xml", "RC", signed=False) == "IT01_RC_001.xml"
    assert name("IT01_RC_001.xml", "IT01_00001.xml", "RC", signed=True) == "IT01_RC_001.xml.p7m"
    assert name("ricevuta", "IT01_00001.xml", "NS", signed=False) == "ricevuta.xml"
    assert name("", "IT01_00001.xml", "NS", signed=False) == "IT01_00001_NS.xml"
    assert name(None, "IT01_00001.xml", "MC", signed=True) == "IT01_00001_MC.xml.p7m"


# --- migrations 0108 and 0109 ------------------------------------------------------------------------------------


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_the_fix_round_migrations_go_back_and_forward():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    seed_0108, seed_0109 = h.SEED_0108, h.SEED_0109
    try:
        apps = _migrate("0107_wgs_fix_national_wet_pomace_note")
        h.SEED_0093.seed(apps, None)
        h.SEED_0101.seed(apps, None)
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
        apps = _migrate("0109_wgf_fix_nature_references")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        series = apps.get_model("oilmill", "EInvoiceSeries").objects
        assert series.get(code="D").document_types == ["TD24"]
        assert natures.get(code="N3.5", valid_from__year=2021).stamp_duty is True
        assert natures.filter(valid_from__year=2027).count() == len(seed_0109.NATURES_2027) == 21
        seed_0108.seed(apps, None)  # idempotent
        seed_0109.seed(apps, None)
        assert series.filter(code="D").count() == 1 and natures.filter(valid_from__year=2027).count() == 21
        apps = _migrate("0107_wgs_fix_national_wet_pomace_note")
        natures = apps.get_model("oilmill", "VatNatureCode").objects
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="D").exists()
        assert natures.get(code="N3.5").stamp_duty is False and not natures.filter(valid_from__year=2027).exists()
    finally:
        _migrate(leaf)


# --- the API asked by the e-invoicing UI ----------------------------------------------------------------------


def _molenda_partita(customer):
    ticket = h.closed_partita(customer)
    OilSettlement.objects.create(ticket=ticket, payment_mode="oil", oil_produced_kg=D("80.00"), molenda_mode="value",
                                 molenda_rate=D("9.80"), molenda_kg_computed=D("4.80"), molenda_kg=D("4.80"),
                                 oil_returned_kg=D("75.20"), amount_total=D("104.00"), amount_settled_in_oil=D("47.04"),
                                 amount_due_cash=D("56.96"))
    return ticket


def test_the_fiscal_documents_say_what_they_are(client, mill):
    customer = h.company_customer()
    invoice, note = _credited(h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40",
                                                                   "vat_rate": "4.00"}])))
    sale, _warnings = rt.record(_sale(customer_id=customer.id), actor=None)
    returned, _warnings = rt.record(_sale(number="0042-0008", rt_document_kind="return", rt_original_id=sale.id,
                                          amount_cash="10.00", amount_electronic=None), actor=None)
    office = login(client, R.ROLE_OFFICE)
    listing = office.get("/api/v1/fiscal-documents/", {"page_size": 50})
    assert listing.status_code == 200
    rows = {row["id"]: row for row in listing.json()["results"]}
    fields = ("rt_document_kind", "rt_original_id", "amount_cash", "amount_electronic", "amount_not_collected", "linkable",
              "einvoice_id")
    assert {key: rows[invoice.fiscal_document_id][key] for key in fields} == {
        "rt_document_kind": "", "rt_original_id": None, "amount_cash": None, "amount_electronic": None,
        "amount_not_collected": None, "linkable": True, "einvoice_id": invoice.id}
    assert (rows[note.fiscal_document_id]["linkable"], rows[note.fiscal_document_id]["einvoice_id"]) == (False, note.id)
    assert {key: rows[sale.id][key] for key in fields} == {
        "rt_document_kind": "sale", "rt_original_id": None, "amount_cash": "30.00", "amount_electronic": "20.00",
        "amount_not_collected": "0.00", "linkable": True, "einvoice_id": None}
    assert (rows[returned.id]["rt_document_kind"], rows[returned.id]["rt_original_id"], rows[returned.id]["linkable"]) == (
        "return", sale.id, False)
    detail = office.get(f"/api/v1/fiscal-documents/{note.fiscal_document_id}/").json()
    assert (detail["einvoice_id"], detail["linkable"]) == (note.id, False)
    # the list has no query per document
    with CaptureQueriesContext(connection) as few:
        office.get("/api/v1/fiscal-documents/", {"page_size": 50})
    for _n in range(3):
        h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]))
    with CaptureQueriesContext(connection) as more:
        office.get("/api/v1/fiscal-documents/", {"page_size": 50})
    assert len(more.captured_queries) == len(few.captured_queries)


def test_the_einvoices_are_searched_and_filtered_by_document(client, mill):
    office = login(client, R.ROLE_OFFICE)
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    first = h.company_customer(full_name="Oleificio Primo S.r.l.")
    second = h.company_customer(full_name="Frantoio Secondo S.r.l.", vat_number="02468135799")
    one = h.generated(h.free_draft(first, lines))
    two = h.generated(h.free_draft(second, lines))
    draft = h.free_draft(second, lines)

    def ids(**params):
        response = office.get(URL, params)
        assert response.status_code == 200, response.json()
        return sorted(row["id"] for row in response.json()["results"])

    assert ids(q="A/2") == [two.id]
    assert ids(q="primo") == [one.id]
    assert ids(q=str(second.customer_number)) == sorted([two.id, draft.id])
    assert ids(q="nessuno") == []
    assert ids(fiscal_document_id=one.fiscal_document_id) == [one.id]
    assert office.get(URL, {"fiscal_document_id": "x"}).json()["code"] == "invalid_parameter"
    login(client, R.ROLE_VIEWER)
    assert client.get(URL, {"q": "primo"}).status_code == 403


def test_the_einvoicing_policy_names_its_adapters(client):
    office = login(client, R.ROLE_OFFICE)
    body = office.get("/api/v1/admin-policy/einvoicing/").json()
    assert (body["adapters"], body["rt_adapters"], body["einvoice_adapter"]) == (["manual_xml_v1"], ["manual"],
                                                                               "manual_xml_v1")
    assert patch(office, "/api/v1/admin-policy/einvoicing/", {"bollo_charged_to_customer": True}).status_code == 403
    admin = login(client, R.ROLE_ADMIN)
    changed = patch(admin, "/api/v1/admin-policy/einvoicing/", {"bollo_charged_to_customer": True})
    assert changed.status_code == 200 and changed.json()["adapters"] == ["manual_xml_v1"]
    refused = patch(admin, "/api/v1/admin-policy/einvoicing/", {"adapters": ["x"]})
    assert refused.status_code == 400  # read-only
    login(client, R.ROLE_VIEWER)
    assert client.get("/api/v1/admin-policy/einvoicing/").status_code == 403


def test_the_candidates_of_a_customer(client, mill):
    from oilmill.tests.credit_helpers import completed_partita
    from oilmill.tests.factories import QueueTicketFactory

    office = login(client, R.ROLE_OFFICE)
    customer = h.company_customer()
    free = h.closed_partita(customer)
    drafted = h.closed_partita(customer)
    draft = h.partita_draft([drafted])
    open_charges = completed_partita(customer)
    QueueTicketFactory(customer=customer)  # in the queue: nothing to bill yet
    h.closed_partita(h.company_customer(vat_number="02468135799"))  # another customer's
    url = f"{URL}candidates/"
    response = office.get(url, {"customer_id": customer.id, "source": "partita"})
    assert response.status_code == 200, response.json()
    rows = {row["ticket_id"]: row for row in response.json()["results"]}
    assert set(rows) == {free.id, drafted.id, open_charges.id}
    assert (rows[free.id]["charges_closed"], rows[free.id]["einvoice_id"], rows[free.id]["certified"]) == (True, None, None)
    assert (rows[drafted.id]["einvoice_id"], rows[drafted.id]["einvoice_status"], rows[drafted.id]["einvoice_number_text"]) == (
        draft.id, "draft", None)
    assert rows[open_charges.id]["charges_closed"] is False
    assert rows[free.id]["queue_number"] == free.queue_number and rows[free.id]["ticket_status"] == "completed"
    generated = h.generated(EInvoice.objects.get(pk=draft.id))
    again = {row["ticket_id"]: row for row in office.get(url, {"customer_id": customer.id}).json()["results"]}
    assert (again[drafted.id]["einvoice_status"], again[drafted.id]["einvoice_number_text"]) == (
        "generated", drafts.number_text(generated))
    # constant queries
    with CaptureQueriesContext(connection) as few:
        office.get(url, {"customer_id": customer.id})
    for _n in range(3):
        h.partita_draft([h.closed_partita(customer)])
    with CaptureQueriesContext(connection) as more:
        office.get(url, {"customer_id": customer.id})
    assert len(more.captured_queries) == len(few.captured_queries)
    # the molenda of an exempt producer
    producer = h.producer()
    molenda = _molenda_partita(producer)
    h.closed_partita(producer)  # no molenda: no self-invoice
    oil = office.get(url, {"customer_id": producer.id, "source": "self_invoice"}).json()["results"]
    assert [(row["ticket_id"], row["molenda_kg"], row["einvoice_id"]) for row in oil] == [(molenda.id, "4.800", None)]
    # refusals and permissions
    assert office.get(url).json()["code"] == "invalid_parameter"
    assert office.get(url, {"customer_id": customer.id, "source": "free"}).json()["code"] == "invalid_source"
    assert office.get(url, {"customer_id": 999999}).status_code == 404
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER):
        login(client, role)
        assert client.get(url, {"customer_id": customer.id}).status_code == 403, role
