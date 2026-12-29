"""The fix round of wave H (the backend review of WH-P, WH-B, WH-E and WH-R): the edit of a validated own
weighing and its intake, the bulk-sale invoice retyped (TD01 ↔ TD24) and the bulk oil lines among the
goods of a TD24, a credited bulk sale that is invoiced or voided again, the incoming payments of a bulk
sale (``PaymentAllocation.bulk_sale``, migration 0130), the empty partita of an invalidated weighing and
its booking, the rebuild of the finished goods' lines, the undo of an own partita's removal, the print
of a reversed lot, the contracts the own-account UI reads (the public queue, the customer, the payables,
the missing documents, the tanks, the SIAN line, the queue filter, the e-invoice candidates) and the
counter that never sells bulk oil to a consumer."""

import importlib
import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Booking,
    EInvoice,
    EInvoiceLine,
    FinishedGoodsMovement,
    OliveIntake,
    Payment,
    PaymentAllocation,
    PublicLink,
    QueueTicket,
    SianOperation,
    Weighing,
)
from oilmill.services import bulk_oil, credits, finished_goods, labels, provenance, purchases, weighings
from oilmill.services import queue as queue_service
from oilmill.services.credits import CreditError
from oilmill.services.einvoicing import drafts, issue
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.services.labels import LabelError
from oilmill.services.purchases import PurchaseError
from oilmill.services.sian import register, sources
from oilmill.services.weighings import LifecycleError
from oilmill.tests import label_helpers as whe
from oilmill.tests import sian_helpers
from oilmill.tests.factories import CustomerFactory, PaymentFactory, UserFactory, WeighingFactory
from oilmill.tests.own_account_helpers import (
    NOW,
    TODAY,
    compensation,
    intake_of,
    office,
    own_partita,
    own_weighing,
    policy,
    setup,
    supplier,
    tank,
)
from oilmill.tests.own_account_helpers import buyer as whp_buyer

D = Decimal
pytestmark = pytest.mark.django_db
REASON = "Registrata per errore di battitura"


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


def _admin():
    return UserFactory(role="admin")


def _json(client, method, url, body=None):
    return getattr(client, method)(url, json.dumps(body if body is not None else {}), content_type="application/json")


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _contract(seller, price="0.8000"):
    return purchases.create_contract({"counterparty_id": seller.id, "subject": "olives", "price_mode": "per_kg_olives",
                                      "start_date": "2026-09-01", "end_date": "2027-08-31", "signed_on": "2026-08-30",
                                      "prices": [{"unit_price": price}]}, actor=_admin())


def _priced(seller, kg="1000.000", **fields):
    intake = intake_of(own_weighing(seller, kg, **fields))
    purchases.price_intake(intake.id, {}, actor=office())
    return OliveIntake.objects.get(pk=intake.id)


def _buy(seller, storage, kg="6000.00", **fields):
    purchase, _warnings = bulk_oil.record_oil_purchase({"supplier_id": seller.id, "tank_id": storage.id, "kg": kg,
                                                        "category": fields.pop("category", "evo"), **fields}, actor=office())
    return purchase


def _sale(buyer, storage, kg="100.00", **fields):
    lines = fields.pop("lines", [{"tank_id": storage.id, "kg": kg, "unit_price": "8.0000", "vat_rate": "4.00"}])
    sale, _warnings = bulk_oil.record_bulk_sale({"buyer_id": buyer.id, "lines": lines, **fields}, actor=office())
    return sale


def _sold(kg="100.00", buyer=None, **fields):
    """A bulk sale of ``kg`` of the mill's EVO (8.0000 €/kg, 4 %) to an Italian company: ``(sale, buyer)``."""
    p1 = tank()
    _buy(supplier("IT"), p1, "6000.00")
    buyer = buyer or whp_buyer("IT", sdi_recipient_code="ABC1234")
    return _sale(buyer, p1, kg, **fields), buyer


# --- 1. the edit of a validated own weighing follows its intake --------------------------------------


def test_an_administrator_edits_an_own_weighing_and_its_intake_its_a1_and_its_price_follow():
    seller = supplier()
    _contract(seller)
    intake = _priced(seller, "1000.000")
    assert (intake.price_status, intake.amount) == (OliveIntake.PRICE_PRICED, D("800.00"))
    key = sources.intake_key(intake.id)
    assert str(sian_helpers.line(key).olives_kg) == "1000.00"
    weighing = intake.weighing
    weighings.edit(weighing.pk, {"net_kg": D("950.000")}, actor=_admin())
    intake.refresh_from_db()
    assert (intake.kg, intake.price_status, intake.amount, intake.priced_at) == (D("950.000"), OliveIntake.PRICE_OPEN, None, None)
    assert str(sian_helpers.line(key).olives_kg) == "950.00"
    moved = weighing.occurred_at - timedelta(days=1)
    weighings.edit(weighing.pk, {"occurred_at": moved}, actor=_admin())
    intake.refresh_from_db()
    assert intake.received_at == moved and sian_helpers.line(key).operation_date == TODAY - timedelta(days=1)
    event = AuditEvent.objects.filter(event_type="purchase.intake_resynced").latest("id")
    assert event.actor_username and event.payload["fields"] == ["occurred_at"] and event.payload["kg"] == "950.000"
    assert seller.tax_code not in json.dumps([event.payload, event.before, event.after])


