"""Review of wave E, package D2 "fiscal and reminders" (docs/specs/amministrazione-revisione-ondata-e.md):
B2 (no payment in oil: test_payments), C1 certification of the whole delivery, C2 VAT of the price
list and gross amounts, C3 "other" documents, C4 voids with their fiscal counterpart, C5 the
certification delay, C6 POS severity, C7 the special agricultural regime, D1 reminders opt-out
and cash, D2 the portal's gross amounts.

The partita of the molenda tests is the one of the F6 criteria (adm2_helpers): 275.00 kg of a
non-member at 0.20 €/kg (55.00 €) plus two 5 L tins (8.00 €), 63.00 € in all; the list's
molenda at 9.00 €/kg covers the milling line (55.00 €, 6.11 kg) and the tins are paid in cash.
"""

import csv
import importlib
import io
import threading
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.db import close_old_connections, connection
from django.db.migrations.executor import MigrationExecutor
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Customer,
    CustomerCampaignProfile,
    CustomerNotification,
    FiscalDocument,
    FiscalDocumentCredit,
    NotificationTemplate,
    OilSettlement,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PriceList,
    PriceListItem,
    QueueTicket,
    ReconciliationItem,
    RegulatoryThreshold,
)
from oilmill.services import compliance, credits, notices, pricing, reconciliation, thresholds
from oilmill.tests import adm2_helpers
from oilmill.tests.credit_helpers import (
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
)
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    FiscalDocumentFactory,
    PaymentFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
TEMPLATE_TEXTS = importlib.import_module("oilmill.migrations.0078_fiscal_review_reminder_templates")

PAYMENT_WITHOUT_DOCUMENT = reconciliation.PAYMENT_WITHOUT_DOCUMENT
MILLING_NOT_CERTIFIED = reconciliation.MILLING_NOT_CERTIFIED


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


def _admin():
    return login(Client(), R.ROLE_ADMIN)


def _items(code, status="open"):
    return ReconciliationItem.objects.filter(code=code, status=status)


def _producer(**fields):
    customer = CustomerFactory(**fields)
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=CustomerCampaignProfile.FASCICOLO_PRESENT)
    return customer


def _molenda_delivery(client, *, customer=None, covered=("auto-0",), tins="2"):
    """The partita of the module doc delivered with the molenda on ``covered`` (the milling
    line by default) into a tank of the mill: ``(ticket, settlement)``."""
    listed = adm2_helpers.price_list(mode=PriceList.MOLENDA_VALUE)
    ticket, _batch = adm2_helpers.milled(customer=customer or _producer())
    if tins:
        pricing.add_line(ticket, listed.items.get(code="LAT5").id, tins, actor=None)
    mill_tank = adm2_helpers.tank(code="M1")
    response = post(client, f"/api/v1/queue-tickets/{ticket.id}/delivery/",
                    {"payment_mode": "oil", "covered_line_ids": list(covered), "tank_id": mill_tank.id})
    assert response.status_code == 201, response.content
    ticket.refresh_from_db()
    return ticket, OilSettlement.objects.get(ticket=ticket)


def _backdate_delivery(settlement, days=2):
    OilSettlement.objects.filter(pk=settlement.pk).update(delivered_at=timezone.now() - timedelta(days=days))


# --- C1: the amount to certify is the whole delivery ----------------------------------------------


def test_c1_the_molenda_value_is_part_of_the_amount_to_certify(office):
    ticket, settlement = _molenda_delivery(office)
    assert (str(settlement.amount_total), str(settlement.amount_settled_in_oil), str(settlement.amount_due_cash)) == (
        "63.00", "55.00", "8.00")
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert str(credit.amount_due) == "8.00"  # only the cash is owed

    state = credits.certification([ticket.id])[ticket.id]
    assert {key: str(state[key]) for key in ("amount_to_certify", "oil_value", "certified", "due", "missing")} == {
        "amount_to_certify": "63.00", "oil_value": "55.00", "certified": "0.00", "due": "55.00", "missing": "55.00",
    }
    # the day of the delivery the office still records its document: nothing open yet
    reconciliation.refresh(ticket=ticket)
    assert not _items(MILLING_NOT_CERTIFIED).exists()

    # from the day after (grace 1, the default) the molenda's value not certified is an open point
    _backdate_delivery(settlement, days=1)
    reconciliation.refresh(ticket=ticket)
    (item,) = _items(MILLING_NOT_CERTIFIED)
    assert (item.subject_key, item.ticket_id, item.customer_id) == (f"ticket:{ticket.id}", ticket.id, ticket.customer_id)
    assert item.details == {"ticket_id": ticket.id, "amount_to_certify": "63.00", "oil_value": "55.00",
                            "certified": "0.00", "missing": "55.00"}

    # the scontrino of the whole delivery, recorded with the cash payment, certifies the molenda too
    paid = pay(office, ticket.customer, "8.00", allocations=allocation(credit, "8.00"),
               fiscal_document=commercial(amount="63.00"))
    assert paid.status_code == 201, paid.content
    (link,) = FiscalDocumentCredit.objects.filter(ticket=ticket)
    assert (str(link.amount), link.credit_id) == ("63.00", credit.id)
    item.refresh_from_db()
    assert item.status == "resolved"
    assert not _items(PAYMENT_WITHOUT_DOCUMENT).exists()
    linked = AuditEvent.objects.filter(event_type="fiscal_document.linked").order_by("id")
    assert [event.payload.get("cause") for event in linked] == [None, "molenda_value"]
    assert [event.payload["amount"] for event in linked] == ["8.00", "55.00"]


