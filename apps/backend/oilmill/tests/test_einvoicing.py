"""WG-F, the issue of the FatturaPA (docs/specs/parere-ondata-g.md §3.10, F-01…F-16): drafts, amounts,
stamp duty, numbering and dates, the file and its validation, the FiscalDocument that certifies,
permissions and refusals."""

import threading
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Counter,
    EInvoice,
    EInvoiceSeries,
    FiscalDocument,
    FiscalDocumentCredit,
    OilSettlement,
    PartitaCredit,
    ProtectedFile,
    UserProfile,
)
from oilmill.services import credits, numbering, pricing
from oilmill.services.einvoicing import drafts, issue, parties, schema, starts, tables
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import collected_partita, login, patch, post
from oilmill.tests.factories import (
    AdminPolicyFactory,
    ByProductSaleFactory,
    ByProductSaleLineFactory,
    CustomerFactory,
    DeliveryNoteFactory,
    EInvoiceSeriesFactory,
    FiscalDocumentFactory,
    UserFactory,
)

D = Decimal
R = UserProfile
URL = "/api/v1/einvoices/"
pytestmark = pytest.mark.django_db


@pytest.fixture
def mill():
    return h.configure_mill()


def _now(monkeypatch, *args, client=None):
    """Freeze the clock (Europe/Rome); ``client``: log its user in again (a session of the real
    day would have expired on a day much later)."""
    moment = h.aware(*args)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    if client is not None:
        client.force_login(client.user)
    return moment


def _draft_api(client, body):
    return post(client, URL, body)


# --- F-01: the scorporo, the file, the FiscalDocument ------------------------------------------------


def test_f01_a_gross_milling_of_104_is_100_plus_4_and_the_file_is_valid(office, mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer, nets=("520.000",), price="0.2000")
    response = _draft_api(office, {"source": "partita", "ticket_ids": [ticket.id]})
    assert response.status_code == 201, response.json()
    draft = response.json()
    assert (draft["status"], draft["number"], draft["total_amount"], draft["taxable_amount"], draft["vat_amount"]) == (
        "draft", None, "104.00", "100.00", "4.00")
    assert draft["summary"] == [{"vat_rate": "4.00", "nature": "", "taxable": "100.00", "vat": "4.00", "gross": "104.00"}]
    (line,) = draft["lines"]
    assert (line["kind"], line["quantity"], line["unit_price"], line["total_price"], line["amount_gross"], line["ticket_id"]) == (
        "charge", "520.000", "0.19230769", "100.00", "104.00", ticket.id)
    assert draft["checks"]["errors"] == [] and draft["actions"][:4] == ["edit", "delete", "checks", "generate"]

    generated = post(office, f"{URL}{draft['id']}/generate/", {})
    assert generated.status_code == 200, generated.json()
    body = generated.json()
    assert (body["status"], body["number_text"], body["year"], body["schema_version"], body["spec_version"]) == (
        "generated", "A/1", timezone.localdate().year, "1.2.3", "1.9.1")
    assert body["file_name"].startswith(f"IT{h.MILL_VAT}_") and body["file_name"].endswith(".xml")
    einvoice = EInvoice.objects.get(pk=draft["id"])
    root = h.xml_of(einvoice)
    assert root.tag == "{http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2}FatturaElettronica"
    assert h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/FormatoTrasmissione") == "FPR12"
    assert h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/CodiceDestinatario") == "M5UXCR1"
    assert h.find(root, "FatturaElettronicaHeader/CedentePrestatore/DatiAnagrafici/RegimeFiscale") == "RF01"
    assert h.find(root, "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici/IdFiscaleIVA/IdCodice") == h.COMPANY_VAT
    general = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento"
    assert (h.find(root, f"{general}/TipoDocumento"), h.find(root, f"{general}/Numero"),
            h.find(root, f"{general}/ImportoTotaleDocumento")) == ("TD01", "A/1", "104.00")
    summary = "FatturaElettronicaBody/DatiBeniServizi/DatiRiepilogo"
    assert (h.find(root, f"{summary}/ImponibileImporto"), h.find(root, f"{summary}/Imposta"),
            h.find(root, f"{summary}/AliquotaIVA")) == ("100.00", "4.00", "4.00")
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.3") == []
    document = einvoice.fiscal_document
    assert (document.source, document.kind, document.number, document.amount, document.certifies) == (
        "sdi", "invoice", "A/1", D("104.00"), False)
    assert list(FiscalDocumentCredit.objects.filter(document=document).values_list("ticket_id", "amount")) == [
        (ticket.id, D("104.00"))]
    assert einvoice.xml_file.kind == ProtectedFile.KIND_EINVOICE_XML and einvoice.transmissions.count() == 1
    event = AuditEvent.objects.get(event_type="einvoice.generated")
    assert (event.payload["number"], event.payload["total_amount"], event.payload["ticket_ids"]) == (1, "104.00", [ticket.id])
    flat = str(event.payload) + str(AuditEvent.objects.filter(event_type__startswith="einvoice.").values_list("payload"))
    for personal in (customer.full_name, h.COMPANY_VAT, "Bari", "M5UXCR1"):
        assert personal not in flat


def test_a_generated_invoice_is_immutable_and_a_draft_consumes_no_number(office, mill):
    customer = h.company_customer()
    first = h.free_draft(customer, [{"description": "Servizio", "unit_price": "10.40", "vat_rate": "4.00"}])
    second = h.free_draft(customer, [{"description": "Servizio", "unit_price": "20.80", "vat_rate": "4.00"}])
    assert office.delete(f"{URL}{first.id}/").status_code == 204  # a draft discarded: no number used
    assert h.generated(second).number == 1
    assert patch(office, f"{URL}{second.id}/", {"notes": "Altro"}).json()["code"] == "document_immutable"
    assert office.delete(f"{URL}{second.id}/").status_code == 409
    assert post(office, f"{URL}{second.id}/generate/", {}).json()["code"] == "document_immutable"
    third = h.generated(h.free_draft(customer, [{"description": "Servizio", "unit_price": "5.20", "vat_rate": "4.00"}]))
    assert third.number == 2
    # by hand the FiscalDocument of an e-invoice is never voided: a credit note does it
    with pytest.raises(credits.CreditError) as refused:
        credits.void_document(third.fiscal_document_id, {"void_kind": "entry_error", "reason": "Errore di prova"},
                              actor=office.user)
    assert refused.value.code == "einvoice_credit_note_required"


# --- F-02, F-03, F-04: the channel and the customer's data -----------------------------------------


def test_f02_a_private_person_gets_0000000_with_the_tax_code_and_the_courtesy_copy(office, mill):
    customer = h.private_customer()
    einvoice = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}]))
    root = h.xml_of(einvoice)
    assert h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/CodiceDestinatario") == "0000000"
    assert h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/PECDestinatario") is None
    buyer = "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici"
    assert (h.find(root, f"{buyer}/CodiceFiscale"), h.find(root, f"{buyer}/Anagrafica/Nome"),
            h.find(root, f"{buyer}/Anagrafica/Cognome"), h.find(root, f"{buyer}/IdFiscaleIVA")) == (
        h.PERSON_CF, "Mario", "Bianchi", None)
    detail = office.get(f"{URL}{einvoice.id}/").json()
    assert detail["courtesy_copy_required"] is True and "courtesy_copy" in detail["actions"]
    assert detail["recipient_snapshot"]["channel"] == {"recipient_code": "0000000", "pec": ""}
    pending = office.get(f"{URL}?courtesy_copy=pending").json()
    assert [row["id"] for row in pending["results"]] == [einvoice.id]
    done = post(office, f"{URL}{einvoice.id}/courtesy-copy/", {})
    assert done.status_code == 200 and done.json()["courtesy_copy_done_at"]
    assert post(office, f"{URL}{einvoice.id}/courtesy-copy/", {}).json()["code"] == "courtesy_copy_done"
    assert office.get(f"{URL}?courtesy_copy=pending").json()["count"] == 0


def test_the_generation_warns_the_courtesy_copy_and_the_check_digits(office, mill):
    customer = h.private_customer(tax_code="RSSMRA80A01H501X")  # a wrong check character: a warning only
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 200
    assert {warning["code"] for warning in response.json()["warnings"]} == {"courtesy_copy_required", "tax_code_checksum"}


def test_f03_a_company_with_only_the_pec_gets_0000000_and_the_pec(office, mill):
    customer = h.company_customer(sdi_recipient_code="", pec="cliente@pec.it")
    einvoice = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}]))
    root = h.xml_of(einvoice)
    assert (h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/CodiceDestinatario"),
            h.find(root, "FatturaElettronicaHeader/DatiTrasmissione/PECDestinatario")) == ("0000000", "cliente@pec.it")
    assert h.find(root, "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici/Anagrafica/Denominazione") == (
        "Oleificio Cliente S.r.l.")
    assert issue.courtesy_copy_required(einvoice) is False


def test_f04_a_customer_without_cap_is_refused_and_no_number_is_used(office, mill):
    customer = h.company_customer(postal_code="")
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 400
    assert (response.json()["code"], response.json()["fields"]) == ("customer_data_incomplete", ["postal_code"])
    assert office.get(f"{URL}{draft.id}/checks/").json()["errors"][0]["fields"] == ["postal_code"]
    assert EInvoice.objects.get(pk=draft.id).status == "draft"
    customer.postal_code = "70121"
    customer.save()
    assert h.generated(draft).number == 1  # the refusal consumed nothing


@pytest.mark.parametrize(("change", "code", "fields"), [
    ({"tax_code": "", "vat_number": ""}, "customer_data_incomplete", ["vat_number"]),
    ({"province": ""}, "customer_data_incomplete", ["province"]),
    ({"street_name": "", "street_type": "", "address": ""}, "customer_data_incomplete", ["address"]),
    ({"country_code": "FR"}, "foreign_customer_not_supported", None),
    ({"extra": {"public_administration": True}}, "pa_not_supported", None),
])
def test_the_customer_refusals(office, mill, change, code, fields):
    customer = h.company_customer(**change)
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.json()["code"] == code, response.json()
    if fields is not None:
        assert response.json()["fields"] == fields


