"""Reconciliation per partita: open items, closing, the delivery block, the view per partita, the
nightly scan and privacy (WP-PAG+ADM-5, docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.6:
ADM5-P07…ADM5-P10, ADM5-P12)."""

import json
from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime
from oilmill.models import AdminPolicy, AppConfiguration, AuditEvent, OilCorrection, ReconciliationItem
from oilmill.services import reconciliation
from oilmill.tests.credit_helpers import D, R, collected_partita, completed_partita, login, patch, pay, post
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    FiscalDocumentFactory,
    OilCorrectionFactory,
    PaymentFactory,
    ReconciliationItemFactory,
)

pytestmark = pytest.mark.django_db

REASON = "Registratore guasto, scontrino da emettere"
CLOSE_REASON = "Scontrino emesso a mano, verificato in cassa"


def _without_document(client, customer, amount="27.00"):
    response = pay(client, customer, amount, document_pending_reason=REASON)
    assert response.status_code == 201
    return response.json()


def _open(code="PAYMENT_WITHOUT_DOCUMENT"):
    return ReconciliationItem.objects.filter(code=code, status="open")


# --- ADM5-P07: closing ----------------------------------------------------------------------------


def _unmatched_document(customer):
    """A document of 30 days ago that nothing pays nor links: ``DOCUMENT_UNMATCHED``."""
    document = FiscalDocumentFactory(customer=customer, kind="invoice", amount=D("100.00"),
                                     issued_on=timezone.localdate() - timedelta(days=30))
    reconciliation.refresh(document=document)
    return document