def test_c1_a_document_of_the_cash_only_leaves_the_molenda_to_certify(office):
    ticket, settlement = _molenda_delivery(office)
    _backdate_delivery(settlement)
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert pay(office, ticket.customer, "8.00", allocations=allocation(credit, "8.00")).status_code == 201
    (item,) = _items(MILLING_NOT_CERTIFIED)
    assert (item.details["certified"], item.details["missing"]) == ("8.00", "55.00")

    # a second document (an invoice of the molenda's value) linked to the partita resolves it
    document = post(office, "/api/v1/fiscal-documents/", {
        "kind": "invoice", "number": "FT 2026/0099", "issued_on": timezone.localdate().isoformat(), "amount": "55.00",
        "customer_id": ticket.customer_id,
    }).json()
    linked = post(office, f"/api/v1/fiscal-documents/{document['id']}/credits/", {"ticket_id": ticket.id, "amount": "55.00"})
    assert linked.status_code == 201, linked.content
    assert linked.json()["credits"][0]["ticket_id"] == ticket.id
    item.refresh_from_db()
    assert item.status == "resolved"


def test_c1_a_partita_paid_only_with_the_molenda_links_its_document_without_a_credit(office):
    ticket, settlement = _molenda_delivery(office, tins=None)
    assert str(settlement.amount_due_cash) == "0.00"
    assert not PartitaCredit.objects.filter(ticket=ticket).exists()
    _backdate_delivery(settlement)
    reconciliation.refresh(ticket=ticket)
    (item,) = _items(MILLING_NOT_CERTIFIED)
    assert item.details["missing"] == "55.00"

    created = post(office, "/api/v1/fiscal-documents/", {
        **commercial(), "amount": "55.00", "customer_id": ticket.customer_id,
        "credits": [{"ticket_id": ticket.id, "amount": "55.00"}],
    })
    assert created.status_code == 201, created.content
    (link,) = created.json()["credits"]
    assert (link["credit_id"], link["ticket_id"], link["queue_number"], link["credit_status"]) == (
        None, ticket.id, ticket.queue_number, None)
    item.refresh_from_db()
    assert item.status == "resolved"

    rows = office.get("/api/v1/reconciliation/partite/").json()["results"]
    (row,) = [row for row in rows if row["ticket_id"] == ticket.id]
    assert (row["amount_due"], row["amount_estimated"], row["amount_to_certify"], row["oil_value"], row["certified"]) == (
        "0.00", False, "55.00", "55.00", "55.00")
    assert (row["vat_included"], row["prices_include_vat"], row["certification_missing"]) == (True, True, "0.00")

    # unlinking it reopens the point (a new one: the old one stays resolved)
    document_id = created.json()["id"]
    unlinked = office.delete(f"/api/v1/fiscal-documents/{document_id}/credits/{link['link_id']}/")
    assert unlinked.status_code == 200
    assert _items(MILLING_NOT_CERTIFIED).count() == 1 and _items(MILLING_NOT_CERTIFIED, "resolved").count() == 1


def test_c1_a_partita_without_delivery_nor_credit_has_nothing_to_certify(office):
    ticket, _batch = adm2_helpers.milled(customer=_producer())
    document = FiscalDocumentFactory(customer=ticket.customer, amount=D("10.00"))
    refused = post(office, f"/api/v1/fiscal-documents/{document.id}/credits/", {"ticket_id": ticket.id, "amount": "10.00"})
    assert (refused.status_code, refused.json()["code"], refused.json()["ticket_id"]) == (400, "nothing_to_certify", ticket.id)
    both = post(office, f"/api/v1/fiscal-documents/{document.id}/credits/",
                {"ticket_id": ticket.id, "credit_id": 1, "amount": "10.00"})
    assert (both.status_code, both.json()["code"]) == (400, "invalid_allocation")
    assert not FiscalDocumentCredit.objects.exists()


def test_c1_a_ticket_link_and_its_credit_link_are_the_same_partita(office):
    customer = CustomerFactory()
    ticket, credit = collected_partita(customer)
    document = FiscalDocumentFactory(customer=customer, amount=D("228.52"))
    first = post(office, f"/api/v1/fiscal-documents/{document.id}/credits/", {"credit_id": credit.id, "amount": "100.00"})
    assert first.status_code == 201
    again = post(office, f"/api/v1/fiscal-documents/{document.id}/credits/", {"ticket_id": ticket.id, "amount": "10.00"})
    assert (again.status_code, again.json()["code"]) == (409, "link_exists")
    link = FiscalDocumentCredit.objects.get()
    assert (link.ticket_id, link.credit_id) == (ticket.id, credit.id)  # a credit link names its partita


def test_c1_the_scan_opens_and_is_idempotent_and_reads_no_sian(office, monkeypatch):
    from oilmill.services import reconciliation_sian

    # the SIAN side off (wave F made it available): the fiscal detectors alone must not read it
    monkeypatch.setattr(reconciliation_sian, "AVAILABLE", False)
    monkeypatch.setattr(reconciliation_sian, "detect", lambda tickets: [])
    ticket, settlement = _molenda_delivery(office, tins=None)
    _backdate_delivery(settlement, days=3)
    monkeypatch.setattr(reconciliation_sian, "detect", lambda tickets: pytest.fail("the fiscal scan read the SIAN"))
    counts = reconciliation.scan()
    assert counts["opened"] == 1
    assert reconciliation.scan()["opened"] == 0
    assert _items(MILLING_NOT_CERTIFIED).count() == 1