def test_the_edit_of_an_own_weighing_whose_intake_is_approved_paid_or_invoiced_is_refused():
    seller = supplier()
    _contract(seller)
    intake = _priced(seller, "1000.000")
    purchases.approve_intake(intake.id, actor=_admin())
    weighing = intake.weighing
    with pytest.raises(LifecycleError) as refused:
        weighings.edit(weighing.pk, {"net_kg": D("950.000")}, actor=_admin())
    assert (refused.value.status, refused.value.code, refused.value.extra["reasons"]) == (409, "weighing_has_intake", ["approved"])
    purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "100.00", "method": "bank_transfer"}, actor=office())
    with pytest.raises(LifecycleError) as refused:
        weighings.edit(weighing.pk, {"occurred_at": weighing.occurred_at - timedelta(hours=2)}, actor=_admin())
    assert refused.value.extra["reasons"] == ["approved", "paid"]
    with pytest.raises(provenance.ProvenanceError) as refused:
        provenance.update(weighing.pk, {"is_organic": True}, actor=_admin())
    assert refused.value.code == "weighing_has_intake"
    weighing.refresh_from_db()
    intake.refresh_from_db()
    assert (weighing.net_kg, weighing.is_organic, intake.kg, intake.price_status) == (
        D("1000.000"), False, D("1000.000"), OliveIntake.PRICE_APPROVED)


def test_the_api_answers_409_weighing_has_intake_and_the_office_still_gets_403(client):
    seller = supplier()
    _contract(seller)
    intake = _priced(seller, "1000.000")
    purchases.approve_intake(intake.id, actor=_admin())
    url = f"/api/v1/weighings/{intake.weighing_id}/"
    _login(client, "office")
    assert _json(client, "patch", url, {"net_kg": "900.000"}).status_code == 403
    _login(client, "admin")
    refused = _json(client, "patch", url, {"net_kg": "900.000"})
    assert (refused.status_code, refused.json()["code"]) == (409, "weighing_has_intake")
    assert _json(client, "patch", url, {"net_kg": "abc"}).status_code == 400


def test_a_new_day_moves_a_daily_a1_and_a_provenance_edit_reopens_the_price():
    policy(a1_aggregation="daily_per_supplier")
    seller = supplier()
    _contract(seller)
    first = intake_of(own_weighing(seller, "400.000"))
    second = _priced(seller, "350.000")
    old_key = sources.intake_day_key(seller.id, TODAY)
    assert str(sian_helpers.line(old_key).olives_kg) == "750.00"
    weighings.edit(second.weighing_id, {"occurred_at": NOW - timedelta(days=1)}, actor=_admin())
    second.refresh_from_db()
    new_key = sources.intake_day_key(seller.id, TODAY - timedelta(days=1))
    assert second.sian_key == new_key and first.sian_key == old_key
    assert str(sian_helpers.line(old_key).olives_kg) == "400.00" and str(sian_helpers.line(new_key).olives_kg) == "350.00"
    purchases.price_intake(second.id, {}, actor=office())
    provenance.update(second.weighing_id, {"is_organic": True}, actor=_admin())
    second.refresh_from_db()
    assert second.price_status == OliveIntake.PRICE_OPEN and sian_helpers.line(new_key).is_organic is True


def test_an_edit_outside_the_intake_fields_and_a_third_party_weighing_are_left_alone():
    third = WeighingFactory(customer=CustomerFactory())
    weighings.edit(third.pk, {"net_kg": D("240.000")}, actor=_admin())
    seller = supplier()
    _contract(seller)
    intake = _priced(seller)
    purchases.approve_intake(intake.id, actor=_admin())
    weighings.edit(intake.weighing_id, {"movement_type": 2}, actor=_admin())  # not what the intake reads
    assert not AuditEvent.objects.filter(event_type="purchase.intake_resynced").exists()


# --- 2. the bulk sale's invoice retyped, and the oil among a TD24's goods ---------------------------------