def test_an_invoice_to_a_foreign_customer_names_the_other_way_and_consumes_no_number(office, mill):
    year = timezone.localdate().year
    draft = h.free_draft(h.company_customer(country_code="DE"), [{"description": "Molitura", "unit_price": "52.00",
                                                                  "vat_rate": "4.00"}])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert (response.status_code, response.json()["code"]) == (409, "foreign_customer_not_supported")
    assert response.json()["detail"] == (
        "Le fatture a clienti esteri non sono ancora gestite: emettila con il programma del commercialista o "
        "dell'intermediario e registrala in Documenti fiscali > Nuovo documento, collegandola alla vendita.")
    assert EInvoice.objects.get(pk=draft.id).number is None
    assert not Counter.objects.filter(key__in=[f"einvoice:A:{year}", "einvoice:progressive"], value__gt=0).exists()


def test_the_mill_fiscal_data_is_required(office, mill):
    h.configure_mill(fiscal_regime_code="", seat_postal_code="", vat_number="")
    draft = h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "52.00", "vat_rate": "4.00"}])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 409
    assert (response.json()["code"], response.json()["fields"]) == (
        "mill_fiscal_data_missing", ["vat_number", "fiscal_regime_code", "seat_postal_code"])


# --- F-05: the credit note ----------------------------------------------------------------------------


def test_f05_a_credit_note_names_its_original_and_voids_it_once_certified(client, mill):
    customer = h.company_customer()
    other = h.company_customer(vat_number="02468135799", full_name="Altro Cliente S.r.l.")
    original = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "104.00", "vat_rate": "4.00"}]))
    login(client, R.ROLE_ADMIN)
    assert post(client, f"{URL}999999/credit-note/", {"reason": "Storno per errore"}).json()["code"] == (
        "credit_note_requires_original")
    early = post(client, f"{URL}{original.id}/credit-note/", {"reason": "Storno per errore"})
    assert (early.status_code, early.json()["code"]) == (409, "original_not_issued")  # not delivered yet
    h.import_kind(original, "RC")
    mismatch = post(client, f"{URL}{original.id}/credit-note/", {"reason": "Storno per errore", "customer_id": other.id})
    assert (mismatch.status_code, mismatch.json()["code"]) == (400, "credit_note_customer_mismatch")
    created = post(client, f"{URL}{original.id}/credit-note/", {"reason": "Storno per errore di prezzo"})
    assert created.status_code == 201, created.json()
    note = created.json()
    assert (note["document_type"], note["source"], note["corrects"]["id"], note["total_amount"]) == (
        "TD04", "credit_note", original.id, "104.00")
    assert note["lines"][0]["description"].startswith("Storno: ")
    assert post(client, f"{URL}{original.id}/credit-note/", {"reason": "Storno per errore di prezzo"}).json()["code"] == (
        "already_credited")
    credit_note = h.generated(EInvoice.objects.get(pk=note["id"]))
    root = h.xml_of(credit_note)
    assert (h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiFattureCollegate/IdDocumento"),
            h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiFattureCollegate/Data")) == (
        "A/1", original.issued_on.isoformat())
    assert h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/TipoDocumento") == "TD04"
    assert FiscalDocument.objects.get(pk=original.fiscal_document_id).voided_at is None  # not yet certified
    h.import_kind(credit_note, "RC", sdi_id="4410999")
    voided = FiscalDocument.objects.get(pk=original.fiscal_document_id)
    assert (voided.void_kind, voided.corrective_number, voided.corrective_date) == (
        "fiscal_cancellation", "A/2", credit_note.issued_on)
    # a credit note certifies no partita and no payment
    with pytest.raises(credits.CreditError) as refused:
        credits.check_linkable(credit_note.fiscal_document)
    assert refused.value.code == "document_not_linkable"


def test_only_the_administrators_write_a_credit_note_or_discard(office, mill):
    original = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    assert post(office, f"{URL}{original.id}/credit-note/", {"reason": "Storno per errore"}).status_code == 403
    assert post(office, f"{URL}{original.id}/discard/", {"reason": "Scartata dallo SdI"}).status_code == 403


# --- F-06, F-07: the dates -----------------------------------------------------------------------------


def test_f06_a_deferred_invoice_bills_the_partite_of_its_month(monkeypatch, office, mill):
    _now(monkeypatch, 2026, 12, 16, 10, 0, client=office)
    customer = h.company_customer()
    early = h.closed_partita(customer, completed_at=h.aware(2026, 11, 3, 10, 0))
    late = h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))
    december = h.closed_partita(customer, completed_at=h.aware(2026, 12, 2, 10, 0))
    draft = h.partita_draft([early, late], document_type="TD24")
    assert draft.issued_on == date(2026, 11, 25)  # the last operation by default
    drafts.update(draft.id, {"issued_on": "2026-11-30"}, actor=None)
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 200, response.json()
    assert {warning["code"]: warning for warning in response.json()["warnings"]}["deferred_late"]["deadline"] == "2026-12-15"
    root = h.xml_of(EInvoice.objects.get(pk=draft.id))
    assert h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/TipoDocumento") == "TD24"
    causale = " ".join(h.findall(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"))
    assert "Fattura differita" in causale and "03/11/2026" in causale and "25/11/2026" in causale
    outside = h.partita_draft([december], document_type="TD24", issued_on="2026-11-30")
    refused = post(office, f"{URL}{outside.id}/generate/", {})
    assert (refused.status_code, refused.json()["code"], refused.json()["ticket_id"]) == (400, "deferred_outside_month",
                                                                                         december.id)


def test_f07_an_immediate_invoice_after_12_days_is_late(monkeypatch, office, mill):
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    customer = h.company_customer()
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "104.00", "vat_rate": "4.00"}],
                         issued_on="2026-12-01")
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 200
    late = [warning for warning in response.json()["warnings"] if warning["code"] == "invoice_late"]
    assert late == [{"code": "invoice_late", "severity": "warning", "days": 13, "term_days": 12, "effettuazione": "2026-12-01"}]


def test_the_dates_follow_the_numbering_and_are_never_future(monkeypatch, office, mill):
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    customer = h.company_customer()
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    h.generated(h.free_draft(customer, lines, issued_on="2026-12-10"))
    earlier = h.free_draft(customer, lines, issued_on="2026-12-09")
    refused = post(office, f"{URL}{earlier.id}/generate/", {})
    assert (refused.status_code, refused.json()["code"], refused.json()["previous_number"],
            refused.json()["previous_date"]) == (409, "date_before_previous", "A/1", "2026-12-10")
    future = _draft_api(office, {"source": "free", "customer_id": customer.id, "lines": lines, "issued_on": "2026-12-15"})
    assert (future.status_code, future.json()["code"]) == (400, "date_in_future")
    drafts.update(earlier.id, {"issued_on": "2026-12-12"}, actor=None)
    assert h.generated(earlier).number == 2


# --- F-08: the stamp duty -------------------------------------------------------------------------------


def test_f08_the_stamp_duty_starts_above_77_47(office, mill):
    customer = h.company_customer()
    at = h.free_draft(customer, [{"description": "Operazione non soggetta", "unit_price": "77.47", "vat_rate": "0",
                                  "vat_nature": "N2.2"}])
    assert (at.stamp_duty_virtual, at.stamp_duty_amount) == (False, None)
    above = h.free_draft(customer, [{"description": "Operazione non soggetta", "unit_price": "77.48", "vat_rate": "0",
                                     "vat_nature": "N2.2"}])
    assert (above.stamp_duty_virtual, above.stamp_duty_amount, above.total_amount) == (True, D("2.00"), D("77.48"))
    root = h.xml_of(h.generated(above))
    bollo = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/DatiBollo"
    assert (h.find(root, f"{bollo}/BolloVirtuale"), h.find(root, f"{bollo}/ImportoBollo")) == ("SI", "2.00")
    assert h.find(root, "FatturaElettronicaBody/DatiBeniServizi/DatiRiepilogo/Natura") == "N2.2"
    taxed = h.free_draft(customer, [{"description": "Molitura", "unit_price": "500.00", "vat_rate": "4.00"}])
    assert taxed.stamp_duty_virtual is False  # VAT applied: no stamp duty


def test_the_stamp_duty_charged_to_the_customer_is_an_n1_line(monkeypatch, office, mill):
    # the references of DPR 633/72 and the schema 1.2.3: the files of 2026
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)
    AdminPolicyFactory(bollo_charged_to_customer=True)
    draft = h.free_draft(h.company_customer(), [{"description": "Operazione esente", "unit_price": "100.00", "vat_rate": "0",
                                                 "vat_nature": "N4"}])
    lines = list(draft.lines.order_by("line_number"))
    assert [(line.kind, line.vat_nature, line.total_price) for line in lines] == [
        ("free", "N4", D("100.00")), ("stamp_duty", "N1", D("2.00"))]
    assert (draft.total_amount, draft.stamp_duty_amount) == (D("102.00"), D("2.00"))
    einvoice = h.generated(draft)
    root = h.xml_of(einvoice)
    references = h.findall(root, "FatturaElettronicaBody/DatiBeniServizi/DatiRiepilogo/RiferimentoNormativo")
    assert "Escluse art. 15 DPR 633/72" in references
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.3") == []


