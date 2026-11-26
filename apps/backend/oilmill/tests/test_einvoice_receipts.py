"""WG-F, the SdI receipts and the life of an e-invoice (docs/specs/parere-ondata-g.md §3.4, §3.10 F-10,
F-11): the manual sending, RC, MC, NS, the correction sent again with the same number and date, the
refused files."""

import hashlib
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, EInvoice, EInvoiceReceipt, OilSettlement, ProtectedFile, UserProfile
from oilmill.services import credits
from oilmill.services.einvoicing import adapter, issue, receipts
from oilmill.tests import einvoice_helpers as h
from oilmill.tests.credit_helpers import login, post

D = Decimal
R = UserProfile
URL = "/api/v1/einvoices/"
pytestmark = pytest.mark.django_db


@pytest.fixture
def office(client):
    h.configure_mill()
    return login(client, R.ROLE_OFFICE)


def _delivered_partita(customer):
    ticket = h.closed_partita(customer)
    OilSettlement.objects.create(ticket=ticket, payment_mode="cash", amount_total=D("104.00"), amount_due_cash=D("104.00"))
    return ticket


def _upload(client, content, name="IT01234567897_00001_RC_001.xml", **extra):
    return client.post(f"{URL}receipts/", {"file": h.upload(content, name), **extra})


def test_the_manual_adapter_is_registered_and_never_transmits():
    manual = adapter("manual_xml_v1")
    assert manual is not None and manual.transmits is False and adapter() is not None
    assert manual.fetch_receipts() == [] and manual.submit(None)["transmitted"] is False
    assert adapter("provider_x") is None


def test_f11_a_delivery_receipt_certifies_the_partita(office):
    customer = h.company_customer()
    ticket = _delivered_partita(customer)
    einvoice = h.generated(h.partita_draft([ticket]))
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("0.00")
    sent = post(office, f"{URL}{einvoice.id}/mark-sent/", {"sdi_id": "4410325"})
    assert (sent.status_code, sent.json()["status"], sent.json()["sdi_id"]) == (200, "sent", "4410325")
    assert post(office, f"{URL}{einvoice.id}/mark-sent/", {}).json()["code"] == "not_generated"
    einvoice.refresh_from_db()
    content = h.receipt_xml("RC", einvoice.file_name, hash_value=einvoice.transmissions.get().sha256)
    response = _upload(office, content)
    assert response.status_code == 201, response.json()
    (result,) = response.json()["results"]
    assert (result["ok"], result["receipt"]["kind"], result["einvoice"]["status"]) == (True, "RC", "delivered")
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("104.00")
    einvoice.refresh_from_db()
    assert einvoice.fiscal_document.certifies
    receipt = EInvoiceReceipt.objects.get(einvoice=einvoice)
    assert (receipt.file.kind, receipt.sha256, receipt.transmission_id) == (
        ProtectedFile.KIND_SDI_RECEIPT, hashlib.sha256(content).hexdigest(), einvoice.transmissions.get().id)
    event = AuditEvent.objects.get(event_type="einvoice.receipt_imported")
    assert (event.payload["kind"], event.payload["status_before"], event.payload["status"]) == ("RC", "sent", "delivered")
    assert "Cliente" not in str(event.payload)  # the receipt's Destinatario/Descrizione never in the audit
    downloaded = office.get(f"{URL}{einvoice.id}/receipts/{receipt.id}/file/")
    assert downloaded.status_code == 200 and downloaded["Cache-Control"] == "no-store" and downloaded.content == content
    duplicate = _upload(office, content)
    assert (duplicate.status_code, duplicate.json()["code"]) == (409, "receipt_duplicate")
    conflict = _upload(office, h.receipt_xml("NS", einvoice.file_name, sdi_id="1", errors=[("00305", "x")]))
    assert (conflict.status_code, conflict.json()["code"]) == (409, "receipt_state_conflict")


def test_f11_a_failed_delivery_is_issued_and_asks_the_copy(office):
    customer = h.company_customer()
    ticket = _delivered_partita(customer)
    einvoice = h.generated(h.partita_draft([ticket]))
    _receipt, updated, warnings = h.import_kind(einvoice, "MC")
    assert updated.status == "issued_not_delivered" and {warning["code"] for warning in warnings} == {"courtesy_copy_required"}
    assert updated.sent_at is not None  # a receipt implies the sending
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("104.00")
    detail = office.get(f"{URL}{einvoice.id}/").json()
    assert detail["courtesy_copy_required"] is True and "courtesy_copy" in detail["actions"]
    assert [row["kind"] for row in detail["receipts"]] == ["MC"]