def test_a_bulk_sale_draft_retyped_rebuilds_its_lines_with_or_without_the_ddt():
    sale, _buyer = _sold()
    admin = _admin()
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=admin)
    assert einvoice.lines.get().delivery_note_id is None
    with pytest.raises(EInvoiceError) as refused:
        drafts.update(einvoice.id, {"document_type": "TD24"}, actor=admin)
    assert refused.value.code == "ddt_required"
    note, _warnings = bulk_oil.issue_sale_note(sale.id, {}, actor=office())
    einvoice, _warnings = drafts.update(einvoice.id, {"document_type": "TD24"}, actor=admin)
    line = einvoice.lines.get()
    assert (einvoice.document_type, einvoice.series.code, line.delivery_note_id) == ("TD24", "D", note.id)
    assert f"DDT n. {note.number}/{note.year}" in line.description
    einvoice, _warnings = drafts.update(einvoice.id, {"document_type": "TD01", "descriptions": {"1": "Olio EVO sfuso"}},
                                        actor=admin)
    line = einvoice.lines.get()
    assert (einvoice.document_type, line.delivery_note_id, line.description, line.total_price) == (
        "TD01", None, "Olio EVO sfuso", D("800.00"))


def test_a_td24_line_of_bulk_oil_without_its_ddt_is_refused_at_the_checks():
    assert EInvoiceLine.KIND_OIL_SALE in issue.GOODS_KINDS
    sale, _buyer = _sold()
    bulk_oil.issue_sale_note(sale.id, {}, actor=office())
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD24"}, actor=_admin())
    einvoice.lines.update(delivery_note=None)  # a line of goods that lost its DDT
    codes = {error["code"] for error in issue.checks(EInvoice.objects.get(pk=einvoice.id))["errors"]}
    assert "deferred_requires_ddt" in codes


# --- 3. a bulk sale reversed by a certified credit note ---------------------------------------------------


def test_a_credited_bulk_sale_is_invoiced_again_and_voided():
    from oilmill.models import BulkOilSale
    from oilmill.tests import einvoice_helpers as h

    h.configure_mill()
    sale, _buyer = _sold(buyer=h.company_customer(country_code="IT", is_oil_operator=True))
    admin = _admin()
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=admin)
    original = h.generated(einvoice, actor=admin)
    h.import_kind(original, "RC")
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_bulk_sale(sale.id, {"reason": REASON}, actor=office())
    assert refused.value.code == "sale_invoiced"
    note, _warnings = drafts.credit_note(original.id, {"reason": "Storno della vendita di sfuso"}, actor=admin)
    h.import_kind(h.generated(note, actor=admin), "RC", sdi_id="4410999")
    assert EInvoice.objects.filter(pk=original.id).exclude(pk__in=drafts.live_invoices()).exists()  # credited
    again, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=admin)
    assert again.lines.get().bulk_sale_line_id == sale.lines.get().id
    drafts.delete(again.id, actor=admin)
    bulk_oil.void_bulk_sale(sale.id, {"reason": REASON}, actor=office())
    assert BulkOilSale.objects.get(pk=sale.id).voided_at is not None


def test_a_live_self_invoice_line_bills_its_intake_but_for_its_own_draft():
    seller = supplier()
    _contract(seller)
    intake = _priced(seller)
    purchases.approve_intake(intake.id, actor=_admin())
    compensation("AGRI_COMPENSATION_OLIVES", "6.40")
    einvoice, _warnings = drafts.create({"source": "purchase", "intake_ids": [intake.id]}, actor=_admin())
    assert purchases.live_self_invoice_lines(olive_intake=intake).get().einvoice_id == einvoice.id
    assert drafts._busy(None, olive_intake=intake).einvoice_id == einvoice.id
    assert drafts._busy(einvoice.id, olive_intake=intake) is None


# --- 7. the incoming payments of a bulk sale ---------------------------------------------------------------


def _payment(customer, amount="500.00", method="bank_transfer", **extra):
    payment, _warnings = credits.record_payment({"customer_id": customer.id, "amount": amount, "method": method,
                                                 "auto_allocate": False, "document_pending_reason": "Fattura a fine mese",
                                                 **extra}, actor=office())
    return payment


def test_a_payment_is_allocated_to_a_bulk_sale_within_its_residual_and_the_sale_is_not_voided_while_paid():
    sale, buyer = _sold("100.00")  # 800.00 + 4 % = 832.00
    payment = _payment(buyer, "500.00")
    [allocation] = credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "300.00"}, actor=office())
    assert (allocation.bulk_sale_id, allocation.credit_id, allocation.amount) == (sale.id, None, D("300.00"))
    assert credits.bulk_sale_residual(sale) == D("532.00")
    credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "200.00"}, actor=office())
    assert PaymentAllocation.objects.get(payment=payment, bulk_sale=sale).amount == D("500.00")  # one row, added up
    with pytest.raises(CreditError) as refused:
        credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "1.00"}, actor=office())
    assert refused.value.code == "payment_fully_allocated"
    with pytest.raises(PurchaseError) as refused:
        bulk_oil.void_bulk_sale(sale.id, {"reason": REASON}, actor=office())
    assert (refused.value.code, refused.value.extra["paid"]) == ("sale_paid", "500.00")
    event = AuditEvent.objects.filter(event_type="payment.allocated").latest("id")
    assert event.payload["bulk_sale_id"] == sale.id and event.payload["residual"] == "332.00"
    credits.unallocate(payment.id, allocation.id, actor=office())
    assert credits.bulk_sale_residual(sale) == D("832.00")
    bulk_oil.void_bulk_sale(sale.id, {"reason": REASON}, actor=office())