def test_the_lines_rate_and_nature(office, mill):
    customer = h.company_customer()
    base = {"source": "free", "customer_id": customer.id}
    cases = [
        ({"description": "X", "unit_price": "1.00", "vat_rate": "0"}, "vat_nature_required"),
        ({"description": "X", "unit_price": "1.00", "vat_rate": "4.00", "vat_nature": "N4"}, "vat_nature_not_allowed"),
        ({"description": "X", "unit_price": "1.00", "vat_rate": "0", "vat_nature": "N2"}, "vat_nature_invalid"),
        ({"description": "X", "unit_price": "1.00"}, "vat_rate_required"),
        ({"description": "X", "unit_price": "1.123456789", "vat_rate": "4.00"}, "invalid_decimal"),
        ({"description": "", "unit_price": "1.00", "vat_rate": "4.00"}, "invalid_line"),
    ]
    for line, code in cases:
        response = _draft_api(office, {**base, "lines": [line]})
        assert (response.status_code, response.json()["code"]) == (400, code), line
    assert _draft_api(office, {**base, "lines": []}).json()["code"] == "lines_required"
    assert _draft_api(office, {"source": "nope"}).json()["code"] == "invalid_source"
    assert _draft_api(office, {"source": "credit_note"}).json()["code"] == "invalid_source"


def test_net_free_lines_compute_the_vat_per_rate(office, mill):
    draft = h.free_draft(h.company_customer(), [
        {"description": "Lavaggio", "quantity": "3", "unit_price": "0.3333", "vat_rate": "22.00"},
        {"description": "Stoccaggio", "unit_price": "10.00", "vat_rate": "22.00"},
    ], prices_include_vat=False)
    assert (draft.taxable_amount, draft.vat_amount, draft.total_amount) == (D("11.00"), D("2.42"), D("13.42"))
    lines = list(draft.lines.order_by("line_number"))
    assert (lines[0].unit_price, lines[0].total_price) == (D("0.33330000"), D("1.00"))
    assert schema.validate(bytes(h.generated(draft).xml_file.content), "1.2.3") == []


# --- F-09: the self-invoice of the molenda --------------------------------------------------------------


def _molenda_partita(customer, kg="4.80", value="9.80"):
    ticket = h.closed_partita(customer)
    # delivered now by the test's clock (the field's default reads the real one)
    OilSettlement.objects.create(ticket=ticket, delivered_at=timezone.now(), payment_mode="oil",
                                 oil_produced_kg=D("80.00"), molenda_mode="value", molenda_rate=D(value),
                                 molenda_kg_computed=D(kg), molenda_kg=D(kg), oil_returned_kg=D("75.20"),
                                 amount_total=D("104.00"), amount_settled_in_oil=D("47.04"), amount_due_cash=D("56.96"))
    return ticket


def test_f09_the_self_invoice_of_an_exempt_producer(monkeypatch, office, mill):
    _now(monkeypatch, 2026, 12, 14, 10, 0, client=office)  # the self-invoice of art. 34 DPR 633/72, until 31/12/2026
    customer = h.producer()
    ticket = _molenda_partita(customer)
    missing = _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id})
    assert (missing.status_code, missing.json()["code"], missing.json()["threshold"]) == (
        409, "compensation_rate_missing", "AGRI_COMPENSATION_OLIVE_OIL")
    h.compensation("6.40")
    response = _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id})
    assert response.status_code == 201, response.json()
    draft = response.json()
    assert (draft["self_invoice"], draft["series"], draft["document_type"], draft["taxable_amount"], draft["vat_amount"],
            draft["total_amount"]) == (True, "AF", "TD01", "47.04", "3.01", "50.05")
    assert (draft["lines"][0]["quantity"], draft["lines"][0]["unit_price"], draft["lines"][0]["vat_rate"]) == (
        "4.800", "9.80000000", "6.40")
    assert _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id}).json()["code"] == "already_invoiced"
    einvoice = h.generated(EInvoice.objects.get(pk=draft["id"]))
    root = h.xml_of(einvoice)
    assert h.find(root, "FatturaElettronicaHeader/SoggettoEmittente") == "CC"
    seller = "FatturaElettronicaHeader/CedentePrestatore/DatiAnagrafici"
    assert (h.find(root, f"{seller}/IdFiscaleIVA/IdCodice"), h.find(root, f"{seller}/RegimeFiscale")) == (h.PRODUCER_VAT, "RF04")
    assert h.find(root, "FatturaElettronicaHeader/CessionarioCommittente/DatiAnagrafici/IdFiscaleIVA/IdCodice") == h.MILL_VAT
    assert h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Numero") == "AF/1"
    causale = " ".join(h.findall(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"))
    assert "Autofattura art. 34, c. 6, DPR 633/72" in causale
    document = einvoice.fiscal_document
    assert (document.kind, document.other_kind, document.amount) == ("other", "self_invoice", D("50.05"))
    assert not document.credit_links.exists() and einvoice.stamp_duty_virtual is False
    assert issue.courtesy_copy_required(einvoice) is True  # the copy to the producer


def test_f09_a_private_producer_gets_no_self_invoice(office, mill):
    h.compensation()
    ticket = _molenda_partita(h.private_customer())
    response = _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id})
    assert (response.status_code, response.json()["code"], response.json()["vat_regime"]) == (
        409, "self_invoice_not_exempt", "private")
    without = h.closed_partita(h.producer())
    assert _draft_api(office, {"source": "self_invoice", "ticket_id": without.id}).json()["code"] == "no_molenda"


def test_a_self_invoice_is_never_an_unmatched_document_nor_linkable(monkeypatch, office, mill):
    from oilmill.models import ReconciliationItem
    from oilmill.services import reconciliation

    h.compensation()
    self_invoice, _warnings = drafts.create({"source": "self_invoice", "ticket_id": _molenda_partita(h.producer()).id},
                                            actor=None)
    self_invoice = h.generated(self_invoice)
    h.import_kind(self_invoice, "RC")
    loose = h.generated(h.free_draft(h.company_customer(), [{"description": "X", "unit_price": "10.40", "vat_rate": "4.00"}]))
    h.import_kind(loose, "RC")
    later = timezone.now() + timedelta(days=30)
    monkeypatch.setattr(timezone, "now", lambda: later)
    reconciliation.scan()
    unmatched = set(ReconciliationItem.objects.filter(code="DOCUMENT_UNMATCHED", status="open").values_list(
        "document_id", flat=True))
    assert loose.fiscal_document_id in unmatched and self_invoice.fiscal_document_id not in unmatched
    office.force_login(office.user)
    refused = post(office, f"/api/v1/fiscal-documents/{self_invoice.fiscal_document_id}/credits/",
                   {"ticket_id": self_invoice.lines.get().ticket_id, "amount": "1.00"})
    assert (refused.status_code, refused.json()["code"]) == (409, "document_not_linkable")


# --- F-12: concurrent generations --------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_f12_two_concurrent_generations_get_consecutive_numbers():
    h.reseed()
    h.configure_mill()
    customer = h.company_customer()
    ids = [h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]).id
           for _ in range(2)]
    barrier = threading.Barrier(2)
    errors = []

    def run(einvoice_id):
        close_old_connections()
        try:
            barrier.wait()
            issue.generate(einvoice_id, actor=None)
        except Exception as exc:  # noqa: BLE001 (reported below)
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(pk,)) for pk in ids]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert sorted(EInvoice.objects.filter(pk__in=ids).values_list("number", flat=True)) == [1, 2]
    assert len(set(EInvoice.objects.filter(pk__in=ids).values_list("file_name", flat=True))) == 2


# --- F-13, F-14: versions and legal references -------------------------------------------------------


def test_f13_the_schema_changes_on_11_january_2027_and_rf21_needs_it(monkeypatch, office, mill):
    assert tables.schema_for(date(2027, 1, 10)) == ("1.2.3", "1.9.1")
    assert tables.schema_for(date(2027, 1, 11)) == ("1.2.4", "1.10")
    assert tables.regime("RF21", date(2027, 1, 10), "1.2.3") is None
    assert tables.regime("RF21", date(2027, 1, 11), "1.2.4") is not None
    h.configure_mill(fiscal_regime_code="RF21")
    _now(monkeypatch, 2027, 1, 10, 10, 0, client=office)
    draft = h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}])
    refused = post(office, f"{URL}{draft.id}/generate/", {})
    assert refused.status_code == 409, refused.json()
    assert (refused.json()["code"], refused.json()["schema_version"]) == ("fiscal_regime_invalid", "1.2.3")
    _now(monkeypatch, 2027, 1, 11, 10, 0, client=office)
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.status_code == 200, response.json()
    assert (response.json()["schema_version"], response.json()["spec_version"]) == ("1.2.4", "1.10")
    einvoice = EInvoice.objects.get(pk=draft.id)
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.4") == []
    assert schema.validate(bytes(einvoice.xml_file.content), "1.2.3")[0]["path"].endswith("RegimeFiscale")


def test_f14_the_legal_reference_follows_the_date():
    assert tables.legal_reference("agri_exemption", date(2026, 12, 31)) == "art. 34, c. 6, DPR 633/72"
    assert tables.legal_reference("agri_exemption", date(2027, 1, 2)) == "art. 133, c. 5, D.Lgs. 10/2026"
    assert tables.legal_reference("goods_production_rate", date(2027, 1, 2)) == "art. 34, c. 3, D.Lgs. 10/2026"
    assert tables.legal_reference("credit_note", date(2026, 12, 31)) == "art. 26 DPR 633/72"
    assert tables.legal_reference("credit_note", date(2027, 1, 2)) is None  # not identified in the TU yet


# --- F-15: the files and the audit -----------------------------------------------------------------------


