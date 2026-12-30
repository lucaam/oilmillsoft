"""Data seeding of the development tools: the debug endpoints and ``manage.py seed_e2e``.

- ``wipe_operational_data`` removes customers, weighings (with parcels and receipts), queue
  (with charges, deliveries and notices), batches, tanks, price lists, audit events,
  campaigns and numbering counters, the wave E data (credits, payments, fiscal documents,
  reconciliation items, oil corrections, campaign profiles), the wave F data (SIAN lines and
  submissions, delivery notes, bottling runs and requests, by-products with their movements and
  sales) and the wave G data (e-invoices with their lines and receipts, the spreading register,
  notices and plots, the vegetation water and its containers, the pomace movements and
  inventories, the HACCP entries, non-conformities and compliance documents, the temperature
  readings, samples and analyses, the protected files); users, configuration, administrative
  policies, legal thresholds, cultivars, notice templates, packaging formats, SIAN operation
  codes, processing lines, laboratories and panels, quality limits, spreading rule sets, HACCP
  register types, e-invoice series and code tables are kept.
- ``seed_extended`` builds the large pseudo-random history used by the
  "seed test data" debug button (270 days, 180 customers).
- ``seed_e2e`` builds the small *deterministic* dataset the Playwright suite
  relies on: one user per role, customers with awkward names (and more than one
  API page of them), weighings and queue tickets in every state (the oil in litres and
  kilos), storage tanks (SIAN codes S1 and S2), the "Listino E2E" price list with its molenda.
"""

import random
from datetime import datetime, time, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from oilmill.models import (
    AppConfiguration,
    AuditEvent,
    Booking,
    BookingSlot,
    BottlingOrder,
    BottlingRun,
    BulkOilSale,
    ByProduct,
    ByProductMovement,
    ByProductSale,
    Campaign,
    ComplianceDocument,
    Counter,
    Customer,
    CustomerCampaignProfile,
    CustomerNotification,
    DeliveryNote,
    DeliveryReceipt,
    DopCertification,
    EInvoice,
    EInvoiceReceipt,
    EInvoiceTransmission,
    FinishedGoodsMovement,
    FiscalDocument,
    FiscalDocumentCredit,
    HaccpEntry,
    LabelPrint,
    Member,
    MemberCommitment,
    MemberSettlement,
    MemberShareMovement,
    MillingBatch,
    MillingTemperatureReading,
    NonConformity,
    NonConformityVersion,
    OilAnalysis,
    OilClassification,
    OilCorrection,
    OilPurchase,
    OilSample,
    OilSettlement,
    OliveIntake,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    PomaceInventory,
    PomaceMovement,
    PriceList,
    PriceListItem,
    ProductArticle,
    ProtectedFile,
    PurchaseContract,
    PurchaseContractPrice,
    PurchaseDocument,
    PurchaseDocumentLink,
    QueueTicket,
    ReconciliationItem,
    RetailReturn,
    RetailSale,
    Ristorno,
    RtDailyClose,
    SettlementLine,
    SettlementPlan,
    SettlementPool,
    SianOperation,
    SianSubmission,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingParcel,
    SSOIdentity,
    StorageTank,
    SupplierPayment,
    SupplierPaymentAllocation,
    TankMovement,
    UserProfile,
    VegetationWaterContainer,
    VegetationWaterMovement,
    Weighing,
    WeighingParcel,
)
from oilmill.services import oil as oil_service
from oilmill.services import tanks as tank_service
from oilmill.services.accounts import ensure_user
from oilmill.services.partita import create_partita
from oilmill.services.queue import milling_due_date

User = get_user_model()

DEFAULT_E2E_PASSWORD = "E2ePassword123!"
E2E_USERS = [
    ("e2e.admin", UserProfile.ROLE_ADMIN),
    ("e2e.office", UserProfile.ROLE_OFFICE),
    ("e2e.tablet", UserProfile.ROLE_TABLET),
    ("e2e.forklift", UserProfile.ROLE_FORKLIFT),
    ("e2e.viewer", UserProfile.ROLE_VIEWER),
]
# Local accounts with the email of a Dex user (dev/sso/dex.yaml), unlinked at every seed:
# "link" has a verified email (linked after the local password), "unverified" does not
# (never linked: the no-takeover case).
E2E_SSO_EMAIL_USERS = [
    ("e2e.link", UserProfile.ROLE_VIEWER, "link@oilmill.test"),
    ("e2e.unverified", UserProfile.ROLE_VIEWER, "unverified@oilmill.test"),
]
E2E_FILLER_CUSTOMERS = 55  # > one API page (25); reserved ranges per WP:
# C0006-C0035 general filler, C0036-C0040 WP5 (queue), C0041-C0045 WP6 (weighings),
# C0046-C0050 WP7 (customers), C0051-C0055 WP8 (other lists), C0056-C0060 WP3 (offline)