def test_the_refusals_of_an_allocation_to_a_bulk_sale():
    sale, buyer = _sold("100.00")
    payment = _payment(buyer, "1000.00")
    cases = [
        ({"bulk_sale_id": sale.id, "amount": "900.00"}, 400, "allocation_exceeds_residual"),
        ({"bulk_sale_id": 999999, "amount": "1.00"}, 400, "invalid_allocation"),
        ({"bulk_sale_id": sale.id, "credit_id": 1, "amount": "1.00"}, 400, "invalid_allocation"),
        ({"bulk_sale_id": "abc", "amount": "1.00"}, 400, "invalid_allocation"),
        ({"bulk_sale_id": sale.id, "amount": "0"}, 400, None),
    ]
    for body, status, code in cases:
        with pytest.raises(CreditError) as refused:
            credits.allocate(payment.id, body, actor=office())
        assert refused.value.status == status and (code is None or refused.value.code == code), (body, refused.value.code)
    other = _payment(CustomerFactory(), "10.00")
    with pytest.raises(CreditError) as refused:
        credits.allocate(other.id, {"bulk_sale_id": sale.id, "amount": "1.00"}, actor=office())
    assert refused.value.code == "invalid_allocation"  # the buyer's sales only
    deposit = _sale(buyer, tank(), destination="third_party_deposit", lines=[{"tank_id": sale.lines.get().tank_id, "kg": "10.00"}])
    with pytest.raises(CreditError) as refused:
        credits.allocate(payment.id, {"bulk_sale_id": deposit.id, "amount": "1.00"}, actor=office())
    assert refused.value.code == "not_a_sale"
    unpriced = _sale(buyer, tank(), lines=[{"tank_id": sale.lines.get().tank_id, "kg": "10.00"}])
    with pytest.raises(CreditError) as refused:
        credits.allocate(payment.id, {"bulk_sale_id": unpriced.id, "amount": "1.00"}, actor=office())
    assert refused.value.code == "amount_missing"
    bulk_oil.void_bulk_sale(unpriced.id, {"reason": REASON}, actor=office())
    with pytest.raises(CreditError) as refused:
        credits.allocate(payment.id, {"bulk_sale_id": unpriced.id, "amount": "1.00"}, actor=office())
    assert refused.value.code == "sale_voided"


def test_the_cash_allocated_to_a_bulk_sale_stops_below_the_limit():
    sale, buyer = _sold("1000.00")  # 8320.00
    cash = [_payment(buyer, "2900.00", method="cash")]
    # a second payment in cash near the first: the customer's cash in the window asks a confirmation
    cash.append(_payment(buyer, "2900.00", method="cash", acknowledge=["cash_split_suspect"],
                         notes="Due acconti in contanti concordati"))
    credits.allocate(cash[0].id, {"bulk_sale_id": sale.id, "amount": "2900.00"}, actor=office())
    with pytest.raises(CreditError) as refused:
        credits.allocate(cash[1].id, {"bulk_sale_id": sale.id, "amount": "2900.00"}, actor=office())
    assert (refused.value.code, refused.value.extra["bulk_sale_id"]) == ("cash_limit", sale.id)


def test_a_voided_payment_gives_the_bulk_sale_its_residual_back():
    sale, buyer = _sold("100.00")
    payment = _payment(buyer, "832.00")
    credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "832.00"}, actor=office())
    assert credits.bulk_sale_residual(sale) == D("0.00")
    credits.void_payment(payment.id, {"void_kind": "entry_error", "reason": "Incasso registrato due volte"}, actor=_admin())
    assert credits.bulk_sale_residual(sale) == D("832.00")
    assert AuditEvent.objects.filter(event_type="payment.voided").latest("id").payload["bulk_sale_ids"] == [sale.id]
    bulk_oil.void_bulk_sale(sale.id, {"reason": REASON}, actor=office())