def test_f15_the_xml_is_for_the_staff_with_no_store(client, mill):
    einvoice = h.generated(h.free_draft(h.private_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER):
        login(client, role)
        assert client.get(f"{URL}{einvoice.id}/xml/").status_code == 403
    client.logout()
    assert client.get(f"{URL}{einvoice.id}/xml/").status_code in (401, 403)
    login(client, R.ROLE_OFFICE)
    response = client.get(f"{URL}{einvoice.id}/xml/")
    assert response.status_code == 200
    assert (response["Cache-Control"], response["X-Content-Type-Options"], response["Content-Type"]) == (
        "no-store", "nosniff", "application/xml")
    assert einvoice.file_name in response["Content-Disposition"]
    assert response.content == bytes(einvoice.xml_file.content)
    transmission = einvoice.transmissions.get()
    assert client.get(f"{URL}{einvoice.id}/transmissions/{transmission.id}/xml/").status_code == 200
    assert client.get(f"{URL}{einvoice.id}/transmissions/999999/xml/").status_code == 404
    downloaded = AuditEvent.objects.filter(event_type="archive.downloaded").latest("id")
    assert einvoice.file_name not in str(downloaded.payload) and h.PERSON_CF not in str(downloaded.payload)


def test_the_zip_of_the_files(office, mill):
    customer = h.company_customer()
    first = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]))
    second = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "20.80", "vat_rate": "4.00"}]))
    response = post(office, f"{URL}export-zip/", {"ids": [first.id, second.id]})
    assert response.status_code == 200 and response["Content-Type"] == "application/zip"
    assert response["Cache-Control"] == "no-store" and f"IT{h.MILL_VAT}_" in response["Content-Disposition"]
    import io
    import zipfile

    names = zipfile.ZipFile(io.BytesIO(response.content)).namelist()
    assert sorted(names) == sorted([first.file_name, second.file_name])
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "1.04", "vat_rate": "4.00"}])
    assert post(office, f"{URL}export-zip/", {"ids": [draft.id]}).json()["code"] == "invalid_id"
    assert post(office, f"{URL}export-zip/", {}).json()["code"] == "ids_required"


# --- F-16: already certified ---------------------------------------------------------------------------


def test_f16_a_partita_certified_by_an_imported_document_needs_an_administrator(client, mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    OilSettlement.objects.create(ticket=ticket, payment_mode="cash", amount_total=D("104.00"), amount_due_cash=D("104.00"))
    document = FiscalDocumentFactory(kind="invoice", source="fic_import", customer=customer, amount=D("104.00"))
    FiscalDocumentCredit.objects.create(document=document, ticket=ticket, amount=D("104.00"))
    login(client, R.ROLE_OFFICE)
    refused = _draft_api(client, {"source": "partita", "ticket_ids": [ticket.id]})
    assert (refused.status_code, refused.json()["code"], refused.json()["ticket_id"], refused.json()["certified"]) == (
        409, "already_certified", ticket.id, "104.00")
    assert _draft_api(client, {"source": "partita", "ticket_ids": [ticket.id],
                               "override_reason": "Fattura sostitutiva concordata"}).status_code == 403
    login(client, R.ROLE_ADMIN)
    created = _draft_api(client, {"source": "partita", "ticket_ids": [ticket.id],
                                  "override_reason": "Fattura sostitutiva concordata"})
    assert created.status_code == 201, created.json()
    assert created.json()["certification_override_reason"] == "Fattura sostitutiva concordata"
    again = _draft_api(client, {"source": "partita", "ticket_ids": [ticket.id], "override_reason": "Seconda fattura qui"})
    assert (again.json()["code"], again.json()["einvoice_id"], again.json()["status"]) == (
        "already_invoiced", created.json()["id"], "draft")
    assert post(client, f"{URL}{created.json()['id']}/generate/", {}).status_code == 200


def test_a_partita_needs_closed_charges_and_rates_of_its_own(office, mill):
    from oilmill.tests.credit_helpers import completed_partita

    customer = h.company_customer()
    open_ticket = completed_partita(customer)
    assert _draft_api(office, {"source": "partita", "ticket_ids": [open_ticket.id]}).json()["code"] == "charges_open"
    other = h.closed_partita(h.company_customer(vat_number="02468135799"))
    mixed = _draft_api(office, {"source": "partita", "ticket_ids": [h.closed_partita(customer).id, other.id]})
    assert mixed.json()["code"] == "customer_mismatch"
    assert _draft_api(office, {"source": "partita", "ticket_ids": []}).json()["code"] == "ticket_ids_required"


def test_an_item_without_its_rate_is_not_invoiced_with_the_default(office, mill):
    from oilmill.services import pricing
    from oilmill.tests.credit_helpers import completed_partita
    from oilmill.tests.stock_helpers import price_list

    listed = price_list()
    ticket = completed_partita(h.company_customer())
    pricing.add_line(ticket, listed.items.get(code="LAT5").id, D("2"), actor=None)
    pricing.close(ticket, None)
    refused = _draft_api(office, {"source": "partita", "ticket_ids": [ticket.id]})
    assert (refused.status_code, refused.json()["code"]) == (400, "vat_rate_required")


# --- the by-product sale, the payments linked, the discard ----------------------------------------------


def test_a_byproduct_sale_is_invoiced_and_its_document_linked(office, mill):
    customer = h.company_customer()
    sale = ByProductSaleFactory(customer=customer)
    ByProductSaleLineFactory(sale=sale)
    response = _draft_api(office, {"source": "byproduct_sale", "sale_id": sale.id})
    assert response.status_code == 201, response.json()
    draft = response.json()
    assert (draft["total_amount"], draft["taxable_amount"], draft["vat_amount"], draft["byproduct_sale_id"]) == (
        "40.00", "32.79", "7.21", sale.id)
    einvoice = h.generated(EInvoice.objects.get(pk=draft["id"]))
    sale.refresh_from_db()
    assert sale.fiscal_document_id == einvoice.fiscal_document_id
    passer_by = ByProductSaleFactory()
    ByProductSaleLineFactory(sale=passer_by)
    assert _draft_api(office, {"source": "byproduct_sale", "sale_id": passer_by.id}).json()["code"] == "customer_required"


def test_the_payments_of_the_partita_get_the_invoice_and_are_documented_once_delivered(office, mill):
    from oilmill.models import ReconciliationItem
    from oilmill.services import pricing, queue
    from oilmill.tests.credit_helpers import completed_partita, pay

    customer = h.company_customer()
    ticket = completed_partita(customer)
    queue.transition(ticket.id, "collected", actor=None)
    pricing.close(ticket, None)
    credit = PartitaCredit.objects.get(ticket=ticket)
    paid = pay(office, customer, credit.amount_due, allocations=[{"credit_id": credit.id, "amount": str(credit.amount_due)}],
               auto_allocate=False, document_pending_reason="Fattura elettronica da emettere")
    assert paid.status_code == 201, paid.json()
    payment_id = paid.json()["id"]
    item = ReconciliationItem.objects.get(code="PAYMENT_WITHOUT_DOCUMENT", payment_id=payment_id)
    assert item.status == "open"
    draft = h.partita_draft([ticket])
    response = post(office, f"{URL}{draft.id}/generate/", {})
    assert response.json()["linked_payment_ids"] == [payment_id]
    item.refresh_from_db()
    assert item.status == "open"  # generated, not delivered: it certifies nothing yet
    h.import_kind(EInvoice.objects.get(pk=draft.id), "RC")
    item.refresh_from_db()
    assert item.status == "resolved"
    state = credits.certification([ticket.id])[ticket.id]
    assert state["certified"] == credit.amount_due


def test_a_rejected_invoice_is_discarded_by_an_administrator_and_issued_again(client, mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    first = h.generated(h.partita_draft([ticket]))
    h.import_kind(first, "NS", errors=[("00305", "IdFiscaleIVA del cessionario non valido")])
    login(client, R.ROLE_ADMIN)
    assert post(client, f"{URL}{first.id}/discard/", {"reason": "breve"}).json()["code"] == "reason_required"
    response = post(client, f"{URL}{first.id}/discard/", {"reason": "Scartata e riemessa con nuovo numero"})
    assert response.status_code == 200 and response.json()["status"] == "discarded"
    assert FiscalDocument.objects.get(pk=first.fiscal_document_id).voided_at is not None
    second = h.partita_draft([ticket])  # the discarded invoice does not hold the partita
    second.replaces = first
    second.save()
    second = h.generated(second)
    assert (second.number, second.issued_on) == (2, first.issued_on)
    causale = " ".join(h.findall(h.xml_of(second), "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"))
    assert "in sostituzione della fattura n. A/1" in causale
    assert post(client, f"{URL}{second.id}/discard/", {"reason": "Non è stata scartata"}).json()["code"] == "not_rejected"


def test_the_series_of_the_members_is_only_for_the_invoices_on_a_members_behalf(office, mill):
    customer = h.producer()
    ticket = _molenda_partita(customer)
    h.compensation("6.40")
    refused = _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id, "series": "AS"})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("field")) == (
        400, "member_series_reserved", "series")
    assert not EInvoice.objects.filter(series__code="AS").exists()
    series = {row["code"]: row for row in office.get(f"{URL}series/").json()}
    assert ("AS" in series, series["AF"].get("member_settlement")) == (False, False)  # the office never sees it


def test_the_series_of_the_members_is_listed_only_for_the_holders_of_the_settlements(client, mill):
    login(client, R.ROLE_ADMIN)
    series = {row["code"]: row for row in client.get(f"{URL}series/").json()}
    assert (series["AS"]["member_settlement"], series["A"]["member_settlement"]) == (True, False)


def _discarded(customer, **draft):
    """An invoice of ``customer`` rejected by the SdI and discarded."""
    if draft:
        first = h.generated(h.partita_draft(**draft))
    else:
        first = h.generated(h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]))
    h.import_kind(first, "NS", errors=[("00305", "IdFiscaleIVA del cessionario non valido")])
    return issue.discard(first.id, {"reason": "Scartata e riemessa con nuovo numero"}, actor=None)