def _legacy_movement(**fields):
    """A tank movement as the generic API writes it (litres, type, batch), in the form the stock
    of wave E reads (services.tanks.to_stock_form: direction, kg, owner and partita)."""
    movement = TankMovement(**fields)
    tank_service.to_stock_form(movement)
    movement.save()
    return movement


def wipe_operational_data():
    """Delete the operational data, children before parents (PROTECT relations).

    Reconciliation items first; then wave F: SIAN lines (their revisions unlinked first),
    submissions and oil classifications, delivery notes, bottling runs and requests (their lines with them), by-product
    movements (reversals first) and sales. Then wave E: allocations, payments, document links and
    fiscal documents, credits, tank movements (reversals before what they reverse; they hold the
    oil corrections), oil corrections and campaign profiles. Then deliveries, charges, notices,
    receipts and parcels before batches, tanks, partite, weighings, customers and campaigns; the
    price lists and the by-products they price too. Reference data and configuration stay
    (cultivars, notice templates, settings, administrative policies, legal thresholds, packaging
    formats, SIAN operation codes).

    Wave G, after the reconciliation items: the e-invoices (their credit notes unlinked first;
    their lines PROTECT partite, charges and DDT, they PROTECT their fiscal document) and receipts;
    the spreading events, notices and plots; the vegetation water movements (reversals first) and
    containers; the pomace movements (reversals first) and inventories; the HACCP entries,
    non-conformities and compliance documents; the temperature readings. The analyses and samples
    after the oil classifications that cite them, the protected files after every row that cites
    them, and the RT originals unlinked before the fiscal documents. Kept: processing lines,
    laboratories, panels, quality limits, spreading rule sets, HACCP register types, e-invoice series
    and code tables."""
    ReconciliationItem.objects.all().delete()  # PROTECT on payments, documents, partite, SIAN lines, sales, containers
    EInvoiceReceipt.objects.all().delete()  # PROTECT on the e-invoice, its file and its transmission
    EInvoiceTransmission.objects.all().delete()  # WG-F: PROTECT on the e-invoice and its file
    # a credit note PROTECTs the invoice it corrects and cannot lose it (a TD04 names its original),
    # a replacement the discarded invoice it replaces: the e-invoices nobody corrects nor replaces
    # first, until none is left (the chains are short)
    while EInvoice.objects.filter(credit_notes__isnull=True, replaced_by__isnull=True).delete()[0]:
        pass
    EInvoice.objects.all().delete()  # its lines with it; PROTECT on documents, customers, series, files
    SpreadingEvent.objects.all().delete()  # PROTECT on plots, notices, containers and movements
    SpreadingNotice.objects.all().delete()  # its plots with it; PROTECT on the rule set and the report
    SpreadingParcel.objects.all().delete()  # PROTECT on the holder
    VegetationWaterMovement.objects.filter(reverses__isnull=False).delete()  # a reversal PROTECTs its movement
    VegetationWaterMovement.objects.all().delete()  # PROTECT on containers, partite, counterparties
    VegetationWaterContainer.objects.all().delete()
    PomaceMovement.objects.filter(reverses__isnull=False).delete()
    PomaceMovement.objects.all().delete()  # PROTECT on weighings, DDT, documents, partite, customers, inventories
    PomaceInventory.objects.all().delete()
    HaccpEntry.objects.all().delete()  # PROTECT on tanks, non-conformities and files
    NonConformityVersion.objects.all().delete()  # a version PROTECTs its non-conformity
    NonConformity.objects.all().delete()  # its links to tanks, lots and partite with it
    ComplianceDocument.objects.update(superseded_by=None, superseded_at=None)  # a newer one PROTECTs the one it superseded
    ComplianceDocument.objects.all().delete()
    MillingTemperatureReading.objects.all().delete()
    SianOperation.objects.update(corrects=None)  # a revision PROTECTs the line it corrects
    SianOperation.objects.all().delete()  # PROTECT on runs, notes, batches, movements, tanks, submissions
    SianSubmission.objects.all().delete()
    # wave H (WH-C), before WH-P's rows: the payments to the members (their e-invoice lines went with the
    # e-invoices), what the cooperative owes them (PROTECT on members, plans, ristorni, the members'
    # documents), the ristorni (their allocations PROTECT the shares' movements), the plans' lines (PROTECT
    # on intakes, analyses, pools, members), the pools, the plans (adjustments first), the commitments, the
    # shares' movements and the members (PROTECT on the customers and the files)
    SupplierPaymentAllocation.objects.filter(member_settlement__isnull=False).delete()
    MemberSettlement.objects.all().delete()
    Ristorno.objects.all().delete()  # its allocations with it
    SettlementLine.objects.all().delete()
    SettlementPool.objects.all().delete()
    SettlementPlan.objects.filter(adjusts__isnull=False).delete()
    SettlementPlan.objects.all().delete()
    MemberCommitment.objects.all().delete()
    MemberShareMovement.objects.all().delete()
    Member.objects.all().delete()
    # wave H (WH-P): what cites the analyses, the files, the DDT, the movements and the contracts first
    PurchaseDocumentLink.objects.all().delete()
    PurchaseDocument.objects.all().delete()  # PROTECT on the supplier and the file
    SupplierPaymentAllocation.objects.all().delete()  # PROTECT on the intakes and the oil purchases
    PaymentAllocation.objects.filter(bulk_sale__isnull=False).delete()  # PROTECT on the bulk sale
    BulkOilSale.objects.all().delete()  # its lines with it (PROTECT on movements, tanks, analyses, DDT)
    OilPurchase.objects.all().delete()  # PROTECT on movements, tanks, files, partite, contracts
    OliveIntake.objects.update(contract=None, analysis=None)  # deleted below with the other wave H rows
    PurchaseContractPrice.objects.all().delete()
    PurchaseContract.objects.all().delete()  # PROTECT on the counterparty and the signed file
    OilClassification.objects.all().delete()  # PROTECT on tanks, owners and analyses
    OilAnalysis.objects.all().delete()  # PROTECT on samples, laboratories, panels, certificates
    OilSample.objects.all().delete()  # PROTECT on tanks, owners, partite and lots
    ProductArticle.objects.update(organic_logo=None)  # the articles are deleted below, the logo is a file
    ProtectedFile.objects.all().delete()  # after every row that cites one
    # wave H (H0): the payments to the suppliers and their allocations, the olive intakes (PROTECT on
    # weighings, suppliers, campaigns), the movements of the finished product (reversals first; PROTECT
    # on lots, formats and DDT)
    SupplierPaymentAllocation.objects.all().delete()
    SupplierPayment.objects.all().delete()
    OliveIntake.objects.all().delete()
    # WH-E: the prints of labels PROTECT their lots, articles and templates (the texts and the templates
    # stay: the mill's configuration, as the formats)
    LabelPrint.objects.all().delete()
    # WH-R: the counter's returns (their lines PROTECT the sale's lines and the movements, their RT
    # document), the movements of the finished product (below), then the counter's sales (their lines
    # PROTECT lots, articles, formats, by-products and price items; they PROTECT their RT documents)
    # once their by-product sales let them go, and the daily closes
    RetailReturn.objects.all().delete()
    FinishedGoodsMovement.objects.filter(reverses__isnull=False).delete()  # a reversal PROTECTs its movement
    FinishedGoodsMovement.objects.all().delete()
    ByProductSale.objects.filter(retail_sale__isnull=False).update(retail_sale=None)
    RetailSale.objects.all().delete()
    RtDailyClose.objects.all().delete()
    DeliveryNote.objects.all().delete()  # its lines PROTECT runs, formats and movements
    BottlingRun.objects.all().delete()  # PROTECT on its movement, tank, owner and request
    BottlingOrder.objects.all().delete()
    ByProductMovement.objects.filter(reverses__isnull=False).delete()  # a reversal PROTECTs its movement
    ByProductMovement.objects.all().delete()  # PROTECT on the sales
    ByProductSale.objects.all().delete()  # PROTECT on its fiscal document; its lines on the price list items
    PaymentAllocation.objects.all().delete()
    Payment.objects.all().delete()  # PROTECT on its fiscal document
    FiscalDocumentCredit.objects.all().delete()
    # a void or a return of the RT PROTECTs its original and cannot lose it (wave G): the documents
    # nobody voids or returns first, until none is left
    while FiscalDocument.objects.filter(rt_corrections__isnull=True).delete()[0]:
        pass
    FiscalDocument.objects.all().delete()
    PartitaCredit.objects.all().delete()
    TankMovement.objects.filter(reverses__isnull=False).delete()  # a reversal PROTECTs its movement
    TankMovement.objects.all().delete()  # PROTECT on corrections, partite and owners
    OilCorrection.objects.all().delete()
    CustomerCampaignProfile.objects.all().delete()  # PROTECT on the campaign
    OilSettlement.objects.all().delete()  # PROTECT on the partita
    PartitaCharge.objects.all().delete()  # PROTECT on the price list items
    CustomerNotification.objects.all().delete()
    DeliveryReceipt.objects.all().delete()  # PROTECT on the campaign
    WeighingParcel.objects.all().delete()
    MillingBatch.objects.all().delete()  # PROTECT on its T0B tank
    DopCertification.objects.all().delete()  # PROTECT on the tank
    StorageTank.objects.all().delete()
    QueueTicket.objects.all().delete()
    Weighing.objects.all().delete()
    # wave H (WH-B): the bookings (PROTECT on customers, slots and privacy notices; their codes with them)
    # and their slots; the calendars, the closures and the privacy notices are configuration and stay
    Booking.objects.all().delete()
    BookingSlot.objects.all().delete()
    Customer.objects.all().delete()
    PriceListItem.objects.all().delete()  # before the by-products and the articles they price (PROTECT)
    PriceList.objects.all().delete()
    ByProduct.objects.all().delete()
    ProductArticle.objects.all().delete()  # wave H (H0-10): the articles of the mill, their formats stay
    AuditEvent.objects.all().delete()
    # numbering restarts too (ticket numbers per campaign, positions, customer numbers)
    Counter.objects.all().delete()
    Campaign.objects.all().delete()