def test_the_allocation_api_and_the_bulk_sale_payload(client):
    sale, buyer = _sold("100.00")
    payment = _payment(buyer, "500.00")
    url = f"/api/v1/payments/{payment.id}/allocations/"
    for role in ("tablet", "forklift", "viewer"):
        _login(client, role)
        assert _json(client, "post", url, {"bulk_sale_id": sale.id, "amount": "100.00"}).status_code == 403
    client.logout()
    assert _json(client, "post", url, {"bulk_sale_id": sale.id, "amount": "100.00"}).status_code in (401, 403)
    _login(client, "office")
    created = _json(client, "post", url, {"bulk_sale_id": sale.id, "amount": "100.00"})
    assert created.status_code == 201, created.content
    body = created.json()
    assert body["allocations"][0] | {"id": None} == {"id": None, "payment_id": payment.id, "credit_id": None, "ticket_id": None,
                                                     "queue_number": None, "bulk_sale_id": sale.id, "amount": "100.00"}
    assert (body["allocated"], body["unallocated"]) == ("100.00", "400.00")
    assert _json(client, "post", url, {"bulk_sale_id": sale.id, "amount": "999.00"}).status_code == 400
    detail = client.get(f"/api/v1/purchases/bulk-sales/{sale.id}/").json()
    assert (detail["paid"], detail["residual"]) == ("100.00", "732.00")
    listed = client.get("/api/v1/purchases/bulk-sales/").json()["results"]
    assert {row["id"]: row["paid"] for row in listed}[sale.id] == "100.00"
    removed = client.delete(f"{url}{body['allocations'][0]['id']}/")
    assert removed.status_code == 200 and removed.json()["allocations"] == []


def test_an_allocation_has_exactly_one_target():
    sale, buyer = _sold("100.00")
    payment = PaymentFactory(customer=buyer, amount=D("10.00"))
    with pytest.raises(IntegrityError), transaction.atomic():
        PaymentAllocation.objects.create(payment=payment, amount=D("1.00"))
    credit = _open_credit(buyer)
    with pytest.raises(IntegrityError), transaction.atomic():
        PaymentAllocation.objects.create(payment=payment, credit=credit, bulk_sale=sale, amount=D("1.00"))
    PaymentAllocation.objects.create(payment=payment, bulk_sale=sale, amount=D("1.00"))
    with pytest.raises(IntegrityError), transaction.atomic():
        PaymentAllocation.objects.create(payment=payment, bulk_sale=sale, amount=D("1.00"))  # twice


def _open_credit(customer):
    from oilmill.tests.factories import PartitaCreditFactory

    return PartitaCreditFactory(customer=customer)


MIGRATION_0130 = "0130_whp_fix_payment_allocation_bulk_sale"


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])


@pytest.mark.django_db(transaction=True)
def test_migration_0130_goes_back_only_without_allocations_to_a_bulk_sale(monkeypatch):
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    previous = importlib.import_module(f"oilmill.migrations.{MIGRATION_0130}").Migration.dependencies[0][1]
    try:
        setup(monkeypatch)
        sale, buyer = _sold("100.00")
        payment = _payment(buyer, "100.00")
        credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "100.00"}, actor=office())
        with pytest.raises(RuntimeError, match="1 imputazioni"):
            _migrate(previous)
        PaymentAllocation.objects.all().delete()
        _migrate(previous)
        with connection.cursor() as cursor:
            columns = {column.name for column in connection.introspection.get_table_description(cursor, "oilmill_paymentallocation")}
        assert "bulk_sale_id" not in columns
        _migrate(leaf)
        assert Payment.objects.filter(pk=payment.pk).exists()
    finally:
        _migrate(leaf)


# --- 5. the empty partita of an invalidated weighing gives its booking back ---------------------------


def test_the_empty_partita_of_an_invalidated_weighing_gives_its_booking_back(monkeypatch):
    from oilmill.services import booking as booking_service
    from oilmill.tests.test_booking import _calendar, _enable, _held

    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer)
    _enable()
    starts = _today_slot()
    booking, _token = _held(_calendar(), starts, 300, office(), customer_id=customer.id, now=starts - timedelta(hours=1))
    _booking, ticket, _warnings = booking_service.check_in(booking.id, actor=office())
    assert ticket is not None and Booking.objects.get(pk=booking.id).status == Booking.STATUS_CONVERTED
    weighings.invalidate(weighing.pk, actor=_admin())
    booking.refresh_from_db()
    assert not QueueTicket.objects.filter(pk=ticket.id).exists()
    assert booking.status == Booking.STATUS_CHECKED_IN and booking.converted_at is None
    removed = AuditEvent.objects.filter(event_type="queue.removed", target_id=str(ticket.id)).get()
    assert removed.payload["booking_id"] == booking.id
    assert AuditEvent.objects.filter(event_type="booking.reverted", target_id=str(booking.id)).exists()