def test_the_new_draft_of_the_partite_of_a_discarded_invoice_replaces_it(client, mill):
    customer = h.company_customer()
    ticket = h.closed_partita(customer)
    first = _discarded(customer, tickets=[ticket])
    login(client, R.ROLE_OFFICE)
    response = post(client, URL, {"source": "partita", "ticket_ids": [ticket.id]})
    assert response.status_code == 201, response.json()
    assert (response.json()["replaces"]["id"], response.json()["replaces"]["number_text"]) == (first.id, "A/1")
    assert AuditEvent.objects.get(event_type="einvoice.draft_created", target_id=str(response.json()["id"])
                                  ).payload["replaces_id"] == first.id
    second = h.generated(EInvoice.objects.get(pk=response.json()["id"]))
    causale = " ".join(h.findall(h.xml_of(second), "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"))
    assert f"Emessa in sostituzione della fattura n. A/1 del {first.issued_on:%d/%m/%Y} scartata dallo SdI" in causale
    assert [row["id"] for row in client.get(f"{URL}{first.id}/").json()["replaced_by"]] == [second.id]


def test_the_list_and_the_actions_say_which_discarded_invoice_is_still_to_replace(client, mill):
    customer = h.company_customer()
    first = _discarded(customer)
    login(client, R.ROLE_OFFICE)

    def row():
        return next(item for item in client.get(URL).json()["results"] if item["id"] == first.id)

    assert (row().get("replaceable"), row().get("replaced_by_id")) == (True, None)
    assert "replace" in client.get(f"{URL}{first.id}/").json()["actions"]
    lines = [{"description": "Molitura corretta", "unit_price": "10.40", "vat_rate": "4.00"}]
    created = post(client, URL, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": first.id}).json()
    assert (row()["replaceable"], row()["replaced_by_id"]) == (False, created["id"])
    assert "replace" not in client.get(f"{URL}{first.id}/").json()["actions"]
    assert "replace" not in client.get(f"{URL}{created['id']}/").json()["actions"]


def test_a_discarded_invoice_is_replaced_only_by_a_document_of_its_kind(office, mill):
    customer = h.producer()
    first = _discarded(customer)  # an ordinary invoice
    h.compensation("6.40")
    ticket = _molenda_partita(customer)
    refused = _draft_api(office, {"source": "self_invoice", "ticket_id": ticket.id, "replaces_id": first.id})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("field")) == (
        400, "replaces_kind_mismatch", "replaces_id")
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    original = h.generated(h.free_draft(customer, lines))
    # a credit note is never replaced
    EInvoice.objects.filter(pk=first.pk).update(document_type=EInvoice.TD04, corrects=original)
    refused = _draft_api(office, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": first.id})
    assert (refused.status_code, refused.json().get("code")) == (400, "replaces_kind_mismatch")


def test_an_invoice_the_user_does_not_see_answers_as_one_that_does_not_exist(client, mill):
    customer = h.company_customer()
    lines = [{"description": "Molitura corretta", "unit_price": "10.40", "vat_rate": "4.00"}]
    hidden = _discarded(customer)
    live = h.generated(h.free_draft(customer, lines))
    # both on a member's behalf: an office user does not see them
    EInvoice.objects.filter(pk__in=[hidden.pk, live.pk]).update(source=EInvoice.SOURCE_MEMBER_SETTLEMENT,
                                                                series=EInvoiceSeries.objects.get(code="AS"))
    login(client, R.ROLE_OFFICE)
    body = {"source": "free", "customer_id": customer.id, "lines": lines}
    missing = post(client, URL, {**body, "replaces_id": 999999})
    for invoice in (hidden, live):
        refused = post(client, URL, {**body, "replaces_id": invoice.id})
        assert (refused.status_code, refused.json()) == (missing.status_code, missing.json()) == (
            400, {"detail": "Fattura da sostituire non trovata.", "code": "invalid_id", "field": "replaces_id"})
    assert not EInvoice.objects.filter(replaces=hidden).exists()
    login(client, R.ROLE_ADMIN)  # cooperative.settlement: it sees them
    assert post(client, URL, {**body, "replaces_id": live.id}).json()["code"] == "replaces_not_discarded"
    assert post(client, URL, {**body, "replaces_id": hidden.id}).status_code == 201


def test_a_replacement_draft_keeps_the_customer_of_the_invoice_it_replaces(client, mill):
    customer = h.company_customer()
    first = _discarded(customer)
    login(client, R.ROLE_OFFICE)
    lines = [{"description": "Molitura corretta", "unit_price": "10.40", "vat_rate": "4.00"}]
    created = post(client, URL, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": first.id}).json()
    other = h.company_customer(vat_number="02468135799", full_name="Altro Cliente S.r.l.")
    refused = patch(client, f"{URL}{created['id']}/", {"customer_id": other.id})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("field")) == (
        400, "replaces_customer_mismatch", "customer_id")
    assert EInvoice.objects.get(pk=created["id"]).customer_id == customer.id


@pytest.mark.django_db(transaction=True)
def test_two_drafts_made_together_never_replace_the_same_invoice(monkeypatch):
    from oilmill.services.einvoicing.common import EInvoiceError
    from oilmill.tests.lock_helpers import interleave

    h.reseed()
    h.configure_mill()
    customer = h.company_customer()
    first = _discarded(customer)
    body = {"source": "free", "customer_id": customer.id, "replaces_id": first.id,
            "lines": [{"description": "Molitura corretta", "unit_price": "10.40", "vat_rate": "4.00"}]}
    points = [(drafts, "_replaced")]
    result = interleave(monkeypatch, ("first", lambda: drafts.create(dict(body), actor=None), points),
                        ("second", lambda: drafts.create(dict(body), actor=None), points), refusals=(EInvoiceError,))
    assert result["errors"] == [], result
    assert (result["outcomes"], result["overlap"]) == ({"first": "ok", "second": "already_replaced"}, "follower_waiting")
    assert EInvoice.objects.filter(replaces=first).count() == 1


def test_a_draft_names_the_discarded_invoice_it_replaces(client, mill):
    customer = h.company_customer()
    first = _discarded(customer)
    lines = [{"description": "Molitura corretta", "unit_price": "10.40", "vat_rate": "4.00"}]
    login(client, R.ROLE_OFFICE)
    live = h.generated(h.free_draft(customer, lines))
    refused = post(client, URL, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": live.id})
    assert (refused.status_code, refused.json()["code"], refused.json()["field"]) == (409, "replaces_not_discarded",
                                                                                     "replaces_id")
    other = h.company_customer(vat_number="02468135799", full_name="Altro Cliente S.r.l.")
    refused = post(client, URL, {"source": "free", "customer_id": other.id, "lines": lines, "replaces_id": first.id})
    assert (refused.status_code, refused.json()["code"]) == (400, "replaces_customer_mismatch")
    created = post(client, URL, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": first.id})
    assert created.status_code == 201 and created.json()["replaces"]["id"] == first.id
    again = post(client, URL, {"source": "free", "customer_id": customer.id, "lines": lines, "replaces_id": first.id})
    assert (again.status_code, again.json()["code"], again.json()["einvoice_id"]) == (409, "already_replaced",
                                                                                     created.json()["id"])
    assert EInvoice.objects.filter(replaces=first).count() == 1


# --- permissions, list, series and code tables ---------------------------------------------------------


@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER])
def test_the_e_invoices_are_for_the_office(client, mill, role):
    customer = h.company_customer()
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}])
    login(client, role)
    assert client.get(URL).status_code == 403
    assert client.get(f"{URL}{draft.id}/").status_code == 403
    assert _draft_api(client, {"source": "free", "customer_id": customer.id, "lines": []}).status_code == 403
    assert post(client, f"{URL}{draft.id}/generate/", {}).status_code == 403
    assert client.get(f"{URL}series/").status_code == 403
    assert post(client, "/api/v1/rt-documents/", {}).status_code == 403


def test_anonymous_users_get_nothing(client, mill):
    assert client.get(URL).status_code in (401, 403)
    assert client.get(f"{URL}code-tables/").status_code in (401, 403)


def test_the_list_filters_and_the_reference_endpoints(office, mill):
    customer = h.company_customer()
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    draft = h.free_draft(customer, lines)
    einvoice = h.generated(h.free_draft(customer, lines))
    assert {row["id"] for row in office.get(f"{URL}?status=draft").json()["results"]} == {draft.id}
    assert {row["id"] for row in office.get(f"{URL}?status=generated,sent").json()["results"]} == {einvoice.id}
    assert office.get(f"{URL}?status=wrong").json()["code"] == "invalid_parameter"
    assert office.get(f"{URL}?customer_id={customer.id}").json()["count"] == 2
    assert office.get(f"{URL}?date_from=bad").json()["code"] == "invalid_date"
    series = office.get(f"{URL}series/").json()
    assert {row["code"] for row in series} >= {"A", "AF"}
    tables_today = office.get(f"{URL}code-tables/?date=2027-01-11").json()
    assert tables_today["schema_version"] == "1.2.4" and "RF21" in {row["code"] for row in tables_today["fiscal_regimes"]}
    before = office.get(f"{URL}code-tables/?date=2027-01-10").json()
    assert "RF21" not in {row["code"] for row in before["fiscal_regimes"]}
    assert {row["code"] for row in before["vat_natures"]} >= {"N1", "N2.2", "N4", "N6.9"}
    assert "N2" not in {row["code"] for row in before["vat_natures"]}