def test_c1_the_grace_days_follow_the_policy(office):
    AdminPolicyFactory(milling_certification_grace_days=5)
    ticket, settlement = _molenda_delivery(office, tins=None)
    _backdate_delivery(settlement, days=4)
    reconciliation.refresh(ticket=ticket)
    assert not _items(MILLING_NOT_CERTIFIED).exists()
    _backdate_delivery(settlement, days=5)
    reconciliation.refresh(ticket=ticket)
    assert _items(MILLING_NOT_CERTIFIED).count() == 1


def test_c1_with_no_grace_the_point_opens_at_the_delivery(office):
    AdminPolicyFactory(milling_certification_grace_days=0)
    ticket, _settlement = _molenda_delivery(office, tins=None)
    (item,) = _items(MILLING_NOT_CERTIFIED)
    assert (item.ticket_id, item.details["missing"]) == (ticket.id, "55.00")
    rows = office.get("/api/v1/reconciliation/items/", {"code": MILLING_NOT_CERTIFIED}).json()["results"]
    assert [(row["ticket"]["id"], row["actions"]) for row in rows] == [(ticket.id, ["link_partita_document"])]


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_c1_the_0076_backfill_names_the_partita_of_every_credit_link():
    """Migration 0076 (data): a link of before 0075 (a credit only) gets its partita; the reverse
    refuses while a link without a credit exists (0075's reverse makes ``credit`` NOT NULL)."""
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        apps = _migrate("0075_fiscal_review_schema")
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0076", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )
        ticket = apps.get_model("oilmill", "QueueTicket").objects.create(
            customer_id=customer.pk, campaign_id=campaign.pk, queue_number=76, position=76, status="collected",
            olives_kg=D("300.00"),
        )
        credit = apps.get_model("oilmill", "PartitaCredit").objects.create(
            ticket_id=ticket.pk, customer_id=customer.pk, campaign_id=campaign.pk, amount_due=D("55.00"),
        )
        document = apps.get_model("oilmill", "FiscalDocument").objects.create(
            kind="commercial", number="0012-0076", issued_on=date(2026, 11, 14), amount=D("55.00"), customer_id=customer.pk,
        )
        link = apps.get_model("oilmill", "FiscalDocumentCredit").objects.create(
            document_id=document.pk, credit_id=credit.pk, amount=D("55.00"))
        assert link.ticket_id is None

        # the models of the schema at 0076: the current ones have columns of later migrations (wave G)
        apps = _migrate("0076_fiscal_review_link_tickets")
        links = apps.get_model("oilmill", "FiscalDocumentCredit").objects
        assert links.get(pk=link.pk).ticket_id == ticket.pk

        other = apps.get_model("oilmill", "FiscalDocument").objects.create(
            kind="commercial", number="0012-0077", issued_on=date(2026, 11, 14), amount=D("1.00"), customer_id=customer.pk)
        links.create(document_id=other.pk, ticket_id=ticket.pk, credit=None, amount=D("1.00"))
        with pytest.raises(RuntimeError, match="without a credit"):
            _migrate("0075_fiscal_review_schema")
        links.filter(credit__isnull=True).delete()
        apps = _migrate("0075_fiscal_review_schema")
        assert not RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 reversed
        # a template still holding the text of 0067 (a transactional test before may have flushed it)
        _channel, _language, old_text, new_text = TEMPLATE_TEXTS.TEXTS[1]
        template, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="sms", language="it", defaults={"body": old_text})
        edited, _ = apps.get_model("oilmill", "NotificationTemplate").objects.update_or_create(
            event="payment_reminder", channel="email", language="en", defaults={"body": "Testo modificato in contanti"})
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema
    assert RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).exists()  # 0077 seeded again
    assert NotificationTemplate.objects.get(pk=template.pk).body == new_text  # 0078: the text of 0067 updated
    assert NotificationTemplate.objects.get(pk=edited.pk).body == "Testo modificato in contanti"  # an edited one left alone


# --- C2: the VAT of the price list; gross amounts --------------------------------------------------


def test_c2_by_default_the_prices_include_vat_and_the_numbers_do_not_change(office):
    customer = CustomerFactory()
    ticket, credit = collected_partita(customer)
    assert str(credit.amount_due) == "228.52"  # 150.00 + 78.52, as before the review
    summary = pricing.summary(ticket)
    assert (summary["total"], summary["total_gross"], summary["prices_include_vat"]) == ("228.52", "228.52", True)
    assert summary["vat_total"] == "8.79"  # 4 % included: 150.00 → 5.77, 78.52 → 3.02
    assert [(line["vat_rate"], line["vat_included"], line["amount_gross"]) for line in summary["lines"]] == [
        ("4.00", True, "228.52")]


def test_c2_prices_without_vat_make_gross_credits(office):
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    customer = CustomerFactory()
    ticket, credit = collected_partita(customer)
    assert str(credit.amount_due) == "237.66"  # 228.52 + 4 % (9.14)
    summary = pricing.summary(ticket)
    assert (summary["total"], summary["total_gross"], summary["vat_total"], summary["prices_include_vat"]) == (
        "228.52", "237.66", "9.14", False)

    # a payment of the gross settles it: gross against gross
    paid = pay(office, customer, "237.66", allocations=allocation(credit, "237.66"))
    assert paid.status_code == 201
    credit.refresh_from_db()
    assert credit.status == PartitaCredit.STATUS_SETTLED