E2E_PRICE_LIST_NAME = "Listino E2E"
E2E_PRICE_ITEMS = (
    # code, kind, name, unit, member price, non-member price (EUR per unit, VAT excluded)
    ("MOL", PriceListItem.KIND_MILLING, "Molitura", PriceListItem.UNIT_KG, "0.1500", "0.2000"),
    ("LAV", PriceListItem.KIND_WASHING, "Lavaggio", PriceListItem.UNIT_QUINTAL, "1.0000", "1.5000"),
    ("LAT5", PriceListItem.KIND_CONTAINER, "Latta da 5 L", PriceListItem.UNIT_PIECE, "4.0000", "4.0000"),
    ("STO", PriceListItem.KIND_STORAGE, "Stoccaggio", PriceListItem.UNIT_KG_MONTH, "0.0500", "0.0500"),
)


def seed_e2e_price_list():
    """The "Listino E2E" (F3), valid from the start of the current campaign: milling per kg
    at the seed's prices (member 0.15, non-member 0.20, so the totals stay as before), washing
    per quintal, a 5 L tin per piece, storage per kg and month; no automatic line and no
    minimum. Molenda (F6): 10 % of the oil, oil valued 9.00 EUR/kg."""
    _label, campaign_start, _end = Campaign.bounds_for(timezone.localdate())
    price_list = PriceList.objects.create(
        name=E2E_PRICE_LIST_NAME,
        valid_from=campaign_start,
        notes="Seed E2E",
        molenda_mode=PriceList.MOLENDA_PERCENT,
        molenda_percent=Decimal("10.00"),
        oil_value_per_kg=Decimal("9.00"),
    )
    for position, (code, kind, name, unit, member, non_member) in enumerate(E2E_PRICE_ITEMS):
        PriceListItem.objects.create(
            price_list=price_list, code=code, kind=kind, name=name, unit=unit,
            price_member=Decimal(member), price_non_member=Decimal(non_member), position=position,
        )
    return price_list