def test_a_free_draft_is_edited_until_it_is_generated(office, mill):
    customer = h.company_customer()
    other = h.company_customer(vat_number="02468135799")
    draft = h.free_draft(customer, [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}])
    response = patch(office, f"{URL}{draft.id}/", {
        "customer_id": other.id, "notes": "Consegna del 20/11", "payment_method": "MP05", "payment_due_date": "2026-12-31",
        "lines": [{"description": "Molitura", "quantity": "100", "unit_price": "0.2080", "vat_rate": "4.00"}],
    })
    assert response.status_code == 200, response.json()
    body = response.json()
    assert (body["customer_id"], body["total_amount"], body["payment_method"], body["notes"]) == (
        other.id, "20.80", "MP05", "Consegna del 20/11")
    assert patch(office, f"{URL}{draft.id}/", {"payment_method": "MP99"}).json()["code"] == "invalid_payment_method"
    assert patch(office, f"{URL}{draft.id}/", {"series": "AF"}).json()["code"] == "invalid_series"
    renamed = patch(office, f"{URL}{draft.id}/", {"descriptions": {"1": "Molitura olive"}})
    assert renamed.json()["lines"][0]["description"] == "Molitura olive"
    h.configure_mill(iban="IT60X0542811101000000123456")
    root = h.xml_of(h.generated(EInvoice.objects.get(pk=draft.id)))
    payment = "FatturaElettronicaBody/DatiPagamento/DettaglioPagamento"
    assert (h.find(root, f"{payment}/ModalitaPagamento"), h.find(root, f"{payment}/ImportoPagamento"),
            h.find(root, f"{payment}/IBAN"), h.find(root, f"{payment}/DataScadenzaPagamento")) == (
        "MP05", "20.80", "IT60X0542811101000000123456", "2026-12-31")
    assert "Consegna del 20/11" in h.findall(root, "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale")


def test_a_draft_of_partite_takes_no_free_lines(office, mill):
    draft = h.partita_draft([h.closed_partita(h.company_customer())])
    refused = patch(office, f"{URL}{draft.id}/", {"lines": []})
    assert refused.json()["code"] == "lines_not_editable"
    refreshed = post(office, f"{URL}{draft.id}/refresh/", {})
    assert refreshed.status_code == 200 and refreshed.json()["total_amount"] == "104.00"
    free = h.free_draft(h.company_customer(), [{"description": "X", "unit_price": "1.04", "vat_rate": "4.00"}])
    assert post(office, f"{URL}{free.id}/refresh/", {}).json()["code"] == "nothing_to_refresh"


def test_a_deferred_invoice_of_goods_names_its_ddt(office, mill):
    customer = h.company_customer()
    note = DeliveryNoteFactory(customer=customer)
    foreign = DeliveryNoteFactory(customer=CustomerFactory())
    lines = [{"description": "Sansa vergine", "quantity": "1000", "unit_price": "0.0500", "vat_rate": "10.00",
              "delivery_note_id": note.id}]
    refused = _draft_api(office, {"source": "free", "customer_id": customer.id, "document_type": "TD24",
                                  "lines": [{**lines[0], "delivery_note_id": foreign.id}]})
    assert refused.json()["code"] == "invalid_delivery_note"
    draft = h.free_draft(customer, lines, document_type="TD24")
    root = h.xml_of(h.generated(draft))
    assert (h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiDDT/NumeroDDT"),
            h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiDDT/DataDDT"),
            h.find(root, "FatturaElettronicaBody/DatiGenerali/DatiDDT/RiferimentoNumeroLinea")) == (
        f"{note.number}/{note.year}", note.issued_on.isoformat(), "1")


def test_the_policy_section_refuses_an_adapter_that_does_not_exist(admin):
    response = patch(admin, "/api/v1/admin-policy/einvoicing/", {"einvoice_adapter": "provider_x"})
    assert response.status_code == 400 and "einvoice_adapter" in response.json()["errors"]
    assert patch(admin, "/api/v1/admin-policy/einvoicing/", {"rt_adapter": "epson"}).status_code == 400
    assert patch(admin, "/api/v1/admin-policy/einvoicing/", {"einvoice_adapter": "manual_xml_v1"}).status_code == 200
    assert AdminPolicy.get_current().einvoice_adapter == "manual_xml_v1"


def test_the_numbering_counter_is_per_series_and_year(mill):
    customer = h.company_customer()
    einvoice = h.generated(h.free_draft(customer, [{"description": "X", "unit_price": "1.04", "vat_rate": "4.00"}]))
    year = einvoice.year
    assert numbering.allocate(issue.series_key(einvoice.series, year)) == 2  # the next number of A in that year
    assert numbering.allocate(issue.series_key(einvoice.series, year + 1)) == 1


# --- pure helpers --------------------------------------------------------------------------------------


def test_the_check_digits_and_the_latin_text():
    assert parties.vat_number_ok(h.MILL_VAT) and not parties.vat_number_ok("01234567890")
    assert parties.tax_code_ok(h.PERSON_CF) and not parties.tax_code_ok("RSSMRA80A01H501X")
    assert parties.tax_code_ok(h.MILL_VAT)  # a numeric tax code is checked like a VAT number
    assert parties.latin("L’olio “nuovo” – ok", 60) == "L'olio \"nuovo\" - ok"
    assert parties.latin("Łódź", 60) == "?ódz" and parties.basic_latin("Città", 10) == "Citta"


def test_the_structural_validator_refuses_what_the_schema_refuses(mill):
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "104.00",
                                                                  "vat_rate": "4.00"}]))
    content = bytes(einvoice.xml_file.content).decode("utf-8")
    assert schema.validate(content.encode(), "1.2.3") == []
    swapped = content.replace("<TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa>",
                              "<Divisa>EUR</Divisa><TipoDocumento>TD01</TipoDocumento>")
    assert swapped != content and schema.validate(swapped.encode(), "1.2.3")[0]["code"] == "xsd"
    missing = content.replace("<Divisa>EUR</Divisa>", "")
    assert any(error["path"].endswith("Divisa") for error in schema.validate(missing.encode(), "1.2.3"))
    wrong_vat = content.replace("<Imposta>4.00</Imposta>", "<Imposta>4.50</Imposta>")
    codes = {error["code"] for error in schema.validate(wrong_vat.encode(), "1.2.3")}
    assert "00421" in codes and "total_mismatch" in codes
    wrong_taxable = content.replace("<ImponibileImporto>100.00</ImponibileImporto>",
                                    "<ImponibileImporto>101.00</ImponibileImporto>")
    assert "00422" in {error["code"] for error in schema.validate(wrong_taxable.encode(), "1.2.3")}
    wrong_total = content.replace("<PrezzoTotale>100.00</PrezzoTotale>", "<PrezzoTotale>99.00</PrezzoTotale>")
    assert "00423" in {error["code"] for error in schema.validate(wrong_total.encode(), "1.2.3")}
    unknown = content.replace("<Divisa>EUR</Divisa>", "<Divisa>EUR</Divisa><Foo>1</Foo>")
    assert schema.validate(unknown.encode(), "1.2.3")[0]["code"] == "xsd"
    bomb = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>'
    assert schema.validate(bomb.encode(), "1.2.3")[0]["code"] == "xml"
    pec = content.replace("</CodiceDestinatario>", "</CodiceDestinatario><PECDestinatario>a@b.it</PECDestinatario>")
    assert "00426" in {error["code"] for error in schema.validate(pec.encode(), "1.2.3")}
    for error in schema.validate(wrong_vat.encode(), "1.2.3"):
        assert "Oleificio" not in error["message"] and h.COMPANY_VAT not in error["message"]


def test_the_customer_fatturapa_check_and_its_confirmation(client, mill):
    customer = h.company_customer(postal_code="")
    producer = h.producer(fiscal_regime_code="")
    login(client, R.ROLE_VIEWER)
    assert client.get(f"{URL}customers/{customer.id}/check/").status_code == 403
    login(client, R.ROLE_OFFICE)
    check = client.get(f"{URL}customers/{customer.id}/check/").json()
    assert (check["buyer"]["missing"], check["seller"], check["channel"]["recipient_code"], check["einvoice_checked_at"]) == (
        ["postal_code"], None, "M5UXCR1", None)
    assert client.get(f"{URL}customers/{producer.id}/check/").json()["seller"] == {"missing": ["fiscal_regime_code"]}
    assert client.get(f"{URL}customers/999999/check/").status_code == 404
    confirmed = post(client, f"{URL}customers/{customer.id}/check/", {})
    assert confirmed.status_code == 200 and confirmed.json()["einvoice_checked_at"]
    event = AuditEvent.objects.get(event_type="customer.einvoice_checked")
    assert event.payload["missing"] == ["postal_code"] and "Oleificio" not in str(event.payload)


def test_a_self_invoice_follows_the_compensation_rate_of_its_date(office, mill):
    from oilmill.tests.factories import RegulatoryThresholdFactory

    h.compensation("6.40")
    RegulatoryThresholdFactory(code="AGRI_COMPENSATION_OLIVE_OIL", value=D("7.00"), unit="PERCENT", period="operation",
                               valid_from=timezone.localdate())
    yesterday = timezone.localdate() - timedelta(days=1)
    draft, _warnings = drafts.create({"source": "self_invoice", "ticket_id": _molenda_partita(h.producer()).id,
                                      "issued_on": yesterday.isoformat()}, actor=None)
    assert draft.lines.get().vat_rate == D("6.40")
    updated = patch(office, f"{URL}{draft.id}/", {"issued_on": timezone.localdate().isoformat()})
    assert updated.status_code == 200 and updated.json()["lines"][0]["vat_rate"] == "7.00"
    assert patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"}).json()["code"] == "invalid_document_type"


def test_the_courtesy_copy_in_pdf(monkeypatch, client, mill):
    from oilmill.services import pdf

    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    customer = h.private_customer()
    draft = h.free_draft(customer, [{"description": f"Riga {n}", "unit_price": "10.40", "vat_rate": "4.00"}
                                    for n in range(30)])
    login(client, R.ROLE_VIEWER)
    assert client.get(f"{URL}{draft.id}/pdf/").status_code == 403
    login(client, R.ROLE_OFFICE)
    assert client.get(f"{URL}{draft.id}/pdf/").status_code == 404  # a draft has no copy
    einvoice = h.generated(draft)
    response = client.get(f"{URL}{einvoice.id}/pdf/")
    assert response.status_code == 200 and response["Content-Type"] == "application/pdf"
    assert response["Cache-Control"] == "no-store" and "copia-cortesia-A-1" in response["Content-Disposition"]
    document = response.content
    assert document.startswith(b"%PDF") and b"/Count 2" in document  # 30 lines: two pages
    assert b"Frantoio Prova S.r.l." in document and b"Mario Bianchi" in document and h.PERSON_CF.encode() in document
    event = AuditEvent.objects.get(event_type="einvoice.copy_printed")
    assert event.payload["number"] == 1 and "Mario" not in str(event.payload)