def test_c2_an_item_rate_wins_over_the_default_and_the_closing_freezes_it(office):
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    listed = adm2_helpers.price_list()
    PriceListItem.objects.filter(price_list=listed, code="LAT5").update(vat_rate=D("22.00"))
    ticket, _batch = adm2_helpers.milled(customer=_producer())
    pricing.add_line(ticket, listed.items.get(code="LAT5").id, "2", actor=None)
    summary = pricing.summary(ticket)
    assert [(line["amount"], line["vat_rate"], line["amount_gross"]) for line in summary["lines"]] == [
        ("55.00", "4.00", "57.20"), ("8.00", "22.00", "9.76")]
    assert (summary["total_gross"], summary["vat_total"]) == ("66.96", "3.96")

    pricing.close(ticket, office.user)
    assert list(PartitaCharge.objects.filter(ticket=ticket).order_by("-is_automatic", "id").values_list(
        "vat_rate", "vat_included")) == [(D("4.00"), False), (D("22.00"), False)]
    # a later policy, item or threshold never changes a closed partita
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_INCLUDED)
    PriceListItem.objects.filter(price_list=listed, code="LAT5").update(vat_rate=D("10.00"))
    assert pricing.summary(QueueTicket.objects.get(pk=ticket.pk))["total_gross"] == "66.96"
    pricing.reopen(ticket, office.user)
    reopened = pricing.summary(QueueTicket.objects.get(pk=ticket.pk))
    assert (reopened["total_gross"], reopened["prices_include_vat"]) == ("63.00", True)
    assert PartitaCharge.objects.filter(ticket=ticket, vat_included__isnull=False).count() == 0


@pytest.mark.parametrize(("mode", "expected"), [
    # prices without VAT: the gross of the lines, the oil part the covered milling (55.00 + 4 %)
    (AdminPolicy.VAT_EXCLUDED, (False, "65.52", "57.20", "8.32")),
    # prices with VAT: the list amounts themselves (the numbers of before review C2)
    (AdminPolicy.VAT_INCLUDED, (True, "63.00", "55.00", "8.00")),
])
def test_c2_the_delivery_preview_says_what_the_customer_pays_gross(office, mode, expected):
    AdminPolicyFactory(price_list_vat_mode=mode)
    listed = adm2_helpers.price_list(mode=PriceList.MOLENDA_VALUE)
    ticket, _batch = adm2_helpers.milled(customer=_producer())
    pricing.add_line(ticket, listed.items.get(code="LAT5").id, "2", actor=None)
    mill_tank = adm2_helpers.tank(code="M1")
    preview = office.get(f"/api/v1/queue-tickets/{ticket.id}/delivery/preview/",
                         {"payment": "oil", "covered": "auto-0", "tank_id": mill_tank.id}).json()
    assert (preview["total"], preview["amount_settled_in_oil"], preview["amount_due_cash"]) == ("63.00", "55.00", "8.00")
    assert (preview["prices_include_vat"], preview["total_gross"], preview["amount_settled_in_oil_gross"],
            preview["amount_due_cash_gross"]) == expected
    assert [line["amount_gross"] for line in preview["lines"]] == (["57.20", "8.32"] if not expected[0] else ["55.00", "8.00"])
    # the preview's gross is the delivery's own (the credit and the certification read it)
    response = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/",
                    {"payment_mode": "oil", "covered_line_ids": ["auto-0"], "tank_id": mill_tank.id})
    assert response.status_code == 201, response.content
    amounts = credits.delivery_amounts(OilSettlement.objects.get(ticket=ticket))
    assert (str(amounts["total"]), str(amounts["oil"]), str(amounts["cash"])) == expected[1:]


def test_c2_without_a_rate_the_preview_says_the_gross_is_unknown_instead_of_guessing_it(office):
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    adm2_helpers.price_list(mode=PriceList.MOLENDA_VALUE)
    ticket, _batch = adm2_helpers.milled(customer=_producer())
    RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).delete()
    answer = office.get(f"/api/v1/queue-tickets/{ticket.id}/delivery/preview/", {"payment": "cash"})
    assert answer.status_code == 200, answer.content
    body = answer.json()
    assert (body["amount_due_cash"], body["lines"][0]["vat_rate"], body["lines"][0]["amount_gross"]) == ("55.00", None, None)
    assert (body["prices_include_vat"], body["total_gross"], body["amount_due_cash_gross"]) == (False, None, None)


def test_c2_the_gross_of_a_plan_is_unknown_when_a_line_has_none():
    from oilmill.services import molenda

    plan = {"payment_mode": "oil", "total": D("63.00"), "amount_settled_in_oil": D("55.00"), "amount_due_cash": D("8.00"),
            "lines": [{"vat_included": False, "amount_gross": "57.20", "covered": True},
                      {"vat_included": False, "amount_gross": None, "covered": False}]}
    assert molenda.gross_of_plan(plan) == {"prices_include_vat": False, "total_gross": None,
                                           "amount_settled_in_oil_gross": D("57.20"), "amount_due_cash_gross": None}
    plan["payment_mode"] = "cash"
    plan["lines"][1]["amount_gross"] = "8.32"
    assert molenda.gross_of_plan(plan)["amount_due_cash_gross"] == D("65.52")  # all in cash


def test_c2_the_delivery_credit_is_the_gross_of_the_cash_lines(office):
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    ticket, settlement = _molenda_delivery(office)
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert str(credit.amount_due) == "8.32"  # the tins, 8.00 + 4 %
    amounts = credits.delivery_amounts(settlement)
    assert {key: str(value) for key, value in amounts.items()} == {"total": "65.52", "oil": "57.20", "cash": "8.32"}
    state = credits.certification([ticket.id])[ticket.id]
    assert (str(state["amount_to_certify"]), str(state["oil_value"])) == ("65.52", "57.20")