def _today_slot():
    """A slot of the calendars of test_booking today, after NOW (10:00)."""
    from oilmill.tests.test_booking import _start

    return _start(days=0, hour=11)


# --- 6. the rebuild of the finished goods' lines ---------------------------------------------------------


def test_the_rebuild_creates_the_lines_of_the_finished_goods_movements_of_the_mills_lots():
    run, _warnings, fmt = whe.mill_lot()
    admin = _admin()
    gift, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 2,
                                             "reason": "Omaggio a un visitatore"}, actor=admin)
    breakage, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "breakage", "units": 1,
                                                 "reason": "Bottiglia caduta dal bancale"}, actor=admin)
    reversed_one, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1,
                                                     "reason": "Omaggio registrato per errore"}, actor=admin)
    finished_goods.reverse_movement(reversed_one.id, {"reason": "Omaggio registrato per errore"}, actor=admin)
    keys = {sources.fg_movement_key(row.id) for row in (gift, breakage, reversed_one)}
    SianOperation.objects.filter(source_key__in=keys).delete()
    result = register.rebuild(actor=admin)
    rebuilt = {line.source_key: line for line in SianOperation.objects.filter(source_key__in=keys)}
    assert set(rebuilt) == {sources.fg_movement_key(gift.id), sources.fg_movement_key(breakage.id)}
    assert rebuilt[sources.fg_movement_key(gift.id)].code.code == "S6"
    assert rebuilt[sources.fg_movement_key(breakage.id)].needs_code is True
    assert set(result["operation_ids"]) >= {line.id for line in rebuilt.values()}
    assert register.rebuild(actor=admin)["created"] == 0  # idempotent
    assert FinishedGoodsMovement.objects.filter(kind="production", run=run).exists()


# --- 8. the undo of an own partita's removal --------------------------------------------------------------


def test_the_undo_of_an_own_partitas_removal_leaves_out_a_weighing_whose_intake_was_voided():
    seller = supplier()
    first, second = own_weighing(seller, "600.000"), own_weighing(seller, "400.000")
    ticket = own_partita([first, second])
    event = queue_service.remove(ticket.id, actor=office())
    purchases.void_intake(intake_of(second).id, {"reason": "Olive restituite al fornitore"}, actor=office())
    queue_service.undo(event.id, actor=office())
    restored = QueueTicket.objects.get(pk=ticket.id)
    assert (restored.account, restored.olives_kg) == (QueueTicket.ACCOUNT_OWN, D("600.00"))
    assert list(restored.weighings.values_list("id", flat=True)) == [first.id]
    assert Weighing.objects.get(pk=second.pk).queue_ticket_id is None


def test_the_undo_of_an_own_partitas_removal_keeps_one_supplier():
    seller, other = supplier(), supplier()
    first, second = own_weighing(seller, "600.000"), own_weighing(seller, "400.000")
    ticket = own_partita([first, second])
    event = queue_service.remove(ticket.id, actor=office())
    weighings.invalidate(second.pk, actor=_admin())  # its intake voided, then the weighing given to another supplier
    Weighing.objects.filter(pk=second.pk).update(customer=other)
    weighings.validate(second.pk, actor=office())
    with pytest.raises(queue_service.QueueError) as refused:
        queue_service.undo(event.id, actor=office())
    assert (refused.value.status, refused.value.code) == (409, "own_partita_mixed_supplier")
    assert not QueueTicket.objects.filter(pk=ticket.id).exists()
    policy(own_milling_pooling="pooled")
    queue_service.undo(event.id, actor=office())
    assert QueueTicket.objects.get(pk=ticket.id).weighings.count() == 2


# --- 9. a print of a reversed lot ------------------------------------------------------------------------


def test_a_print_of_a_lot_reversed_meanwhile_is_refused(monkeypatch):
    run, fmt, item, layout = whe.ready()
    admin = _admin()
    real = labels._print_inputs

    def inputs_then_reversal(data):
        found = real(data)
        from oilmill.services import bottling

        bottling.reverse_run(run.id, reason="Lotto registrato per errore", actor=admin)  # after the inputs were read
        return found

    monkeypatch.setattr(labels, "_print_inputs", inputs_then_reversal)
    with pytest.raises(LabelError) as refused:
        labels.create_print(whe.print_body(run, item, layout), actor=admin)
    assert refused.value.code == "lot_reversed"


# --- 15-21. the contracts of the own-account UI ------------------------------------------------------------