def test_the_allocation_of_the_taxable_adds_up():
    from oilmill.services.einvoicing import amounts

    shares = amounts.allocate(D("100.00"), [D("33.33"), D("33.33"), D("33.34")])
    assert sum(shares) == D("100.00") and len(shares) == 3
    assert amounts.scorporo(D("104.00"), D("4.00")) == (D("100.00"), D("4.00"))
    assert amounts.scorporo(D("10.00"), D("22.00")) == (D("8.20"), D("1.80"))
    for cents in range(1, 3000, 7):
        gross = D(cents) / 100
        taxable, vat = amounts.scorporo(gross, D("22.00"))
        assert taxable + vat == gross
        assert abs((taxable * D("0.22")).quantize(D("0.01")) - vat) <= D("0.01")


# --- the invoices on a member's behalf (series AS): only for cooperative.settlement -----------------------


class _Layer:
    def __init__(self, sent):
        self.sent = sent

    async def group_send(self, group, message):
        self.sent.append((group, message["payload"]))


def _member_invoice(*, generate=True):
    """An invoice in the series AS on a member's behalf (its source and series set on a free one)."""
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    einvoice = h.free_draft(h.company_customer(), lines)
    if generate:
        einvoice = h.generated(einvoice)
    EInvoice.objects.filter(pk=einvoice.pk).update(source=EInvoice.SOURCE_MEMBER_SETTLEMENT,
                                                   series=EInvoiceSeries.objects.get(code="AS"))
    return EInvoice.objects.get(pk=einvoice.pk)


def test_the_office_never_reads_the_invoices_on_a_members_behalf(client, mill):
    member = _member_invoice()
    other = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                             "vat_rate": "4.00"}]))
    login(client, R.ROLE_OFFICE)
    assert [row["id"] for row in client.get(URL).json()["results"]] == [other.id]
    assert client.get(URL, {"series": "AS"}).json()["count"] == 0
    assert client.get(URL, {"source": "member_settlement"}).json()["count"] == 0
    detail = client.get(f"{URL}{member.id}/")
    assert (detail.status_code, detail.json()["code"]) == (404, "not_found")
    transmission = member.transmissions.get()
    for path in ("xml/", "pdf/", "checks/", f"transmissions/{transmission.id}/xml/"):
        assert client.get(f"{URL}{member.id}/{path}").status_code == 404, path
    zipped = post(client, f"{URL}export-zip/", {"ids": [member.id]})
    assert (zipped.status_code, zipped.json()["code"]) == (400, "invalid_id")
    login(client, R.ROLE_ADMIN)
    assert sorted(row["id"] for row in client.get(URL).json()["results"]) == sorted([member.id, other.id])
    assert client.get(URL, {"series": "AS"}).json()["count"] == 1
    assert client.get(f"{URL}{member.id}/").status_code == 200
    assert client.get(f"{URL}{member.id}/xml/").status_code == 200
    assert post(client, f"{URL}export-zip/", {"ids": [member.id]}).status_code == 200


def test_a_members_invoice_outside_the_series_AS_stays_hidden_from_the_office(client, mill):
    member = _member_invoice()
    EInvoice.objects.filter(pk=member.pk).update(series=EInvoiceSeries.objects.get(code="AF"))
    login(client, R.ROLE_OFFICE)
    assert client.get(URL).json()["count"] == 0
    assert client.get(f"{URL}{member.id}/").status_code == 404
    assert client.get("/api/v1/fiscal-documents/").json()["count"] == 0
    detail = client.get(f"/api/v1/fiscal-documents/{member.fiscal_document_id}/")
    assert (detail.status_code, detail.json()["code"]) == (404, "not_found")
    login(client, R.ROLE_ADMIN)
    assert client.get(f"/api/v1/fiscal-documents/{member.fiscal_document_id}/").status_code == 200
    assert [row["id"] for row in client.get(URL).json()["results"]] == [member.id]


def test_the_office_never_acts_on_an_invoice_on_a_members_behalf(client, mill):
    member = _member_invoice()
    draft = _member_invoice(generate=False)
    login(client, R.ROLE_OFFICE)
    sent = post(client, f"{URL}{member.id}/mark-sent/", {})
    assert (sent.status_code, sent.json()["code"]) == (404, "not_found")
    assert EInvoice.objects.get(pk=member.id).status == EInvoice.STATUS_GENERATED
    assert patch(client, f"{URL}{draft.id}/", {"notes": "Nota"}).status_code == 404
    assert client.delete(f"{URL}{draft.id}/").status_code == 404
    assert post(client, f"{URL}{draft.id}/generate/", {}).status_code == 404
    assert EInvoice.objects.get(pk=draft.id).status == EInvoice.STATUS_DRAFT
    created = post(client, URL, {"source": "member_settlement", "supplier_payment_id": 1})
    assert created.status_code == 403
    assert not AuditEvent.objects.filter(event_type="einvoice.sent").exists()


def test_the_office_never_imports_the_receipt_of_an_invoice_on_a_members_behalf(client, mill):
    member = _member_invoice()
    content = h.receipt_xml("NS", member.file_name, errors=[("00404", "Fattura duplicata")])
    login(client, R.ROLE_OFFICE)
    upload = SimpleUploadedFile("NS.xml", content, content_type="application/xml")
    refused = client.post(f"{URL}receipts/", {"file": [upload]})
    assert (refused.status_code, refused.json()["code"]) == (404, "receipt_einvoice_not_found")
    assert EInvoice.objects.get(pk=member.id).status == EInvoice.STATUS_GENERATED
    login(client, R.ROLE_ADMIN)
    upload = SimpleUploadedFile("NS.xml", content, content_type="application/xml")
    assert client.post(f"{URL}receipts/", {"file": [upload]}).status_code == 201
    assert EInvoice.objects.get(pk=member.id).status == EInvoice.STATUS_REJECTED


def test_the_events_of_an_invoice_on_a_members_behalf_reach_only_its_holders(monkeypatch, mill,
                                                                              django_capture_on_commit_callbacks):
    from oilmill import realtime

    admin_user = UserFactory(role=R.ROLE_ADMIN)
    UserFactory(role=R.ROLE_OFFICE)
    member = _member_invoice()
    sent = []
    monkeypatch.setattr(realtime, "get_channel_layer", lambda: _Layer(sent))
    with django_capture_on_commit_callbacks(execute=True):
        h.import_kind(member, "NS", errors=[("00404", "Fattura duplicata")])
    assert sent == [(f"user-{admin_user.id}", {"event": "einvoice.updated", "id": member.id, "status": "rejected"})]


def _listed(client, url, params=None):
    with CaptureQueriesContext(connection) as queries:
        response = client.get(url, params or {})
    assert response.status_code == 200, response.content
    return len(queries), response.json()


def test_the_list_is_paged_as_every_list_and_its_queries_never_grow(client, mill, django_assert_max_num_queries):
    lines = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]
    h.generated(h.free_draft(h.company_customer(), lines))
    login(client, R.ROLE_OFFICE)
    one, body = _listed(client, URL)
    assert (set(body), body["count"], body["next"], body["previous"]) == ({"count", "next", "previous", "results"}, 1,
                                                                          None, None)
    for _ in range(4):
        h.generated(h.free_draft(h.company_customer(), lines))
    with django_assert_max_num_queries(one):
        _many, body = _listed(client, URL, {"page_size": 2})
    assert (body["count"], len(body["results"]), body["next"].endswith("page=2&page_size=2")) == (5, 2, True)

# --- the default date of a TD01 of partite and the change of type ---------------------------------------

CAUSALE = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Causale"
DATA = "FatturaElettronicaBody/DatiGenerali/DatiGeneraliDocumento/Data"
LINES = [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]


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


# --- a default date is computed again until the generation (docs/specs/limiti-novembre-pareri.md §4) -----


def _november(monkeypatch, office=None, *, other_customer=False, **header):
    """The series A going on from A/4 of 5/11; B1, the draft made on 12/11 of P1 (milled on 10/11, ``header``
    its header), and the draft of P2 (milled on 14/11) made on 14/11: ``(b1, p2)``, the clock on 14/11."""
    _now(monkeypatch, 2026, 11, 12, 10, 0, client=office)
    starts.set_series_start({"series": "A", "year": 2026, "last_number": 4, "last_date": "2026-11-05",
                             "reason": "Ultima fattura del vecchio programma"}, actor=None)
    customer = h.company_customer()
    b1 = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 10, 10, 0))], **header)
    _now(monkeypatch, 2026, 11, 14, 10, 0, client=office)
    if other_customer:
        customer = h.company_customer(vat_number="02468135799", full_name="Altro Cliente S.r.l.")
    p2 = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 14, 9, 0))])
    return b1, p2