# the fixtures of "today" span 4 hours of deliveries, given as minutes from the first one
TODAY_SPAN_MINUTES = 240


def _seed_today_at(minutes, now):
    """When a fixture of "today" happened: always today and always before the seed.

    Fixed hours (06:00 onwards) are in the future when the seed runs just after midnight, and then a
    weighing created by a test is the oldest of the day and sorts past the first page. The fixtures
    keep their order inside a window that ends a minute before the seed, squeezed after midnight.
    """
    # in UTC: aware arithmetic in Europe/Rome is wall-clock time, wrong on the nights the clock
    # changes; "today" is the seed's own day, not the one at each call (a seed across midnight)
    now = now.astimezone(dt_timezone.utc)
    start_of_today = timezone.make_aware(datetime.combine(timezone.localdate(now), time(0))).astimezone(dt_timezone.utc)
    window_end = max(start_of_today, now - timedelta(minutes=1))
    window_start = max(start_of_today, window_end - timedelta(minutes=TODAY_SPAN_MINUTES))
    return window_start + (window_end - window_start) * minutes / TODAY_SPAN_MINUTES


def _ensure_e2e_user(username, role, password):
    """An E2E account: first name "E2E", the role as last name, the seed's password."""
    return ensure_user(username, role, password, first_name="E2E", last_name=role)