def test_the_public_queue_says_the_account_and_gives_an_own_partita_no_customer_and_no_link(client):
    own = own_partita([own_weighing(supplier(), "500.000")])
    third = WeighingFactory(customer=CustomerFactory(first_name="Mario", last_name="Rossi", full_name="Mario Rossi"))
    queue_service.enqueue_weighings(third.customer, [third], actor=office())
    rows = {row["id"]: row for row in client.get("/api/v1/public-queue/").json()["queue"]}
    mine = rows[own.id]
    assert (mine["account"], mine["customer"], mine["public_token"], mine["public_qr_url"], mine["public_weighing_url"]) == (
        "own", None, None, None, None)
    other = next(row for row in rows.values() if row["id"] != own.id)
    assert other["account"] == "third_party" and other["customer"]["masked"] == "M*** R***" and other["public_token"]
    assert not PublicLink.objects.filter(weighing__account=Weighing.ACCOUNT_OWN).exists()


def test_the_customer_api_gives_the_staff_the_olive_trader_and_the_vat_regime(client):
    customer = supplier(regime="agri_exempt")
    url = f"/api/v1/customers/{customer.id}/"
    _login(client, "office")
    data = client.get(url).json()
    assert (data["is_olive_trader"], data["vat_regime"]) == (False, "agri_exempt")
    changed = _json(client, "patch", url, {"is_olive_trader": True, "vat_regime": "ordinary"})
    assert changed.status_code == 200, changed.content
    customer.refresh_from_db()
    assert (customer.is_olive_trader, customer.vat_regime) == (True, "agri_exempt")  # the regime has its own endpoint
    assert "is_olive_trader" in AuditEvent.objects.filter(event_type="customer.updated").latest("id").payload["fields"]
    assert _json(client, "patch", url, {"is_olive_trader": "maybe"}).status_code == 400
    _login(client, "tablet")
    data = client.get(url).json()
    assert "is_olive_trader" not in data and "vat_regime" not in data
    assert _json(client, "patch", url, {"is_olive_trader": False}).status_code == 403


def test_the_weighings_customer_says_the_olive_trader_to_the_staff_only(client):
    trader = supplier(is_olive_trader=True)
    weighing = own_weighing(trader, "500.000")
    _login(client, "office")
    nested = client.get(f"/api/v1/weighings/{weighing.id}/").json()["customer"]
    assert (nested["is_olive_trader"], nested["vat_regime"]) == (True, "agri_exempt")
    listed = {row["id"]: row for row in client.get("/api/v1/weighings/").json()["results"]}
    assert listed[weighing.id]["customer"]["is_olive_trader"] is True
    _login(client, "forklift")
    nested = client.get(f"/api/v1/weighings/{weighing.id}/").json()["customer"]
    assert "is_olive_trader" not in nested and "vat_regime" not in nested


def test_the_payables_and_the_missing_documents_name_their_supplier_for_the_staff(client, monkeypatch):
    seller = supplier(regime="ordinary")
    _contract(seller)
    intake = _priced(seller)
    purchases.approve_intake(intake.id, actor=_admin())
    _login(client, "office")
    payable = client.get("/api/v1/supplier-payments/payables/").json()["results"][0]
    assert payable["supplier"] == {"id": seller.id, "customer_number": seller.customer_number, "full_name": seller.full_name}
    later = NOW + timedelta(days=60)
    monkeypatch.setattr("django.utils.timezone.now", lambda: later)
    _login(client, "office")  # a session of two months ago has expired
    missing = client.get("/api/v1/purchases/documents/missing/").json()["results"]
    assert missing and missing[0]["supplier"]["id"] == seller.id and missing[0]["intake_id"] == intake.id
    for role in ("tablet", "forklift", "viewer"):
        _login(client, role)
        assert client.get("/api/v1/supplier-payments/payables/").status_code == 403
        assert client.get("/api/v1/purchases/documents/missing/").status_code == 403


def test_a_tank_says_and_changes_what_oil_it_is_reserved_for(client):
    storage = tank()
    url = f"/api/v1/storage-tanks/{storage.id}/"
    _login(client, "office")
    assert client.get(url).json()["reserved_for"] == "any"
    changed = _json(client, "patch", url, {"reserved_for": "own"})
    assert changed.status_code == 200 and changed.json()["reserved_for"] == "own"
    event = AuditEvent.objects.filter(event_type="tank.updated").latest("id")
    assert event.payload["fields"] == ["reserved_for"] and (event.before["reserved_for"], event.after["reserved_for"]) == ("any", "own")
    assert _json(client, "patch", url, {"reserved_for": "nobody"}).status_code == 400
    _login(client, "tablet")
    assert _json(client, "patch", url, {"reserved_for": "any"}).status_code == 403