def test_f10_a_rejection_is_corrected_and_sent_again_with_the_same_number(monkeypatch, office):
    customer = h.company_customer(vat_number="12345678900")  # a wrong check digit: the SdI rejects it
    ticket = _delivered_partita(customer)
    einvoice = h.generated(h.partita_draft([ticket]))
    first_name, first_number, first_date = einvoice.file_name, einvoice.number, einvoice.issued_on
    _receipt, rejected, _warnings = h.import_kind(einvoice, "NS", errors=[("00305", "IdFiscaleIVA non valido")])
    assert rejected.status == "rejected" and rejected.rejected_at is not None
    receipt = EInvoiceReceipt.objects.get(einvoice=einvoice)
    assert receipt.errors[0]["code"] == "00305"
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("0.00")  # not issued: no certification
    assert issue.courtesy_copy_required(rejected) is False
    detail = office.get(f"{URL}{einvoice.id}/").json()
    assert {"regenerate", "discard"} <= set(detail["actions"])
    assert {warning["code"] for warning in detail["checks"]["warnings"]} >= {"vat_number_checksum"}
    customer.vat_number = h.COMPANY_VAT
    customer.save()
    again = post(office, f"{URL}{einvoice.id}/regenerate/", {})
    assert again.status_code == 200, again.json()
    body = again.json()
    assert (body["status"], body["number"], body["issued_on"], body["file_name"] != first_name) == (
        "generated", first_number, first_date.isoformat(), True)
    assert [row["current"] for row in body["transmissions"]] == [False, True]
    assert post(office, f"{URL}{einvoice.id}/regenerate/", {}).json()["code"] == "not_rejected"
    # a late receipt of the first file is kept, without changing the state
    late = h.receipt_xml("NS", first_name, sdi_id="777", errors=[("00305", "x")])
    _late_receipt, unchanged, warnings = issue.import_receipt(late, filename="NS.xml", actor=None)
    assert unchanged.status == "generated" and warnings[0]["code"] == "receipt_for_previous_file"
    _receipt, delivered, _warnings = h.import_kind(EInvoice.objects.get(pk=einvoice.id), "RC", sdi_id="4410400")
    assert delivered.status == "delivered" and delivered.number == first_number
    assert credits.certification([ticket.id])[ticket.id]["certified"] == D("104.00")


def test_a_resend_after_five_days_warns(monkeypatch, office):
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    h.import_kind(einvoice, "NS", errors=[("00311", "Codice destinatario non valido")])
    later = timezone.now() + timedelta(days=6)
    monkeypatch.setattr(timezone, "now", lambda: later)
    office.force_login(office.user)
    response = post(office, f"{URL}{einvoice.id}/regenerate/", {})
    assert response.status_code == 200
    assert {warning["code"]: warning for warning in response.json()["warnings"]}["resend_after_5_days"]["days"] == 6


def test_the_refused_receipt_files(office):
    einvoice = h.generated(h.free_draft(h.company_customer(), [{"description": "Molitura", "unit_price": "10.40",
                                                                  "vat_rate": "4.00"}]))
    cases = [
        (h.receipt_xml("NE", einvoice.file_name), 400, "receipt_kind_not_supported"),
        (h.receipt_xml("DT", einvoice.file_name), 400, "receipt_kind_not_supported"),
        (b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>', 400, "receipt_invalid"),
        (b"not xml", 400, "receipt_invalid"),
        (b'<?xml version="1.0"?><RicevutaConsegna><NomeFile>a.xml</NomeFile></RicevutaConsegna>', 400, "receipt_invalid"),
        (h.receipt_xml("RC", "IT99999999999_ZZZZZ.xml"), 404, "receipt_einvoice_not_found"),
        (h.receipt_xml("RC", einvoice.file_name, hash_value="0" * 64), 400, "receipt_hash_mismatch"),
    ]
    for content, status_code, code in cases:
        response = _upload(office, content)
        assert (response.status_code, response.json()["code"]) == (status_code, code), code
    assert office.post(f"{URL}receipts/", {}).json()["code"] == "file_required"
    other = h.generated(h.free_draft(h.company_customer(vat_number="02468135799"),
                                     [{"description": "Molitura", "unit_price": "10.40", "vat_rate": "4.00"}]))
    mismatch = _upload(office, h.receipt_xml("RC", einvoice.file_name), einvoice_id=str(other.id))
    assert mismatch.json()["code"] == "receipt_mismatch"
    assert not EInvoiceReceipt.objects.exists() and EInvoice.objects.get(pk=einvoice.id).status == "generated"


def test_several_receipts_in_one_upload(office):
    customer = h.company_customer()
    first = h.generated(h.free_draft(customer, [{"description": "A", "unit_price": "10.40", "vat_rate": "4.00"}]))
    second = h.generated(h.free_draft(customer, [{"description": "B", "unit_price": "10.40", "vat_rate": "4.00"}]))
    files = [h.upload(h.receipt_xml("RC", first.file_name), "a.xml"), h.upload(h.receipt_xml("NE", second.file_name), "b.xml")]
    response = office.post(f"{URL}receipts/", {"file": files})
    assert response.status_code == 201
    assert [result["ok"] for result in response.json()["results"]] == [True, False]
    assert response.json()["results"][1]["error"]["code"] == "receipt_kind_not_supported"
    assert response.json()["imported"] == 1


@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER])
def test_the_receipts_are_imported_by_the_office(client, role):
    login(client, role)
    assert _upload(client, b"x").status_code == 403


def test_the_parser_reads_codes_and_dates_only():
    content = h.receipt_xml("NS", "IT01234567897_0000A.xml", sdi_id="123", errors=[("00305", "IdFiscaleIVA"), ("00311", "x")])
    parsed = receipts.parse(content)
    assert (parsed["kind"], parsed["sdi_id"], parsed["file_name"]) == ("NS", "123", "IT01234567897_0000A.xml")
    assert [error["code"] for error in parsed["errors"]] == ["00305", "00311"]
    assert parsed["received_at"] is not None