def test_p07_closing_follows_the_policy_and_needs_a_reason(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    document = _unmatched_document(customer)
    (item,) = _open("DOCUMENT_UNMATCHED")
    url = f"/api/v1/reconciliation/items/{item.id}/close/"
    assert post(office, url, {"reason": CLOSE_REASON}).status_code == 403

    admin = login(client, R.ROLE_ADMIN)
    missing = post(admin, url, {"reason": "breve"})
    assert (missing.status_code, missing.json()["code"]) == (400, "close_reason_required")
    closed = post(admin, url, {"reason": CLOSE_REASON})
    assert closed.status_code == 200
    assert (closed.json()["status"], closed.json()["close_reason"], closed.json()["actions"]) == ("closed", CLOSE_REASON, [])
    event = AuditEvent.objects.get(event_type="reconciliation.item_closed")
    assert event.actor == admin.user
    assert event.payload == {"item_id": item.id, "code": "DOCUMENT_UNMATCHED", "subject_key": f"document:{document.id}",
                             "reason": CLOSE_REASON}
    again = post(admin, url, {"reason": CLOSE_REASON})
    assert (again.status_code, again.json()["code"]) == (409, "item_not_open")

    reconciliation.scan()
    reconciliation.scan()
    assert not _open("DOCUMENT_UNMATCHED").exists()  # a closed item is never reopened by a scan
    other = _unmatched_document(customer)
    (new,) = _open("DOCUMENT_UNMATCHED")
    assert new.subject_key == f"document:{other.id}"


def test_p07_with_the_staff_policy_the_office_closes(client):
    AdminPolicyFactory(reconciliation_close_roles="staff")
    office = login(client, R.ROLE_OFFICE)
    _unmatched_document(CustomerFactory())
    (item,) = _open("DOCUMENT_UNMATCHED")
    listed = office.get("/api/v1/reconciliation/items/").json()
    assert listed["can_close"] is True and "close" in listed["results"][0]["actions"]
    assert post(office, f"/api/v1/reconciliation/items/{item.id}/close/", {"reason": CLOSE_REASON}).status_code == 200


def test_a_payment_without_a_document_stays_open_until_it_is_resolved(client):
    admin = login(client, R.ROLE_ADMIN)
    payment = _without_document(admin, CustomerFactory())
    (item,) = _open()
    refused = post(admin, f"/api/v1/reconciliation/items/{item.id}/close/", {"reason": CLOSE_REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "item_not_closable")
    item.refresh_from_db()
    assert (item.status, item.close_reason) == ("open", "")
    assert not AuditEvent.objects.filter(event_type="reconciliation.item_closed").exists()
    # an item closed by hand before the rule is opened again by the next scan while the cause stays
    ReconciliationItem.objects.filter(pk=item.pk).update(status="closed", close_reason=CLOSE_REASON)
    reconciliation.scan()
    (reopened,) = _open()
    assert reopened.id != item.id and reopened.subject_key == f"payment:{payment['id']}"


def test_the_actions_of_an_item_depend_on_the_role(client):
    office = login(client, R.ROLE_OFFICE)
    _without_document(office, CustomerFactory())
    (row,) = office.get("/api/v1/reconciliation/items/").json()["results"]
    assert row["actions"] == ["link_document", "create_document"]
    assert row["payment"]["amount"] == "27.00" and row["customer"]["id"] is not None
    admin = login(client, R.ROLE_ADMIN)
    (row,) = admin.get("/api/v1/reconciliation/items/").json()["results"]
    assert row["actions"] == ["link_document", "create_document", "void_payment"]


def test_the_items_list_filters(client):
    office = login(client, R.ROLE_OFFICE)
    first, second = CustomerFactory(), CustomerFactory()
    _without_document(office, first)
    _without_document(office, second)
    old = _open().get(customer=first)
    ReconciliationItem.objects.filter(pk=old.pk).update(detected_at=timezone.now() - timedelta(days=5))
    count = lambda query: office.get(f"/api/v1/reconciliation/items/?{query}").json()["count"]  # noqa: E731
    assert count("") == 2
    assert count(f"customer_id={first.id}") == 1
    assert count("older_than_days=3") == 1
    assert count("code=DOCUMENT_UNMATCHED") == 0
    assert count("status=resolved") == 0
    assert count("status=all") == 2
    assert office.get("/api/v1/reconciliation/items/?status=nope").json()["code"] == "invalid_parameter"
    assert reconciliation.count_open(older_than_days=3) == 1


# --- ADM5-P08: the delivery block ------------------------------------------------------------------


def test_p08_only_block_delivery_items_block_the_customers_delivery(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    ticket = completed_partita(customer)
    _without_document(office, customer)
    assert reconciliation.delivery_blockers(ticket) == []

    admin = login(client, R.ROLE_ADMIN)
    saved = patch(admin, "/api/v1/admin-policy/credits/", {"reconciliation_item_policies": {"PAYMENT_WITHOUT_DOCUMENT": "block_delivery"}})
    assert saved.status_code == 200
    assert saved.json()["reconciliation_item_policies"]["PAYMENT_WITHOUT_DOCUMENT"] == "block_delivery"
    (item,) = _open()
    assert item.severity == "block"  # the open items follow the new policy
    assert reconciliation.delivery_blockers(ticket) == [{"id": item.id, "code": "PAYMENT_WITHOUT_DOCUMENT"}]
    assert reconciliation.delivery_blockers(completed_partita()) == []  # another customer
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.payload["section"] == "credits" and event.actor == admin.user


@pytest.mark.parametrize("body", [
    {"reconciliation_item_policies": {"PAYMENT_WITHOUT_DOCUMENT": "block_sian"}},
    {"reconciliation_item_policies": {"NOT_A_CODE": "warn"}},
    {"reconciliation_item_policies": ["warn"]},
    {"self_use_policy": "block"},  # a field of another section
    {"payment_document_policy": "never"},
    {"payment_terms_b2b_days": 90},  # beyond the law without an agreement
    {"cash_split_window_days": 0},
    {"member_due_rule": "days", "member_payment_terms_days": None},
])
def test_p08_an_invalid_policy_is_refused(client, body):
    admin = login(client, R.ROLE_ADMIN)
    response = patch(admin, "/api/v1/admin-policy/credits/", body)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_policy" and response.json()["errors"]
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()


def test_the_policy_is_read_by_the_staff_and_lists_every_code(client):
    office = login(client, R.ROLE_OFFICE)
    body = office.get("/api/v1/admin-policy/credits/").json()
    assert body["payment_document_policy"] == "require" and body["reconciliation_close_roles"] == "admins"
    assert set(body["reconciliation_item_policies"]) == set(reconciliation.CODES)
    assert set(body["reconciliation_item_policies"].values()) == {"warn"}


# --- ADM5-P09: the view per partita ----------------------------------------------------------------


def test_p09_a_row_with_olives_oil_due_paid_and_certified(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory(customer_number="F2REC01")
    ticket, credit = collected_partita(customer)
    pay(office, customer, "100.00")  # with its commercial document
    _without_document(office, customer, "28.52")

    body = office.get("/api/v1/reconciliation/partite/").json()
    assert body["sian_available"] is True and body["count"] == 1  # wave F: the SIAN register (ADM-4)
    (row,) = body["results"]
    assert row["ticket_id"] == ticket.id and row["customer"]["customer_number"] == "F2REC01"
    assert (row["olives_kg"], row["oil_kg"], row["oil_corrected"]) == ("1523.46", "150.00", False)
    assert (row["sian"]["available"], row["sian"]["status"], row["sian"]["draft_kg"]) == (True, "draft", "150.00")
    assert (row["amount_due"], row["amount_estimated"], row["paid"], row["certified"]) == ("228.52", True, "128.52", "100.00")
    assert [(item["code"], item["severity"]) for item in row["items"]] == [("PAYMENT_WITHOUT_DOCUMENT", "warning")]
    assert credit.id == row["credit_id"]

    assert office.get("/api/v1/reconciliation/partite/?with_items=1").json()["count"] == 1
    assert office.get("/api/v1/reconciliation/partite/?code=DOCUMENT_UNMATCHED").json()["count"] == 0
    assert office.get("/api/v1/reconciliation/partite/?q=REC01").json()["count"] == 1
    assert office.get("/api/v1/reconciliation/partite/?q=nessuno").json()["count"] == 0


def test_p09_an_estimate_without_a_credit_and_the_corrected_oil(client):
    office = login(client, R.ROLE_OFFICE)
    config = AppConfiguration.get_current()
    config.non_member_price_per_kg = D("0.15")
    config.save()
    correction = OilCorrectionFactory(status=OilCorrection.STATUS_APPLIED)
    ticket = correction.batch.ticket
    (row,) = office.get("/api/v1/reconciliation/partite/").json()["results"]
    assert row["ticket_id"] == ticket.id and row["oil_corrected"] is True
    assert (row["credit_id"], row["amount_estimated"], row["paid"], row["certified"]) == (None, True, "0.00", "0.00")
    assert row["amount_due"] == "37.50"  # 250 kg at the configured 0.15 €/kg


def test_the_reconciliation_lists_have_the_standard_pagination(client):
    office = login(client, R.ROLE_OFFICE)
    for _ in range(3):
        collected_partita()
        _unmatched_document(CustomerFactory())
    partite = office.get("/api/v1/reconciliation/partite/", {"page_size": 2}).json()
    assert sorted(partite) == ["campaign", "campaigns", "count", "next", "previous", "results", "sian_available"]
    assert (partite["count"], len(partite["results"]), partite["previous"]) == (3, 2, None)
    assert partite["next"] == "http://testserver/api/v1/reconciliation/partite/?page=2&page_size=2"
    items = office.get("/api/v1/reconciliation/items/", {"page": 2, "page_size": 2, "code": "DOCUMENT_UNMATCHED"}).json()
    assert sorted(items) == ["can_close", "count", "next", "previous", "results", "sian_available"]
    assert (items["count"], len(items["results"]), items["next"]) == (3, 1, None)


def test_p09_the_same_queries_with_1_and_20_partite(client):
    office = login(client, R.ROLE_OFFICE)

    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get("/api/v1/reconciliation/partite/?page_size=50").status_code == 200
        return len(captured)

    customer = CustomerFactory()
    collected_partita(customer)
    one = queries()
    for index in range(19):
        if index % 2:
            _ticket, _credit = collected_partita(CustomerFactory())
            _without_document(office, _ticket.customer, "5.00")
        else:
            completed_partita()
    assert office.get("/api/v1/reconciliation/partite/?page_size=50").json()["count"] == 20
    assert queries() == one


def test_p09_the_export_is_audited_without_personal_data(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory(customer_number="F2REC02", full_name="Maria Bianchi")
    collected_partita(customer)
    response = office.get("/api/v1/reconciliation/partite/export.csv")
    assert response.status_code == 200 and response["Cache-Control"] == "no-store"
    assert "Bianchi" not in response["Content-Disposition"]
    text = response.content.decode("utf-8-sig")
    assert text.splitlines()[0].startswith("Partita;Campagna;Cliente")
    assert "F2REC02" in text and "228,52" in text
    event = AuditEvent.objects.get(event_type="reconciliation.exported")
    assert "Bianchi" not in json.dumps(event.payload) and event.payload["rows"] == 1


# --- ADM5-P10: the scan -----------------------------------------------------------------------------


def test_p10_two_scans_create_no_duplicates():
    customer = CustomerFactory()
    PaymentFactory(customer=customer)  # without a document, never refreshed
    FiscalDocumentFactory(customer=customer, issued_on=timezone.localdate() - timedelta(days=30))
    first = reconciliation.scan()
    assert (first["opened"], first["open"]) == (2, 2)
    second = reconciliation.scan()
    assert (second["opened"], second["resolved"], second["open"]) == (0, 0, 2)
    assert ReconciliationItem.objects.count() == 2
    assert reconciliation.nightly_scan.apply().get() is None
    assert ReconciliationItem.objects.count() == 2


def test_p10_a_scan_resolves_what_is_no_longer_true(client):
    payment = PaymentFactory()
    item = ReconciliationItemFactory(payment=payment)
    payment.fiscal_document = FiscalDocumentFactory(customer=payment.customer)
    payment.save(update_fields=["fiscal_document"])
    counts = reconciliation.scan()
    item.refresh_from_db()
    assert item.status == "resolved" and counts["resolved"] == 1


def test_p10_the_immediate_scan_is_for_the_admins(client):
    office = login(client, R.ROLE_OFFICE)
    assert post(office, "/api/v1/reconciliation/scan/").status_code == 403
    admin = login(client, R.ROLE_ADMIN)
    PaymentFactory()
    response = post(admin, "/api/v1/reconciliation/scan/")
    assert response.status_code == 202 and response.json()["opened"] == 1
    assert response.json()["sian_available"] is True  # wave F: the SIAN register (ADM-4)


# --- ADM5-P12: privacy ------------------------------------------------------------------------------


SECRETS = ("Giuseppe", "Verdi", "VRDGPP80A01A662X", "3331234567", "via Garibaldi")


def _personal(customer):
    customer.first_name, customer.last_name, customer.full_name = "Giuseppe", "Verdi", "Giuseppe Verdi"
    customer.tax_code, customer.mobile, customer.address = "VRDGPP80A01A662X", "3331234567", "via Garibaldi 3"
    customer.save()
    return customer


def test_p12_audit_events_and_items_hold_ids_amounts_and_codes_only(client, monkeypatch):
    published = []
    monkeypatch.setattr(realtime, "publish_after_commit", lambda groups, payload, push=False: published.append((groups, payload)))
    office = login(client, R.ROLE_OFFICE)
    office_user = office.user  # the same client logs in as an admin below
    customer = _personal(CustomerFactory())
    _ticket, credit = collected_partita(customer)
    payment = _without_document(office, customer)
    post(office, f"/api/v1/payments/{payment['id']}/fiscal-document/", {"fiscal_document": {
        "kind": "commercial", "number": "0012-0700", "issued_on": timezone.localdate().isoformat()}})
    admin = login(client, R.ROLE_ADMIN)
    post(admin, f"/api/v1/payments/{payment['id']}/void/", {"void_kind": "entry_error", "reason": "Incasso registrato due volte"})

    events = AuditEvent.objects.filter(event_type__regex=r"^(payment|credit|fiscal_document|reconciliation)\.")
    assert {"payment.recorded", "payment.allocated", "payment.document_linked", "payment.voided", "credit.opened",
            "fiscal_document.created", "fiscal_document.linked", "reconciliation.item_opened",
            "reconciliation.item_resolved"} <= set(events.values_list("event_type", flat=True))
    text = json.dumps([[event.payload, event.before, event.after] for event in events])
    items = json.dumps(list(ReconciliationItem.objects.values_list("details", flat=True)))
    sockets = json.dumps(published)
    for secret in SECRETS:
        assert secret not in text and secret not in items and secret not in sockets
    # the SIAN draft of the partita's milling (wave F, ADM-4) has its own event, with ids only
    staff = [payload for groups, payload in published if groups == "staff" and not payload["event"].startswith("sian.")]
    assert {payload["event"] for payload in staff} == {"payment.recorded", "payment.updated", "payment.voided", "credit.updated",
                                                       "reconciliation.updated"}
    for payload in staff:
        assert set(payload) <= {"event", "id", "customer_id", "item_ids", "actor_id"}
    assert {"event": "credit.updated", "id": credit.id} in staff
    # the office events carry who did it (the author's own toast and push are skipped)
    recorded = next(payload for payload in staff if payload["event"] == "payment.recorded")
    assert recorded["actor_id"] == office_user.id


def test_p12_the_public_endpoints_carry_no_credit(client):
    customer = _personal(CustomerFactory())
    collected_partita(customer)
    PaymentFactory(customer=customer)
    body = client.get("/api/v1/public-queue/")
    assert body.status_code == 200
    text = json.dumps(body.json())
    for key in ("customer_credit", "residual", "payment", "fiscal_document", "amount_due", "reconciliation"):
        assert key not in text


def test_p12_the_block_policy_never_touches_the_sian(client):
    """No policy ties the SIAN to fiscal documents (or the other way round): the only values are
    warn and block_delivery, and the model has no such field."""
    assert AdminPolicy.RECONCILIATION_ITEM_POLICIES == ("warn", "block_delivery")
    admin = login(client, R.ROLE_ADMIN)
    response = patch(admin, "/api/v1/admin-policy/credits/", {"reconciliation_item_policies": {"MILLING_WITHOUT_SIAN": "block_payment"}})
    assert response.status_code == 400
    assert not any("sian" in field for field in AdminPolicy.SECTIONS["credits"])