@transaction.atomic
def seed_e2e(password=DEFAULT_E2E_PASSWORD):
    wipe_operational_data()

    for username, role in E2E_USERS:
        _ensure_e2e_user(username, role, password)
    for username, role, email in E2E_SSO_EMAIL_USERS:
        user = _ensure_e2e_user(username, role, password)
        User.objects.filter(pk=user.pk).update(email=email)
    SSOIdentity.objects.filter(user__username__in=[username for username, _, _ in E2E_SSO_EMAIL_USERS]).delete()

    config = AppConfiguration.get_current()
    config.member_price_per_kg = Decimal("0.15")
    config.non_member_price_per_kg = Decimal("0.20")
    config.milling_capacity = 1
    config.milling_due_days = 4
    config.oil_density_kg_per_l = oil_service.DEFAULT_DENSITY
    config.expected_yield_percent = None
    config.save()
    seed_e2e_price_list()

    base_address = {
        "street_type": "Via",
        "street_name": "Olivi",
        "city": "Bari",
        "province": "BA",
        "postal_code": "70121",
        "comune_code": "072006",
        "country_code": "IT",
    }
    specs = [
        dict(customer_number="C0001", first_name="Mario", last_name="Rossi", full_name="Mario Rossi",
             tax_code="RSSMRA80A01H501U", birth_date="1980-01-01", mobile="+393331234567", is_member=True,
             street_number="1"),
        dict(customer_number="C0002", first_name="Anna", middle_name="Maria", last_name="De Luca",
             full_name="Anna Maria De Luca", is_member=False, street_number="2", email="anna.deluca@example.com"),
        dict(customer_number="C0003", first_name="Giuseppe", last_name="D'Angelo", full_name="Giuseppe D'Angelo",
             birth_date="1975-03-15", is_member=True, street_number="3"),
        dict(customer_number="C0004", full_name="Società Agricola Olivi del Sud S.r.l.", vat_number="12345678903",
             customer_type=2, is_member=False, street_number="4"),
        dict(customer_number="C0005", first_name="Zoë", last_name="Ünal", full_name="Zoë Ünal", is_member=False,
             street_number="5", city="München", province="", postal_code="80331", comune_code="", country_code="DE"),
        # C0009: dedicated fixture for the G4 public-unlock lockout test.
        # Do NOT use this customer in other specs; it will have unlock_failures mutated by G4.
        dict(customer_number="C0009", first_name="Giovanna", last_name="Quarti", full_name="Giovanna Quarti",
             birth_date="1980-06-15", is_member=False, street_number="9"),
    ]
    _named_numbers = {s["customer_number"] for s in specs}
    customers = {}
    for spec in specs:
        data = {**base_address, **spec}
        customers[spec["customer_number"]] = Customer.objects.create(**data)
    for index in range(6, 6 + E2E_FILLER_CUSTOMERS):
        number = f"C{index:04d}"
        if number in _named_numbers:
            continue  # already created as a named customer above
        customers[number] = Customer.objects.create(
            customer_number=number,
            first_name="Cliente",
            last_name=f"E2E {index:02d}",
            full_name=f"Cliente E2E {index:02d}",
            street_number=str(index),
            **base_address,
        )

    def price_for(customer):
        if customer is None:
            return None
        return config.member_price_per_kg if customer.is_member else config.non_member_price_per_kg

    weighing_specs = [
        # key, customer, minutes after the first delivery of today (_seed_today_at), net kg, validated
        ("W1", "C0001", 0, "312.500", True),    # validated, not queued -> suggestion
        ("W2", "C0001", 20, "187.250", True),   # second delivery of the same customer
        ("W3", "C0002", 40, "240.000", False),  # pending validation
        ("W4", None, 60, "150.000", False),     # unassigned (no customer)
        ("W5", "C0003", 80, "410.000", True),   # -> ticket queued
        ("W6", "C0004", 100, "520.000", True),  # -> ticket milling
        ("W7", "C0005", 120, "275.000", True),  # -> ticket completed (ready for pickup)
        ("W8", "C0002", 140, "198.000", True),  # -> ticket collected
        # WG4: dedicated weighing for the G4 public-unlock lockout test (C0009 / Giovanna Quarti).
        # Do NOT reuse in other specs — G4 mutates the public_token and unlock_failures.
        ("WG4", "C0009", 85, "320.000", True),
        # Four weighings without a customer, reserved for WP6 (C1 assign-customer flow).
        # Via the API, manual weighings require a customer; these are created directly here.
        ("W9",  None, 160, "180.000", False),
        ("W10", None, 180, "220.000", False),
        ("W11", None, 200, "195.000", False),
        ("W12", None, 220, "210.000", False),
    ]
    weighings = {}
    seeded_at = timezone.now()
    for key, customer_number, minutes, net_kg, validated in weighing_specs:
        customer = customers.get(customer_number) if customer_number else None
        occurred_at = _seed_today_at(minutes, seeded_at)
        weighings[key] = Weighing.objects.create(
            customer=customer,
            source="e2e",
            source_ref=f"e2e-{key}",
            occurred_at=occurred_at,
            net_kg=Decimal(net_kg),
            tare_kg=Decimal("11.000"),
            movement_type=1,
            applied_price_per_kg=price_for(customer),
            is_validated=validated,
            validated_at=min(occurred_at + timedelta(minutes=5), seeded_at) if validated else None,
        )

    ticket_specs = [
        # queue number, weighing, status, batch (started and completed in minutes of _seed_today_at, liters): after
        # the weighing of the partita, one at a time on the mill's line; #2 started within the half hour before the seed
        (1, "W5", QueueTicket.STATUS_QUEUED, None),
        (2, "W6", QueueTicket.STATUS_MILLING, (215, None, "0.00")),
        (3, "W7", QueueTicket.STATUS_COMPLETED, (145, 175, "41.25")),
        (4, "W8", QueueTicket.STATUS_COLLECTED, (180, 210, "29.70")),
        # queue_number=6: G4 lockout test fixture — not shared with other specs.
        (6, "WG4", QueueTicket.STATUS_QUEUED, None),
    ]
    batches = {}
    for queue_number, weighing_key, status_code, batch_spec in ticket_specs:
        weighing = weighings[weighing_key]
        ticket = create_partita(
            weighing.customer,
            [weighing],
            queue_number=queue_number,
            status=status_code,
            milling_due_date=milling_due_date([weighing]),  # the queue's own rule (0 days = none)
        )
        if batch_spec:
            started, completed, liters = batch_spec
            batch = MillingBatch(
                ticket=ticket,
                started_at=_seed_today_at(started, seeded_at),
                completed_at=_seed_today_at(completed, seeded_at) if completed is not None else None,
                notes="Seed E2E",
            )
            # the oil in kilos too (F1): 41.25 L -> 37.79 kg at the default density
            oil_service.record(batch, olives_kg=ticket.olives_kg, oil_liters=Decimal(liters), density=oil_service.DEFAULT_DENSITY)
            batch.save()
            batches[weighing_key] = batch

    # A partita collected 3 days ago: inside the "active" scope (2-day window) it would appear
    # on the board; at 3 days it only appears in the Archive tab (D9). Weighed, milled and collected
    # in the three hours before (in UTC: exact hours on the nights the clock changes).
    archive_customer = customers["C0001"]
    three_days_ago = seeded_at.astimezone(dt_timezone.utc) - timedelta(days=3)
    archive_weighed_at = three_days_ago - timedelta(hours=3)
    w_archive_extra = Weighing.objects.create(
        customer=archive_customer,
        source="e2e",
        source_ref="e2e-W-arch",
        occurred_at=archive_weighed_at,
        net_kg=Decimal("150.000"),
        tare_kg=Decimal("11.000"),
        movement_type=1,
        applied_price_per_kg=price_for(archive_customer),
        is_validated=True,
        validated_at=archive_weighed_at + timedelta(minutes=5),
    )
    archive_ticket = create_partita(
        archive_customer,
        [w_archive_extra],
        queue_number=5,
        status=QueueTicket.STATUS_COLLECTED,
        milling_due_date=None,
        # Use the campaign that contains the archive's weighing, not necessarily the current one
        # (important if the E2E run straddles a campaign boundary, e.g. around July 1).
        campaign=Campaign.for_date(timezone.localdate(archive_weighed_at)),
    )
    archive_batch = MillingBatch(
        ticket=archive_ticket,
        started_at=three_days_ago - timedelta(hours=2),
        completed_at=three_days_ago - timedelta(hours=1),
        notes="Seed E2E archivio",
    )
    oil_service.record(archive_batch, olives_kg=archive_ticket.olives_kg, oil_liters=Decimal("13.75"), density=oil_service.DEFAULT_DENSITY)
    archive_batch.save()
    # Force updated_at to be 3 days ago so the ticket falls in the archived scope (> 2 days old).
    # auto_now=True is bypassed by .update() which writes directly.
    QueueTicket.objects.filter(pk=archive_ticket.pk).update(updated_at=three_days_ago)

    # A customer created via quick_create (only first + last name, no address).
    # The serializer sets data_quality.needs_correction=True when the address is missing (C2).
    quick_customer = Customer.objects.create(
        customer_number="C0061",
        first_name="Rapido",
        last_name="Test",
        full_name="Rapido Test",
        # no address fields, no tax_code: intentional (quick_create path)
    )
    customers["C0061"] = quick_customer

    # sian_code: the containers of the SIAN register (ANAGSILO, wave E): S1 and S2
    north = StorageTank.objects.create(
        code="T001", name="Botte Nord", capacity_liters=Decimal("1200.00"), material="Acciaio inox",
        location="Magazzino nord", status=StorageTank.STATUS_IN_USE, sian_code="S1",
    )
    StorageTank.objects.create(
        code="T002", name="Botte Sud", capacity_liters=Decimal("900.00"), material="Acciaio inox",
        location="Magazzino sud", status=StorageTank.STATUS_AVAILABLE, sian_code="S2",
    )
    _legacy_movement(
        storage_tank=north,
        milling_batch=batches["W7"],
        movement_type=TankMovement.TYPE_LOAD,
        liters=batches["W7"].oil_liters,
        moved_at=batches["W7"].completed_at,
        notes="Carico seed E2E",
    )

    return {
        "users": [username for username, _ in E2E_USERS],
        "customers": len(customers),
        "weighings": len(weighings) + 1,  # +1 for the archive weighing (e2e-W-arch)
        "queue_tickets": len(ticket_specs) + 1,  # +1 for the archive ticket (queue_number=5)
        "storage_tanks": 2,
        "price_lists": 1,
    }