def test_the_sian_line_of_a_triangulation_names_its_principal_customer(client):
    p1 = tank()
    _buy(supplier("IT"), p1, "1000.00")
    buyer, recipient = whp_buyer("DE"), whp_buyer("IT")
    sale = _sale(buyer, p1, "100.00", recipient_id=recipient.id)
    line = sian_helpers.line(sources.sale_key(sale.lines.get().id))
    _login(client, "office")
    body = client.get(f"/api/v1/sian/operations/{line.id}/").json()
    assert body["principal_customer"] == {"id": buyer.id, "customer_number": buyer.customer_number}
    listed = {row["id"]: row for row in client.get("/api/v1/sian/operations/").json()["results"]}
    assert listed[line.id]["principal_customer"]["id"] == buyer.id


def test_the_queue_list_filters_by_account(client):
    own = own_partita([own_weighing(supplier(), "500.000")])
    third = WeighingFactory()
    third_ticket, _event = queue_service.enqueue_weighings(third.customer, [third], actor=office())
    _login(client, "office")
    ids = [row["id"] for row in client.get("/api/v1/queue-tickets/", {"account": "own"}).json()["results"]]
    assert ids == [own.id]
    ids = [row["id"] for row in client.get("/api/v1/queue-tickets/", {"account": "third_party", "scope": "active"}).json()]
    assert ids == [third_ticket.id]
    assert client.get("/api/v1/queue-tickets/", {"account": "nobody"}).status_code == 400


def test_the_einvoice_candidates_of_the_bulk_sales_and_of_the_self_invoices(client, django_assert_max_num_queries):
    sale, buyer = _sold("100.00")
    second = _sale(buyer, tank(), lines=[{"tank_id": sale.lines.get().tank_id, "kg": "50.00", "unit_price": "8.0000",
                                          "vat_rate": "4.00"}])
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id], "document_type": "TD01"}, actor=_admin())
    _login(client, "office")
    url = "/api/v1/einvoices/candidates/"
    rows = {row["sale_id"]: row for row in client.get(url, {"customer_id": buyer.id, "source": "bulk_sale"}).json()["results"]}
    assert (rows[sale.id]["einvoice_id"], rows[sale.id]["einvoice_status"], rows[sale.id]["einvoice_document_type"]) == (
        einvoice.id, "draft", "TD01")
    assert (rows[second.id]["einvoice_id"], rows[second.id]["kg"], rows[second.id]["total_amount"]) == (None, "50.00", "416.00")
    assert rows[sale.id]["delivery_note"] is None and rows[sale.id]["kind"] == "bulk_sale"
    for _ in range(3):
        _sale(buyer, tank(), lines=[{"tank_id": sale.lines.get().tank_id, "kg": "10.00", "unit_price": "8.0000", "vat_rate": "4.00"}])
    with django_assert_max_num_queries(12):
        assert len(client.get(url, {"customer_id": buyer.id, "source": "bulk_sale"}).json()["results"]) == 5
    seller = supplier()
    _contract(seller)
    approved = _priced(seller)
    purchases.approve_intake(approved.id, actor=_admin())
    _priced(seller)  # priced, not approved: not a candidate
    compensation("AGRI_COMPENSATION_OLIVES", "6.40")
    self_invoice, _warnings = drafts.create({"source": "purchase", "intake_ids": [approved.id]}, actor=_admin())
    rows = client.get(url, {"customer_id": seller.id, "source": "purchase"}).json()["results"]
    assert [(row["kind"], row["intake_id"], row["einvoice_id"], row["kg"], row["amount"]) for row in rows] == [
        ("intake", approved.id, self_invoice.id, "1000.000", "800.00")]
    with django_assert_max_num_queries(12):
        client.get(url, {"customer_id": seller.id, "source": "purchase"})
    refused = client.get(url, {"customer_id": seller.id, "source": "nothing"})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_source")
    _login(client, "tablet")
    assert client.get(url, {"customer_id": seller.id, "source": "purchase"}).status_code == 403


# --- 22. bulk oil is never sold to a consumer ---------------------------------------------------------


def test_the_counter_refuses_bulk_oil_for_good_and_its_rule_is_gone(client):
    from oilmill.services import retail

    with pytest.raises(retail.RetailError) as refused:
        retail._parse_lines([{"tank_id": 3, "units": 1}])
    assert (refused.value.status, refused.value.code) == (409, "bulk_to_consumer_forbidden")
    assert str(refused.value) == "Lo sfuso non si vende al consumatore finale."  # the regulation in a comment
    assert "retail_bulk_sale" not in AdminPolicy.SECTIONS["retail"] and AdminPolicy.RETIRED_FIELDS == ("retail_bulk_sale",)
    assert AdminPolicy.get_current().retail_bulk_sale == "confirm"  # the column stays
    _login(client, "admin")
    assert "retail_bulk_sale" not in client.get("/api/v1/admin-policy/retail/").json()
    refused = _json(client, "patch", "/api/v1/admin-policy/retail/", {"retail_bulk_sale": "warn"})
    assert refused.status_code == 400 and "retail_bulk_sale" in refused.json()["errors"]

