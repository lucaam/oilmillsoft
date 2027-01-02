"""WG-F, the commercial documents of the cash register through the RT abstraction (docs/specs/
parere-ondata-g.md §3.6, F-17): the manual adapter records what the till issued, the split by payment,
the voids and returns that name their original, the comparison with the POS payments."""

from decimal import Decimal

import pytest

from oilmill.models import AuditEvent, FiscalDocument, ReconciliationItem, UserProfile
from oilmill.services import reconciliation
from oilmill.services.einvoicing import rt
from oilmill.tests.credit_helpers import login, pay, post
from oilmill.tests.factories import AdminPolicyFactory, CustomerFactory

D = Decimal
R = UserProfile
URL = "/api/v1/rt-documents/"
pytestmark = pytest.mark.django_db


def _sale(**extra):
    return {"rt_serial": "99MEY123456", "number": "0042-0007", "amount_cash": "30.00", "amount_electronic": "20.00", **extra}


def test_the_manual_adapter_is_the_default():
    assert isinstance(rt.rt_adapter(), rt.ManualRtAdapter) and rt.rt_adapter("epson") is None
    with pytest.raises(NotImplementedError):
        rt.RtAdapter().record({}, actor=None)


def test_f17_a_sale_of_30_cash_and_20_pos_is_compared_with_the_pos(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    cash = pay(office, customer, "30.00", document_pending_reason="Documento commerciale da registrare").json()["id"]
    pos = pay(office, customer, "20.00", method="pos", document_pending_reason="Documento commerciale da registrare").json()
    response = post(office, URL, _sale(customer_id=customer.id, payment_ids=[cash, pos["id"]],
                                       vat_breakdown=[{"vat_rate": "4.00", "taxable": "48.08", "vat": "1.92"}]))
    assert response.status_code == 201, response.json()
    body = response.json()
    assert (body["kind"], body["rt_document_kind"], body["amount"], body["amount_cash"], body["amount_electronic"],
            body["amount_not_collected"], body["rt_serial"]) == (
        "commercial", "sale", "50.00", "30.00", "20.00", "0.00", "99MEY123456")
    document = FiscalDocument.objects.get(pk=body["id"])
    assert document.vat_breakdown == [{"vat_rate": "4.00", "nature": "", "taxable": "48.08", "vat": "1.92"}]
    assert not ReconciliationItem.objects.filter(code="RT_POS_MISMATCH", status="open").exists()
    assert not ReconciliationItem.objects.filter(code="PAYMENT_WITHOUT_DOCUMENT", status="open").exists()
    event = AuditEvent.objects.get(event_type="rt_document.recorded")
    assert (event.payload["amount_electronic"], event.payload["payment_ids"]) == ("20.00", [cash, pos["id"]])
    assert customer.full_name not in str(event.payload)


def test_the_document_cites_the_customer_it_locked_and_an_unknown_customer_is_a_400(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    unknown = post(office, URL, _sale(customer_id=999999))
    assert (unknown.status_code, unknown.json()["code"], unknown.json()["field"]) == (400, "invalid_customer", "customer_id")
    assert not FiscalDocument.objects.exists()
    created = post(office, URL, _sale(customer_id=customer.id))
    assert created.status_code == 201, created.json()
    assert FiscalDocument.objects.get(pk=created.json()["id"]).customer_id == customer.id


def test_an_electronic_part_without_its_pos_payment_is_a_high_point(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    cash = pay(office, customer, "50.00", document_pending_reason="Documento commerciale da registrare").json()["id"]
    response = post(office, URL, _sale(customer_id=customer.id, payment_ids=[cash]))
    assert response.status_code == 201
    item = ReconciliationItem.objects.get(code="RT_POS_MISMATCH", status="open")
    assert (item.severity, item.details["amount_electronic"], item.details["pos_payments"], item.details["difference"]) == (
        "high", "20.00", "0.00", "20.00")
    assert reconciliation.ACTIONS["RT_POS_MISMATCH"] == ("open_document", "close")


def test_a_void_names_its_original_voids_it_and_is_for_the_administrators(client):
    office = login(client, R.ROLE_OFFICE)
    original = post(office, URL, _sale()).json()
    refused = post(office, URL, _sale(number="0042-0008", rt_document_kind="void", rt_original_id=original["id"]))
    assert refused.status_code == 403  # a void or a return: ADMINS
    admin = login(client, R.ROLE_ADMIN)
    assert post(admin, URL, _sale(number="0042-0008", rt_document_kind="void")).json()["code"] == "rt_original_required"
    wrong = post(admin, URL, _sale(number="0042-0008", rt_document_kind="void", rt_original_id=original["id"],
                                   amount_cash="10.00", amount_electronic=None))
    assert (wrong.status_code, wrong.json()["code"]) == (400, "void_amount_mismatch")
    void = post(admin, URL, _sale(number="0042-0008", rt_document_kind="void", rt_original_id=original["id"]))
    assert void.status_code == 201, void.json()
    assert void.json()["rt_original_id"] == original["id"]
    voided = FiscalDocument.objects.get(pk=original["id"])
    assert (voided.void_kind, voided.corrective_number) == ("fiscal_cancellation", "0042-0008")
    again = post(admin, URL, _sale(number="0042-0009", rt_document_kind="void", rt_original_id=original["id"]))
    assert again.json()["code"] == "document_voided"


def test_partial_returns_until_the_original_is_used_up(client):
    admin = login(client, R.ROLE_ADMIN)
    original = post(admin, URL, _sale()).json()
    partial = post(admin, URL, _sale(number="0043-0001", rt_document_kind="return", rt_original_id=original["id"],
                                     amount_cash="10.00", amount_electronic=None))
    assert partial.status_code == 201 and partial.json()["warnings"][0]["code"] == "partial_return"
    too_much = post(admin, URL, _sale(number="0043-0002", rt_document_kind="return", rt_original_id=original["id"],
                                      amount_cash="45.00", amount_electronic=None))
    assert (too_much.json()["code"], too_much.json()["available"]) == ("return_exceeds_original", "40.00")
    rest = post(admin, URL, _sale(number="0043-0003", rt_document_kind="return", rt_original_id=original["id"],
                                  amount_cash="40.00", amount_electronic=None))
    assert rest.status_code == 201 and rest.json()["warnings"] == []
    assert FiscalDocument.objects.get(pk=original["id"]).voided_at is not None
    # a return or a void never documents a payment, nor is unmatched
    reconciliation.scan()
    assert not ReconciliationItem.objects.filter(code="DOCUMENT_UNMATCHED", document_id=rest.json()["id"]).exists()


def test_the_validation_of_a_commercial_document(client):
    office = login(client, R.ROLE_OFFICE)
    cases = [
        ({"rt_serial": ""}, "rt_serial_required"),
        ({"number": "42-7"}, "invalid_rt_number"),
        ({"amount_cash": "0", "amount_electronic": "0"}, "amount_required"),
        ({"amount_cash": "-1.00"}, "invalid_amount"),
        ({"amount_cash": "1.001"}, "invalid_amount"),
        ({"issued_on": "2999-01-01"}, "date_in_future"),
        ({"rt_document_kind": "refund"}, "invalid_rt_document_kind"),
        ({"vat_breakdown": [{"vat_rate": "4.00", "taxable": "40.00", "vat": "1.60"}]}, "vat_breakdown_mismatch"),
        ({"vat_breakdown": [{"vat_rate": "0", "taxable": "50.00", "vat": "0"}]}, "invalid_vat_breakdown"),
        ({"credits": "x"}, "invalid_links"),
    ]
    for change, code in cases:
        response = post(office, URL, _sale(**change))
        assert (response.status_code, response.json()["code"]) == (400, code), change
    assert post(office, URL, _sale()).status_code == 201
    duplicate = post(office, URL, _sale())
    assert (duplicate.status_code, duplicate.json()["code"]) == (409, "document_duplicate")


def test_the_rt_adapter_of_the_policy_is_required(client):
    AdminPolicyFactory(rt_adapter="missing")
    office = login(client, R.ROLE_OFFICE)
    response = post(office, URL, _sale())
    assert (response.status_code, response.json()["code"]) == (409, "adapter_missing")