def test_c2_without_a_default_rate_a_gross_amount_is_never_guessed(office):
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).delete()
    ticket = adm2_helpers.milled(customer=CustomerFactory())[0]
    assert pricing.summary(ticket)["total_gross"] is None
    with pytest.raises(credits.CreditError) as refused:
        credits.on_collected(ticket, actor=None)
    assert (refused.value.status, refused.value.code, refused.value.extra["threshold"]) == (
        409, "threshold_missing", "DEFAULT_VAT_RATE")


def test_c2_the_policy_section_and_its_validation(client):
    admin = login(client, R.ROLE_ADMIN)
    body = admin.get("/api/v1/admin-policy/credits/").json()
    assert (body["price_list_vat_mode"], body["milling_certification_grace_days"]) == ("included", 1)
    assert body["default_vat_rate"]["value"] == "4.00" and "633/72" in body["default_vat_rate"]["source_title"]
    assert MILLING_NOT_CERTIFIED in body["item_codes"]

    bad = patch(admin, "/api/v1/admin-policy/credits/", {"price_list_vat_mode": "half", "milling_certification_grace_days": -1})
    assert (bad.status_code, bad.json()["code"]) == (400, "invalid_policy")
    assert set(bad.json()["errors"]) == {"price_list_vat_mode", "milling_certification_grace_days"}

    changed = patch(admin, "/api/v1/admin-policy/credits/", {"price_list_vat_mode": "excluded",
                                                             "milling_certification_grace_days": 2})
    assert changed.status_code == 200
    event = AuditEvent.objects.filter(event_type="policy.changed").latest("id")
    assert event.payload["after"] == {"price_list_vat_mode": "excluded", "milling_certification_grace_days": 2}
    assert event.actor == admin.user

    RegulatoryThreshold.objects.filter(code=thresholds.DEFAULT_VAT_RATE).delete()
    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_INCLUDED)
    missing = patch(admin, "/api/v1/admin-policy/credits/", {"price_list_vat_mode": "excluded"})
    assert (missing.status_code, list(missing.json()["errors"])) == (400, ["price_list_vat_mode"])
    assert admin.get("/api/v1/admin-policy/credits/").json()["default_vat_rate"] is None

    office = login(Client(), R.ROLE_OFFICE)
    assert patch(office, "/api/v1/admin-policy/credits/", {"price_list_vat_mode": "excluded"}).status_code == 403


def test_c2_the_price_list_item_rate_is_validated_and_shown(client):
    admin = login(client, R.ROLE_ADMIN)
    listed = adm2_helpers.price_list()
    item = listed.items.get(code="LAT5")
    url = f"/api/v1/price-lists/{listed.id}/items/{item.id}/"
    assert patch(admin, url, {"vat_rate": "101"}).status_code == 400
    assert patch(admin, url, {"vat_rate": "22.00"}).json()["vat_rate"] == "22.00"
    detail = admin.get(f"/api/v1/price-lists/{listed.id}/").json()
    assert (detail["prices_include_vat"], detail["default_vat_rate"]) == (True, "4.00")
    assert {row["code"]: row["vat_rate"] for row in detail["items"]} == {"MOL": None, "LAT5": "22.00"}
    copy = post(admin, "/api/v1/price-lists/", {"name": "Copia", "valid_from": "2027-01-10", "copy_from": listed.id})
    assert {row["code"]: row["vat_rate"] for row in copy.json()["items"]} == {"MOL": None, "LAT5": "22.00"}
    office = login(Client(), R.ROLE_OFFICE)
    assert patch(office, url, {"vat_rate": "10.00"}).status_code == 403


# --- C3: "other" documents -------------------------------------------------------------------------


def _other(**extra):
    return {"kind": "other", "number": "AF-1", "issued_on": timezone.localdate().isoformat(), "amount": "27.00", **extra}


def test_c3_an_other_document_needs_its_subtype_and_a_note(office):
    customer = CustomerFactory()
    no_kind = pay(office, customer, "27.00", fiscal_document=_other(notes="Autofattura del conferimento"))
    assert (no_kind.status_code, no_kind.json()["code"]) == (400, "document_subtype_required")
    no_note = pay(office, customer, "27.00", fiscal_document=_other(other_kind="self_invoice", notes="corta"))
    assert (no_note.status_code, no_note.json()["code"]) == (400, "document_note_required")
    assert not Payment.objects.exists()

    certified = pay(office, customer, "27.00", fiscal_document=_other(other_kind="self_invoice",
                                                                    notes="Autofattura art. 34 c. 6"))
    assert certified.status_code == 201
    assert certified.json()["fiscal_document"]["other_kind"] == "self_invoice"
    assert certified.json()["document_certifies"] is True and certified.json()["warnings"] == []
    assert not _items(PAYMENT_WITHOUT_DOCUMENT).exists()