def test_a_default_date_follows_an_invoice_of_the_series_numbered_after_the_draft(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    b1, p2 = _november(monkeypatch, office)
    assert (b1.issued_on, b1.issued_on_is_default) == (date(2026, 11, 10), True)
    assert (drafts.number_text(h.generated(p2)), p2.issued_on) == ("A/5", date(2026, 11, 14))
    _now(monkeypatch, 2026, 11, 15, 10, 0, client=office)
    # what the generation would do, before it: the draft keeps its date until then
    preview = office.get(f"{URL}{b1.id}/").json()
    assert (preview["issued_on"], preview["checks"]["errors"]) == ("2026-11-10", [])
    updated = {"code": "date_updated_at_generation", "severity": "info", "from": "2026-11-10", "to": "2026-11-14"}
    assert _by_code(preview["checks"]["warnings"], "date_updated_at_generation") == updated
    generated = post(office, f"{URL}{b1.id}/generate/", {})
    assert generated.status_code == 200, generated.json()
    body = generated.json()
    assert (body["number_text"], body["issued_on"]) == ("A/6", "2026-11-14")
    assert _by_code(body["warnings"], "date_updated_at_generation") == updated
    # its own date before the new one is not an earlier draft
    assert "earlier_draft_pending" not in _codes(preview["checks"]["warnings"]) + _codes(body["warnings"])
    assert _by_code(body["warnings"], "date_after_effettuazione") == {
        "code": "date_after_effettuazione", "severity": "info", "effettuazione": "2026-11-10", "previous_number": "A/5",
        "previous_date": "2026-11-14"}
    event = AuditEvent.objects.get(event_type="einvoice.generated", payload__einvoice_id=b1.id)
    assert {"date_updated_at_generation", "date_after_effettuazione"} <= set(event.payload["warnings"])
    assert (event.payload["issued_on"], event.payload["date_updated_at_generation"]) == (
        "2026-11-14", {"from": "2026-11-10", "to": "2026-11-14"})
    assert h.find(h.xml_of(EInvoice.objects.get(pk=b1.id)), DATA) == "2026-11-14"


def test_a_date_the_office_wrote_before_the_last_of_the_series_is_still_refused(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    written, p2 = _november(monkeypatch, office, issued_on="2026-11-10")
    assert written.issued_on_is_default is False
    # a default date the office writes again, even the same day, is the office's
    rewritten = h.partita_draft([h.closed_partita(written.customer, completed_at=h.aware(2026, 11, 10, 11, 0))])
    assert rewritten.issued_on_is_default is True
    answer = patch(office, f"{URL}{rewritten.id}/", {"issued_on": "2026-11-10"})
    assert answer.status_code == 200, answer.json()
    assert EInvoice.objects.get(pk=rewritten.id).issued_on_is_default is False
    h.generated(p2)  # A/5 of 14/11
    _now(monkeypatch, 2026, 11, 15, 10, 0, client=office)
    for draft in (written, rewritten):
        refused = post(office, f"{URL}{draft.id}/generate/", {})
        assert (refused.status_code, refused.json()["code"], refused.json()["previous_number"],
                refused.json()["previous_date"]) == (409, "date_before_previous", "A/5", "2026-11-14")
        einvoice = EInvoice.objects.get(pk=draft.id)
        assert (einvoice.status, einvoice.number, einvoice.issued_on) == ("draft", None, date(2026, 11, 10))
    assert Counter.objects.get(key="einvoice:A:2026").value == 5


def test_the_generation_points_out_the_earlier_drafts_of_its_series_and_year(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    b1, p2 = _november(monkeypatch, office)
    customer = b1.customer
    # not pointed out: another series (a TD24 of 9/11 in D), the same day, a draft with no date (the
    # generation's), the previous year's
    deferred = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 9, 10, 0))], document_type="TD24")
    assert (deferred.series.code, deferred.issued_on) == ("D", date(2026, 11, 9))
    same_day = h.free_draft(customer, LINES, issued_on="2026-11-14")
    h.free_draft(customer, LINES)
    EInvoice.objects.filter(pk=h.free_draft(customer, LINES, issued_on="2026-11-13").pk).update(issued_on=date(2025, 12, 30))
    pending = {"code": "earlier_draft_pending", "severity": "warning", "einvoice_id": b1.id, "issued_on": "2026-11-10"}
    assert [item for item in issue.checks(p2)["warnings"] if item["code"] == "earlier_draft_pending"] == [pending]
    generated = post(office, f"{URL}{p2.id}/generate/", {})
    assert generated.status_code == 200, generated.json()
    assert [item for item in generated.json()["warnings"] if item["code"] == "earlier_draft_pending"] == [pending]
    event = AuditEvent.objects.get(event_type="einvoice.generated", payload__einvoice_id=p2.id)
    assert "earlier_draft_pending" in event.payload["warnings"]
    # the numbered invoices (P2, then B1 of 14/11) are not drafts to point out any more
    _now(monkeypatch, 2026, 11, 15, 10, 0, client=office)
    h.generated(b1)
    later = h.free_draft(customer, LINES, issued_on="2026-11-15")
    assert [item["einvoice_id"] for item in issue.checks(later)["warnings"] if item["code"] == "earlier_draft_pending"] == [
        same_day.id]


def test_only_the_five_earliest_drafts_are_pointed_out(monkeypatch, mill):
    _now(monkeypatch, 2026, 11, 14, 10, 0)
    customer = h.company_customer()
    earlier = [h.free_draft(customer, LINES, issued_on=f"2026-11-{day:02d}") for day in (7, 2, 6, 3, 5, 4)]
    draft = h.free_draft(customer, LINES, issued_on="2026-11-10")
    pending = [(item["einvoice_id"], item["issued_on"]) for item in issue.checks(draft)["warnings"]
               if item["code"] == "earlier_draft_pending"]
    assert pending == [(row.id, row.issued_on.isoformat()) for row in sorted(earlier, key=lambda row: row.issued_on)[:5]]


def test_a_refresh_moves_a_default_date_to_a_new_payment_and_keeps_the_offices(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 11, 12, 10, 0, client=office)
    customer = h.company_customer()
    ticket, credit = collected_partita(customer, completed_at=h.aware(2026, 11, 10, 10, 0))
    pricing.close(ticket, None)
    credit.refresh_from_db()
    draft = h.partita_draft([ticket])
    assert (draft.issued_on, draft.issued_on_is_default) == (date(2026, 11, 10), True)
    _now(monkeypatch, 2026, 11, 13, 10, 0, client=office)
    credits.record_payment({
        "customer_id": customer.id, "amount": str(credit.amount_due), "method": "pos", "auto_allocate": False,
        "received_on": "2026-11-13", "allocations": [{"credit_id": credit.id, "amount": str(credit.amount_due)}],
        "document_pending_reason": "Fattura elettronica da emettere"}, actor=None)
    refreshed = post(office, f"{URL}{draft.id}/refresh/", {})
    assert refreshed.status_code == 200, refreshed.json()
    assert refreshed.json()["issued_on"] == "2026-11-13"
    assert EInvoice.objects.get(pk=draft.id).issued_on_is_default is True
    # the office's date: a refresh keeps it
    assert patch(office, f"{URL}{draft.id}/", {"issued_on": "2026-11-12"}).status_code == 200
    again = post(office, f"{URL}{draft.id}/refresh/", {})
    assert (again.status_code, again.json()["issued_on"]) == (200, "2026-11-12")


def test_a_deferred_invoice_keeps_its_default_date_in_the_month_of_its_operations(monkeypatch, client, mill):
    office = login(client, R.ROLE_OFFICE)
    _now(monkeypatch, 2026, 11, 30, 10, 0, client=office)
    customer = h.company_customer()
    draft = h.partita_draft([h.closed_partita(customer, completed_at=h.aware(2026, 11, 25, 10, 0))], document_type="TD24")
    assert (draft.series.code, draft.issued_on, draft.issued_on_is_default) == ("D", date(2026, 11, 25), True)
    _now(monkeypatch, 2026, 12, 3, 10, 0, client=office)
    h.generated(h.free_draft(customer, LINES, issued_on="2026-12-02"))  # A/1, another series
    generated = post(office, f"{URL}{draft.id}/generate/", {})
    assert generated.status_code == 200, generated.json()
    assert (generated.json()["number_text"], generated.json()["issued_on"]) == ("D/1", "2026-11-25")
    assert "date_updated_at_generation" not in _codes(generated.json()["warnings"])


@pytest.mark.django_db(transaction=True)
def test_a_default_date_follows_an_invoice_numbered_while_its_generation_waits_for_the_series(monkeypatch):
    """Two customers: B1's generation reads the series before P2's commits, then waits for its
    counter; under it B1's date follows A/5 (without the second reading: 409 date_before_previous)."""
    from oilmill.services.einvoicing.common import EInvoiceError
    from oilmill.tests.lock_helpers import interleave

    h.reseed()
    h.configure_mill()
    b1, p2 = _november(monkeypatch, other_customer=True)
    _now(monkeypatch, 2026, 11, 15, 10, 0)
    points = [(numbering, "allocate")]
    result = interleave(monkeypatch, ("p2", lambda: issue.generate(p2.id, actor=None), points),
                        ("b1", lambda: issue.generate(b1.id, actor=None), points), refusals=(EInvoiceError,))
    assert result["errors"] == [], result
    assert (result["outcomes"], result["overlap"]) == ({"p2": "ok", "b1": "ok"}, "follower_waiting")
    numbered = {row.id: (drafts.number_text(row), row.issued_on) for row in EInvoice.objects.filter(pk__in=[b1.id, p2.id])}
    assert numbered == {p2.id: ("A/5", date(2026, 11, 14)), b1.id: ("A/6", date(2026, 11, 14))}
    event = AuditEvent.objects.get(event_type="einvoice.generated", payload__einvoice_id=b1.id)
    assert event.payload["date_updated_at_generation"] == {"from": "2026-11-10", "to": "2026-11-14"}
    assert {"date_updated_at_generation", "date_after_effettuazione"} <= set(event.payload["warnings"])


# --- a change of the type keeps what the office chose ---------------------------------------------------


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
    assert EInvoice.objects.get(pk=draft.id).issued_on_is_default is True
    # a draft of before the flag, its date at the previous type's default: the new type's default follows
    EInvoice.objects.filter(pk=draft.id).update(issued_on_is_default=False)
    patch(office, f"{URL}{draft.id}/", {"document_type": "TD24"})
    assert EInvoice.objects.filter(pk=draft.id).values_list("issued_on", "issued_on_is_default").get() == (
        date(2026, 11, 25), True)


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
    assert EInvoice.objects.get(pk=deferred.id).issued_on_is_default is False  # kept: no default of its own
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