@transaction.atomic
def seed_extended(actor=None):
    """Large pseudo-random history (deterministic RNG) for manual testing and demos."""
    wipe_operational_data()

    rng = random.Random(42)
    now = timezone.now()
    app_config = AppConfiguration.get_current()
    member_price = Decimal(str(getattr(app_config, "member_price_per_kg", 0) or 0))
    non_member_price = Decimal(str(getattr(app_config, "non_member_price_per_kg", 0) or 0))

    first_names = [
        "Mario", "Lucia", "Anna", "Paolo", "Giulia", "Marco", "Sara", "Franco", "Elena", "Stefano",
        "Lorenzo", "Chiara", "Davide", "Marta", "Giorgio", "Silvia", "Andrea", "Valeria", "Pietro", "Irene",
    ]
    last_names = [
        "Rossi", "Bianchi", "Verdi", "Russo", "Gallo", "Costa", "Ferrari", "Greco", "Marino", "Esposito",
        "Conti", "De Luca", "Longo", "Sala", "Pellegrini", "Moretti", "Barbieri", "Vitale", "Messina", "Orlando",
    ]

    customers = []
    customer_count = 180
    for i in range(customer_count):
        first = first_names[i % len(first_names)]
        last = last_names[(i * 3) % len(last_names)]
        is_member = (i % 4) != 0
        customer = Customer.objects.create(
            customer_number=f"C{i + 1:04d}",
            first_name=first,
            last_name=last,
            full_name=f"{first} {last}",
            tax_code="" if i % 5 == 0 else f"TAX{i + 1:012d}"[:16],
            vat_number="" if i % 5 != 0 else f"{(i + 1):011d}",
            street_type="Via",
            street_name=f"Frantoio {1 + (i % 35)}",
            street_number=str((i % 120) + 1),
            street_snc=False,
            address=f"Via Frantoio {(i % 35) + 1}",
            city="",
            province="",
            is_member=is_member,
        )
        customers.append(customer)

    historical_days = 270
    weighings = []
    queue_tickets = []
    milling_batches = []
    today = timezone.localdate()

    queue_number = 1
    for offset in range(historical_days):
        day = today - timedelta(days=(historical_days - 1 - offset))
        day_base = datetime(day.year, day.month, day.day, 6, 0, 0, tzinfo=now.tzinfo)
        daily_records = 6 + ((offset * 7) % 9)

        for slot in range(daily_records):
            customer = customers[(offset * 13 + slot * 7) % customer_count]
            net_kg = Decimal(str(round(rng.uniform(90, 420), 3)))
            tare_kg = Decimal(str(round(rng.uniform(4.8, 7.5), 3)))
            occurred_at = day_base + timedelta(minutes=slot * 48 + (offset % 9))
            default_price = member_price if customer.is_member else non_member_price

            weighing = Weighing.objects.create(
                customer=customer,
                source="scale",
                source_ref=f"hist-{offset:03d}-{slot:02d}",
                occurred_at=occurred_at,
                net_kg=net_kg,
                tare_kg=tare_kg,
                movement_type=1,
                applied_price_per_kg=default_price,
                is_validated=True,
                validated_at=occurred_at + timedelta(minutes=5),
                validated_by=actor,
            )
            weighings.append(weighing)

            if offset >= (historical_days - 45):
                if offset >= (historical_days - 1):
                    if slot < 6:
                        status_code = QueueTicket.STATUS_QUEUED
                    elif slot < 8:
                        status_code = QueueTicket.STATUS_MILLING
                    else:
                        status_code = QueueTicket.STATUS_COMPLETED
                else:
                    status_code = QueueTicket.STATUS_COLLECTED if slot % 4 == 0 else QueueTicket.STATUS_COMPLETED

                ticket = create_partita(
                    customer,
                    [weighing],
                    queue_number=queue_number,
                    status=status_code,
                    milling_due_date=milling_due_date([weighing]),
                )
                queue_tickets.append(ticket)
                queue_number += 1

                if status_code in {QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED}:
                    liters = (net_kg * Decimal(str(round(rng.uniform(0.12, 0.19), 3)))).quantize(Decimal("0.01"))
                    oil = oil_service.normalize(oil_liters=liters, density=oil_service.DEFAULT_DENSITY)
                    batch = MillingBatch.objects.create(
                        ticket=ticket,
                        started_at=occurred_at + timedelta(hours=2),
                        completed_at=(occurred_at + timedelta(hours=4)) if status_code != QueueTicket.STATUS_MILLING else None,
                        oil_liters=liters,
                        oil_kg=oil.oil_kg,
                        oil_density_kg_per_l=oil.density,
                        oil_measured_unit=oil.unit,
                        oil_yield_l_per_kg=(liters / net_kg).quantize(Decimal("0.001")) if net_kg > 0 else None,
                        notes="Seed storico validato",
                    )
                    milling_batches.append(batch)

    tanks = [
        StorageTank.objects.create(
            code="T001", name="Botte Nord", capacity_liters=Decimal("1200.00"), material="Acciaio inox",
            location="Magazzino nord", status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T002", name="Botte Sud", capacity_liters=Decimal("900.00"), material="Acciaio inox",
            location="Magazzino sud", status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T003", name="Botte Riserva", capacity_liters=Decimal("700.00"), material="Acciaio inox",
            location="Magazzino est", status=StorageTank.STATUS_AVAILABLE,
        ),
    ]

    tank_movements_created = 0
    tank_levels = {tank.id: Decimal("0.00") for tank in tanks}
    for idx, batch in enumerate(milling_batches[:140]):
        tank = tanks[idx % len(tanks)]
        moved_at = batch.completed_at or batch.started_at or now
        # never let a tank exceed its capacity: simulate a collection/unload first if needed
        if tank_levels[tank.id] + batch.oil_liters > tank.capacity_liters:
            _legacy_movement(
                storage_tank=tank,
                movement_type=TankMovement.TYPE_UNLOAD,
                liters=tank_levels[tank.id],
                moved_at=moved_at,
                notes="Scarico da seed storico",
            )
            tank_movements_created += 1
            tank_levels[tank.id] = Decimal("0.00")

        _legacy_movement(
            storage_tank=tank,
            milling_batch=batch,
            movement_type=TankMovement.TYPE_LOAD,
            liters=batch.oil_liters,
            moved_at=moved_at,
            notes="Carico da seed storico",
        )
        tank_levels[tank.id] += batch.oil_liters
        tank_movements_created += 1

    if weighings:
        recent_total_kg = sum((w.net_kg for w in weighings[-60:]), Decimal("0"))
        app_config.expected_kg_per_day = (recent_total_kg / Decimal("60")).quantize(Decimal("0.01"))
        app_config.expected_kg_per_hour = (app_config.expected_kg_per_day / Decimal("12")).quantize(Decimal("0.01"))
    else:
        app_config.expected_kg_per_day = Decimal("0.00")
        app_config.expected_kg_per_hour = Decimal("0.00")
    app_config.save(update_fields=["expected_kg_per_day", "expected_kg_per_hour", "updated_at"])

    return {
        "status": "seed_complete",
        "mode": "test_extended",
        "message": "Dataset test esteso creato con storico validato.",
        "customers_created": len(customers),
        "weighings_created": len(weighings),
        "validated_weighings_created": len(weighings),
        "queue_tickets_created": len(queue_tickets),
        "milling_batches_created": len(milling_batches),
        "storage_tanks_created": len(tanks),
        "tank_movements_created": tank_movements_created,
        "historical_days": historical_days,
    }