def test_c3_a_document_of_subtype_other_waits_for_an_administrator(office):
    customer = CustomerFactory()
    created = pay(office, customer, "27.00", fiscal_document=_other(other_kind="other", notes="Ricevuta di un ente"))
    assert created.status_code == 201
    payment = created.json()
    assert (payment["has_document"], payment["document_certifies"]) == (True, False)
    assert {"code": PAYMENT_WITHOUT_DOCUMENT, "severity": "warning"} in payment["warnings"]
    (item,) = _items(PAYMENT_WITHOUT_DOCUMENT)
    assert item.details["cause"] == "document_unconfirmed"
    document_id = payment["fiscal_document_id"]

    listed = office.get("/api/v1/reconciliation/items/").json()["results"]
    assert listed[0]["actions"] == []  # the office closes nothing (policy admins) and confirms nothing
    admin = _admin()
    assert admin.get("/api/v1/reconciliation/items/").json()["results"][0]["actions"] == [
        "confirm_document", "void_payment", "close"]
    assert office.get("/api/v1/credits/cash-summary/").json()["undocumented"] == "27.00"
    assert office.get("/api/v1/fiscal-documents/", {"to_confirm": "true"}).json()["count"] == 1

    assert post(office, f"/api/v1/fiscal-documents/{document_id}/confirm/").status_code == 403
    confirmed = post(admin, f"/api/v1/fiscal-documents/{document_id}/confirm/")
    assert confirmed.status_code == 200
    assert (confirmed.json()["certifies"], confirmed.json()["confirmed_by"]) == (True, admin.user.username)
    item.refresh_from_db()
    assert item.status == "resolved"
    event = AuditEvent.objects.get(event_type="fiscal_document.confirmed")
    assert (event.actor, event.payload["payment_ids"]) == (admin.user, [payment["id"]])
    assert customer.full_name not in str(event.payload)
    again = post(admin, f"/api/v1/fiscal-documents/{document_id}/confirm/")
    assert (again.status_code, again.json()["code"]) == (409, "document_confirmed")
    plain = FiscalDocumentFactory(customer=customer)
    assert post(admin, f"/api/v1/fiscal-documents/{plain.id}/confirm/").json()["code"] == "document_not_confirmable"
    assert office.get("/api/v1/credits/cash-summary/").json()["undocumented"] == "0.00"


@pytest.mark.django_db(transaction=True)
def test_c3_two_administrators_confirming_at_once_confirm_once():
    customer = CustomerFactory()
    document = FiscalDocumentFactory(customer=customer, kind="other", other_kind="other", notes="Ricevuta di un ente")
    PaymentFactory(customer=customer, fiscal_document=document)
    admins = [UserFactory(role=R.ROLE_ADMIN) for _ in range(2)]
    barrier = threading.Barrier(2)
    outcomes = []

    def confirm(user):
        close_old_connections()
        try:
            barrier.wait()
            credits.confirm_document(document.id, actor=user)
            outcomes.append("ok")
        except credits.CreditError as exc:
            outcomes.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=confirm, args=(user,)) for user in admins]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(outcomes) == ["document_confirmed", "ok"]
    assert AuditEvent.objects.filter(event_type="fiscal_document.confirmed").count() == 1


# --- C4: why a payment or a document is voided --------------------------------------------------


def test_c4_a_void_says_why_and_a_fiscal_cancellation_names_its_corrective_document(client):
    admin = login(client, R.ROLE_ADMIN)
    customer = CustomerFactory()
    document = FiscalDocumentFactory(customer=customer, issued_on=timezone.localdate() - timedelta(days=2))
    url = f"/api/v1/fiscal-documents/{document.id}/void/"
    assert post(admin, url, {"reason": "Reso del cliente"}).json()["code"] == "void_kind_required"
    assert post(admin, url, {"void_kind": "typo", "reason": "Reso del cliente"}).json()["code"] == "void_kind_required"
    no_document = post(admin, url, {"void_kind": "fiscal_cancellation", "reason": "Reso del cliente"})
    assert (no_document.status_code, no_document.json()["code"]) == (400, "corrective_document_required")
    too_early = post(admin, url, {"void_kind": "fiscal_cancellation", "reason": "Reso del cliente",
                                  "corrective_number": "0013-0001",
                                  "corrective_date": (timezone.localdate() - timedelta(days=3)).isoformat()})
    assert (too_early.status_code, too_early.json()["code"]) == (400, "invalid_date")
    assert FiscalDocument.objects.get(pk=document.pk).voided_at is None

    voided = post(admin, url, {"void_kind": "fiscal_cancellation", "reason": "Reso del cliente",
                               "corrective_number": "0013-0001", "corrective_date": timezone.localdate().isoformat()})
    assert voided.status_code == 200
    body = voided.json()
    assert (body["void_kind"], body["corrective_number"], body["corrective_date"]) == (
        "fiscal_cancellation", "0013-0001", timezone.localdate().isoformat())
    event = AuditEvent.objects.get(event_type="fiscal_document.voided")
    assert (event.payload["void_kind"], event.payload["corrective_number"]) == ("fiscal_cancellation", "0013-0001")

    payment = PaymentFactory(customer=customer)
    paid = post(admin, f"/api/v1/payments/{payment.id}/void/", {"void_kind": "entry_error", "reason": "Registrato due volte"})
    assert paid.status_code == 200
    assert (paid.json()["void_kind"], paid.json()["corrective_number"], paid.json()["corrective_date"]) == (
        "entry_error", "", None)
    assert AuditEvent.objects.get(event_type="payment.voided").payload["void_kind"] == "entry_error"


# --- C5, C6: the certification delay and the POS ---------------------------------------------------


def test_c5_the_certification_delay_is_in_the_payment_the_row_and_the_csv(office):
    customer = CustomerFactory()
    ticket, credit = collected_partita(customer)
    received = timezone.localdate() - timedelta(days=4)
    paid = pay(office, customer, "228.52", received_on=received.isoformat(), allocations=allocation(credit, "228.52"),
               fiscal_document=commercial(issued_on=timezone.localdate() - timedelta(days=1)))
    assert paid.json()["certification_delay_days"] == 3
    on_time = pay(office, CustomerFactory(), "5.00")
    assert on_time.json()["certification_delay_days"] == 0
    pending = pay(office, CustomerFactory(), "5.00", document_pending_reason="Registratore guasto oggi")
    assert pending.json()["certification_delay_days"] is None

    rows = office.get("/api/v1/reconciliation/partite/").json()["results"]
    (row,) = [row for row in rows if row["ticket_id"] == ticket.id]
    assert row["certification_delay_days"] == 3
    export = office.get("/api/v1/reconciliation/partite/export.csv")
    table = list(csv.reader(io.StringIO(export.content.decode("utf-8-sig")), delimiter=";"))
    header = table[0]
    assert {"Da certificare", "Valore molenda", "Ritardo certificazione (giorni)"} <= set(header)
    (line,) = [line for line in table[1:] if line[0] == str(ticket.queue_number)]
    assert line[header.index("Ritardo certificazione (giorni)")] == "3"
    assert line[header.index("Da certificare")] == "228,52"


@pytest.mark.parametrize(("method", "severity"), [("pos", "high"), ("cash", "warning"), ("bank_transfer", "warning")])
def test_c6_a_pos_payment_without_a_document_is_more_severe(office, method, severity):
    paid = pay(office, CustomerFactory(), "27.00", method=method, document_pending_reason="Documento da emettere domani")
    assert paid.status_code == 201
    (item,) = _items(PAYMENT_WITHOUT_DOCUMENT)
    assert item.severity == severity


def test_c6_the_block_policy_wins_and_its_removal_gives_high_back(client):
    admin = login(client, R.ROLE_ADMIN)
    pay(admin, CustomerFactory(), "27.00", method="pos", document_pending_reason="Documento da emettere domani")
    item = ReconciliationItem.objects.get()
    blocking = {"reconciliation_item_policies": {PAYMENT_WITHOUT_DOCUMENT: "block_delivery"}}
    assert patch(admin, "/api/v1/admin-policy/credits/", blocking).status_code == 200
    item.refresh_from_db()
    assert item.severity == "block"
    assert patch(admin, "/api/v1/admin-policy/credits/", {"reconciliation_item_policies": {}}).status_code == 200
    item.refresh_from_db()
    assert item.severity == "high"


# --- C7: the special agricultural regime ---------------------------------------------------------


def test_c7_the_special_agricultural_regime_asks_no_self_invoice(office):
    customer = _producer()
    response = patch(office, f"/api/v1/customers/{customer.id}/payment-terms/", {"vat_regime": "agri_special"})
    assert (response.status_code, response.json()["vat_regime"]) == (200, "agri_special")
    customer.refresh_from_db()
    assert [advisory["code"] for advisory in compliance.advisories_for_oil_transfer(customer, kind="molenda")] == [
        "OIL_PAYMENT_DOCUMENT"]
    exempt = _producer(vat_regime=Customer.VAT_REGIME_AGRI_EXEMPT)
    advisory = compliance.advisories_for_oil_transfer(exempt, kind="molenda")[0]
    assert (advisory["code"], advisory["severity"]) == ("SELF_INVOICE_REQUIRED", "info")


# --- D1: the objection to the reminders, never cash above the limit -----------------------------


@pytest.fixture
def email_on():
    from oilmill.models import AppConfiguration

    config = AppConfiguration.get_current()
    config.notification_email_enabled = True
    config.notification_smtp_host = "smtp.test"
    config.notification_from_email = "frantoio@example.com"
    config.save()
    return config


def _overdue_credit(customer, amount="228.52"):
    nets = (f"{D(amount) * 5:.3f}",)
    ticket, credit = collected_partita(customer, nets=nets, price="0.2000")
    PartitaCredit.objects.filter(pk=credit.pk).update(due_date=timezone.localdate() - timedelta(days=20))
    credit.refresh_from_db()
    return credit


@pytest.mark.parametrize("role", ROLES)
def test_d1_the_opt_out_endpoint_is_for_the_staff_and_audited(client, role):
    login(client, role)
    customer = CustomerFactory()
    response = put(client, f"/api/v1/customers/{customer.id}/reminders-opt-out/", {"reminders_opt_out": True})
    if role not in STAFF_ROLES:
        assert response.status_code == 403
        assert not Customer.objects.get(pk=customer.pk).reminders_opt_out
        return
    assert response.status_code == 200
    assert (response.json()["reminders_opt_out"], response.json()["customer_number"]) == (True, customer.customer_number)
    event = AuditEvent.objects.get(event_type="customer.reminders_opt_out_changed")
    assert (event.actor, event.before, event.after) == (client.user, {"reminders_opt_out": False}, {"reminders_opt_out": True})
    assert customer.full_name not in str(event.payload)
    again = put(client, f"/api/v1/customers/{customer.id}/reminders-opt-out/", {"reminders_opt_out": True})
    assert again.status_code == 200 and AuditEvent.objects.filter(event_type="customer.reminders_opt_out_changed").count() == 1


def test_d1_the_opt_out_is_validated_and_read_only_elsewhere(client):
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    url = f"/api/v1/customers/{customer.id}/reminders-opt-out/"
    assert put(office, url, {"reminders_opt_out": "yes"}).status_code == 400
    assert put(office, "/api/v1/customers/999999/reminders-opt-out/", {"reminders_opt_out": True}).status_code == 404
    assert put(Client(), url, {"reminders_opt_out": True}).status_code == 403  # anonymous
    detail = office.get(f"/api/v1/customers/{customer.id}/").json()
    assert detail["reminders_opt_out"] is False
    patch(office, f"/api/v1/customers/{customer.id}/", {"reminders_opt_out": True})
    assert Customer.objects.get(pk=customer.pk).reminders_opt_out is False


def test_d1_a_customer_who_objected_gets_no_reminder(office, email_on, django_capture_on_commit_callbacks):
    customer = CustomerFactory(email="cliente@example.com")
    credit = _overdue_credit(customer)
    notices.set_reminders_opt_out(customer.id, opt_out=True, actor=office.user)
    refused = post(office, "/api/v1/credits/remind/", {"credit_ids": [credit.id], "channels": ["email"]})
    assert (refused.status_code, refused.json()["code"]) == (409, "reminders_opt_out")
    assert not CustomerNotification.objects.exists()
    preview = post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "email"}).json()
    assert {"code": "reminders_opt_out"} in preview["warnings"]

    # objected to between the request and the sending: skipped, never sent
    notices.set_reminders_opt_out(customer.id, opt_out=False, actor=office.user)
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        accepted = post(office, "/api/v1/credits/remind/", {"credit_ids": [credit.id], "channels": ["email"]})
    assert accepted.status_code == 202
    notices.set_reminders_opt_out(customer.id, opt_out=True, actor=office.user)
    from django.core import mail

    for callback in callbacks:
        callback()
    notification = CustomerNotification.objects.get()
    assert (notification.status, notification.error_code) == ("skipped", "reminders_opt_out")
    assert mail.outbox == []


def test_d1_no_cash_is_proposed_at_or_above_the_cash_limit(office, email_on):
    customer = CustomerFactory(email="cliente@example.com")
    small = _overdue_credit(customer, "228.52")
    preview = post(office, "/api/v1/credits/remind/preview/", {"credit_id": small.id, "channel": "email"}).json()
    assert "in contanti, con carta (POS) o con bonifico" in preview["body"] and "IVA inclusa" in preview["body"]
    assert preview["cash_allowed"] is True and preview["vat_included"] is True

    _overdue_credit(customer, "4771.48")  # the open total reaches 5 000,00
    preview = post(office, "/api/v1/credits/remind/preview/", {"credit_id": small.id, "channel": "email"}).json()
    assert "5.000,00" in preview["body"]
    assert "contanti" not in preview["body"] and "con carta (POS) o con bonifico" in preview["body"]
    assert preview["cash_allowed"] is False and {"code": "cash_not_allowed"} not in preview["warnings"]


def test_d1_an_edited_text_that_names_cash_above_the_limit_is_never_sent(office, email_on, django_capture_on_commit_callbacks):
    NotificationTemplate.objects.filter(event="payment_reminder", channel="email", language="it").update(
        body="Saldo {open_total} €: paghi pure in contanti.")
    customer = CustomerFactory(email="cliente@example.com")
    credit = _overdue_credit(customer, "5000.00")
    preview = post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "email"}).json()
    assert {"code": "cash_not_allowed"} in preview["warnings"]
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, "/api/v1/credits/remind/", {"credit_ids": [credit.id], "channels": ["email"]})
    assert response.status_code == 202
    assert response.json()["results"][0]["channels"]["email"]["code"] == "cash_not_allowed"
    notification = CustomerNotification.objects.get()
    assert (notification.status, notification.error_code) == ("skipped", "cash_not_allowed")


def test_d1_the_seeded_templates_say_vat_included_and_take_the_payment_methods():
    templates = NotificationTemplate.objects.filter(event="payment_reminder")
    assert templates.count() == 4
    for template in templates:
        assert "{payment_methods}" in template.body, template.channel
        assert ("IVA inclusa" if template.language == "it" else "VAT") in template.body
        assert "contant" not in template.body and "cash" not in template.body
        assert notices.text_errors(template.body, "payment_reminder") == []


def test_d1_a_missing_cash_limit_proposes_no_cash():
    RegulatoryThreshold.objects.filter(code=thresholds.CASH_LIMIT).delete()
    assert notices.cash_allowed(D("10.00")) is False
    assert notices.payment_methods_text(False, "en") == "by card or by bank transfer"


# --- D2: the portal's gross amounts ------------------------------------------------------------


def test_d2_the_portal_shows_gross_amounts_without_any_credit_data(client):
    from oilmill.tests.test_portal import _oil, _partita, _portal, _unlocked, _walk

    AdminPolicyFactory(price_list_vat_mode=AdminPolicy.VAT_EXCLUDED)
    office = login(Client(), R.ROLE_OFFICE)
    ticket, (weighing,) = _partita(**_oil())
    link, key = _unlocked(client, weighing, office)
    data = _portal(client, link.token, key).json()
    charges = data["charges"]
    assert (charges["vat_included"], charges["prices_include_vat"]) == (True, False)
    assert Decimal(charges["total"]) == (Decimal(pricing.summary(ticket)["total"]) * D("1.04")).quantize(D("0.01"))
    assert (data["delivery"], charges["vat_amount"]) == (None, str(Decimal(charges["total"]) - Decimal(pricing.summary(ticket)["total"])))
    keys = {name for _path, name, _value in _walk(data) if name}
    forbidden = ("residual", "credit", "payment", "fiscal", "certified", "to_certify", "opt_out", "reminder")
    assert not [name for name in keys if any(word in name for word in forbidden)]
