"""factory_boy factories shared by the backend test-suite."""

import base64
import hashlib
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

import factory

# Times: `factory.LazyFunction(lambda: timezone.now())`, never `LazyFunction(timezone.now)`: the latter
# captures the function at import, so a test that patches timezone.now (sian_helpers.setup_time)
# would get objects dated with the real clock and fail on another day.
from django.contrib.auth import get_user_model
from django.db.models import Max
from django.utils import timezone

from oilmill.models import (
    ACCOUNT_OWN,
    AdminPolicy,
    BottlingOrder,
    BottlingOrderLine,
    BottlingRun,
    BottlingRunLine,
    ByProduct,
    ByProductMovement,
    ByProductSale,
    ByProductSaleLine,
    Campaign,
    ComplianceDocument,
    Cultivar,
    Customer,
    CustomerCampaignProfile,
    CustomerNotification,
    DeliveryNote,
    DeliveryNoteLine,
    DeliveryReceipt,
    EInvoice,
    EInvoiceLine,
    EInvoiceReceipt,
    EInvoiceSeries,
    FinishedGoodsMovement,
    FiscalDocument,
    FiscalDocumentCredit,
    FiscalRegimeCode,
    HaccpEntry,
    HaccpRegisterType,
    Laboratory,
    MillingBatch,
    MillingTemperatureReading,
    NonConformity,
    NotificationTemplate,
    OilAnalysis,
    OilCorrection,
    OilQualityLimit,
    OilSample,
    OilSettlement,
    OliveIntake,
    PackagingFormat,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    PomaceInventory,
    PomaceMovement,
    PriceList,
    PriceListItem,
    ProcessingLine,
    ProductArticle,
    ProtectedFile,
    PushSubscription,
    QueueTicket,
    ReconciliationItem,
    RegulatoryThreshold,
    SianOperation,
    SianOperationCode,
    SianSubmission,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingNoticePlot,
    SpreadingParcel,
    SpreadingRuleSet,
    StorageTank,
    SupplierPayment,
    SupplierPaymentAllocation,
    TankMovement,
    TastingPanel,
    TaxLegalReference,
    UserProfile,
    VatNatureCode,
    VegetationWaterContainer,
    VegetationWaterMovement,
    Weighing,
    WeighingParcel,
)
from oilmill.services import bottling, delivery_notes, numbering, receipts
from oilmill.services.einvoicing import issue

User = get_user_model()


def _allocate(key, rows, field="number"):
    """The next number of ``key`` as the services allocate it (the counter, above the highest of
    ``rows``): a factory and a service never give the same number, in whatever order they run."""
    return numbering.allocate(key, floor=rows.aggregate(top=Max(field))["top"] or 0)


class UserFactory(factory.django.DjangoModelFactory):
    """User with a UserProfile in the given role: ``UserFactory(role="office")``."""

    class Meta:
        model = User
        skip_postgeneration_save = True

    username = factory.Sequence(lambda n: f"user{n}")
    email = factory.LazyAttribute(lambda obj: f"{obj.username}@example.com")
    password = factory.PostGenerationMethodCall("set_password", "Password123!")

    @factory.post_generation
    def role(self, create, extracted, **kwargs):
        if not create:
            return
        profile, _ = UserProfile.objects.get_or_create(user=self)
        profile.role = extracted or UserProfile.ROLE_VIEWER
        profile.is_active = True
        profile.save(update_fields=["role", "is_active", "updated_at"])
        self.save()


class CustomerFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Customer

    customer_number = factory.Sequence(lambda n: f"T{n:05d}")
    first_name = "Mario"
    last_name = factory.Sequence(lambda n: f"Rossi{n}")
    full_name = factory.LazyAttribute(lambda obj: f"{obj.first_name} {obj.last_name}")
    street_type = "Via"
    street_name = "Roma"
    street_number = "1"
    city = "Bari"
    province = "BA"
    postal_code = "70121"


class WeighingFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Weighing

    customer = factory.SubFactory(CustomerFactory)
    source = "test"
    source_ref = factory.Sequence(lambda n: f"test-{n}")
    occurred_at = factory.LazyFunction(lambda: timezone.now())
    net_kg = Decimal("250.000")
    tare_kg = Decimal("11.000")
    is_validated = True
    validated_at = factory.LazyAttribute(lambda obj: obj.occurred_at + timedelta(minutes=5) if obj.is_validated else None)


class QueueTicketFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = QueueTicket
        skip_postgeneration_save = True  # the hook saves the weighings, not the ticket

    customer = factory.SubFactory(CustomerFactory)
    # queue_number/campaign/position: allocated by QueueTicket.save() like in production
    # (pass queue_number=... only when a test needs a specific number)
    status = QueueTicket.STATUS_QUEUED
    olives_kg = Decimal("250.00")

    @factory.post_generation
    def weighings(self, create, extracted, **kwargs):
        """``QueueTicketFactory(weighings=[w1, w2])``: the deliveries of the partita."""
        if create and extracted:
            for weighing in extracted:
                weighing.queue_ticket = self
                weighing.save(update_fields=["queue_ticket"])


class MillingBatchFactory(factory.django.DjangoModelFactory):
    """A started milling without oil; record the oil with services.oil (or pass its fields)."""

    class Meta:
        model = MillingBatch

    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_MILLING)
    started_at = factory.LazyFunction(lambda: timezone.now())


# --- Phase 2 (docs/specs/fase-2-funzioni-competitor.md §4) -----------------------------------


class CultivarFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Cultivar
        django_get_or_create = ("name",)  # the seeded list (migration 0051) may have it

    name = factory.Sequence(lambda n: f"Cultivar {n}")


class WeighingParcelFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = WeighingParcel

    weighing = factory.SubFactory(WeighingFactory)
    comune_code = "072006"  # Bari (ISTAT)
    foglio = "12"
    particella = factory.Sequence(lambda n: str(100 + n))


class PriceListFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = PriceList

    name = factory.Sequence(lambda n: f"Listino {n}")
    # unique dates in the past, each list a day after the previous one: in force today however long the session
    valid_from = factory.Sequence(lambda n: date(2000, 7, 1) + timedelta(days=n))


class PriceListItemFactory(factory.django.DjangoModelFactory):
    """Milling per kg by default (one active milling item per list: pass ``kind`` for others)."""

    class Meta:
        model = PriceListItem

    price_list = factory.SubFactory(PriceListFactory)
    kind = PriceListItem.KIND_MILLING
    code = factory.Sequence(lambda n: f"V{n:03d}")
    name = "Molitura"
    unit = PriceListItem.UNIT_KG
    price_member = Decimal("0.1500")
    price_non_member = Decimal("0.2000")


class PartitaChargeFactory(factory.django.DjangoModelFactory):
    """A manual line of a completed partita: 3 tins at 4.00 EUR."""

    class Meta:
        model = PartitaCharge

    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_COMPLETED)
    item = factory.SubFactory(
        PriceListItemFactory,
        kind=PriceListItem.KIND_CONTAINER,
        name="Latta da 5 L",
        unit=PriceListItem.UNIT_PIECE,
        price_member=Decimal("4.0000"),
        price_non_member=Decimal("4.0000"),
    )
    description = factory.LazyAttribute(lambda obj: obj.item.name if obj.item else "Riga")
    unit = factory.LazyAttribute(lambda obj: obj.item.unit if obj.item else PriceListItem.UNIT_PIECE)
    quantity = Decimal("3.000")
    unit_price = factory.LazyAttribute(lambda obj: obj.item.price_non_member if obj.item else Decimal("4.0000"))
    amount = factory.LazyAttribute(lambda obj: (obj.quantity * obj.unit_price).quantize(Decimal("0.01")))


class DeliveryReceiptFactory(factory.django.DjangoModelFactory):
    """Numbered from the counter of its campaign, as services.receipts."""

    class Meta:
        model = DeliveryReceipt

    weighing = factory.SubFactory(WeighingFactory)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(timezone.localtime(obj.weighing.occurred_at).date()))
    number = factory.LazyAttribute(
        lambda obj: _allocate(receipts.receipt_key(obj.campaign), DeliveryReceipt.objects.filter(campaign=obj.campaign)))
    print_count = 1
    last_printed_at = factory.LazyFunction(lambda: timezone.now())


class OilSettlementFactory(factory.django.DjangoModelFactory):
    """The delivery of a collected partita, paid in cash."""

    class Meta:
        model = OilSettlement

    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_COLLECTED)
    payment_mode = OilSettlement.PAYMENT_CASH
    oil_produced_kg = Decimal("37.79")
    oil_returned_kg = Decimal("37.79")
    amount_total = Decimal("55.00")
    amount_due_cash = Decimal("55.00")


class NotificationTemplateFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = NotificationTemplate
        django_get_or_create = ("event", "channel", "language")  # migration 0056 seeds oil_ready

    event = NotificationTemplate.EVENT_OIL_READY
    channel = NotificationTemplate.CHANNEL_SMS
    language = "it"
    body = "{mill_name}: olio pronto, {oil_kg} kg."


class CustomerNotificationFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = CustomerNotification

    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_COMPLETED)
    event = NotificationTemplate.EVENT_OIL_READY
    channel = NotificationTemplate.CHANNEL_SMS
    status = CustomerNotification.STATUS_QUEUED


# --- Phase 2, wave E (docs/specs/amministrazione-sian-pacchetti.md §1.6, E0) -------------------


class AdminPolicyFactory(factory.django.DjangoModelFactory):
    """The single AdminPolicy row with the given fields, the others as they are:
    ``AdminPolicyFactory(self_use_policy="block", oil_correction_roles="staff")``."""

    class Meta:
        model = AdminPolicy

    @classmethod
    def _create(cls, model_class, *args, **kwargs):
        kwargs.pop("id", None)
        policy, _ = model_class.objects.update_or_create(pk=1, defaults=kwargs)
        return policy


class RegulatoryThresholdFactory(factory.django.DjangoModelFactory):
    """A dated version of a threshold; pass ``code`` (e.g. "CASH_LIMIT") and ``valid_from`` to
    add a version to the seeded ones (migration 0061)."""

    class Meta:
        model = RegulatoryThreshold

    code = factory.Sequence(lambda n: f"TEST_THRESHOLD_{n}")
    value = Decimal("100.0000")
    unit = RegulatoryThreshold.UNIT_KG
    period = RegulatoryThreshold.PERIOD_CAMPAIGN
    valid_from = date(2020, 1, 1)
    source_title = "Fonte di prova"


class CustomerCampaignProfileFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = CustomerCampaignProfile

    customer = factory.SubFactory(CustomerFactory)
    campaign = factory.LazyFunction(Campaign.current)
    oil_destination = CustomerCampaignProfile.DESTINATION_SELF_USE
    fascicolo_status = CustomerCampaignProfile.FASCICOLO_UNKNOWN


class OilCorrectionFactory(factory.django.DjangoModelFactory):
    """A pending correction of a completed milling: 41.25 L → 39.80 L (37.79 → 36.46 kg, 3.52 %),
    above the default four-eyes threshold (2.00 %)."""

    class Meta:
        model = OilCorrection

    batch = factory.SubFactory(
        MillingBatchFactory,
        ticket__status=QueueTicket.STATUS_COMPLETED,
        completed_at=factory.LazyFunction(lambda: timezone.now()),
        oil_liters=Decimal("41.25"),
        oil_kg=Decimal("37.79"),
        oil_density_kg_per_l=Decimal("0.9160"),
        oil_measured_unit=MillingBatch.UNIT_LITERS,
    )
    reason = "Rilettura del contatore della centrifuga"
    measured_unit = MillingBatch.UNIT_LITERS
    before_kg = Decimal("37.79")
    before_liters = Decimal("41.25")
    before_unit = MillingBatch.UNIT_LITERS
    density = Decimal("0.9160")
    after_kg = Decimal("36.46")
    after_liters = Decimal("39.80")
    deviation_percent = Decimal("3.52")
    requires_second_approval = True
    requested_by = factory.SubFactory(UserFactory, role=UserProfile.ROLE_ADMIN)
    requested_by_username = factory.LazyAttribute(lambda obj: obj.requested_by.username if obj.requested_by else "")


class StorageTankFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = StorageTank

    code = factory.Sequence(lambda n: f"B{n:03d}")
    name = factory.Sequence(lambda n: f"Botte {n}")
    capacity_liters = Decimal("1000.00")
    sian_code = factory.Sequence(lambda n: f"S{n + 1}")


class TankMovementFactory(factory.django.DjangoModelFactory):
    """A legacy load of 10.00 L (the generic API's form); pass ``kind``, ``direction``,
    ``owner``, ``kg``... for the movements of services.stock."""

    class Meta:
        model = TankMovement

    storage_tank = factory.SubFactory(StorageTankFactory)
    movement_type = TankMovement.TYPE_LOAD
    liters = Decimal("10.00")
    # the model's default=timezone.now is captured at import: a patched clock would not reach it
    moved_at = factory.LazyFunction(lambda: timezone.now())


class PartitaCreditFactory(factory.django.DjangoModelFactory):
    """The open credit of a collected partita: 55.00 EUR due today."""

    class Meta:
        model = PartitaCredit

    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_COLLECTED)
    customer = factory.LazyAttribute(lambda obj: obj.ticket.customer)
    campaign = factory.LazyAttribute(lambda obj: obj.ticket.campaign)
    amount_due = Decimal("55.00")
    due_date = factory.LazyFunction(timezone.localdate)
    terms_basis = PartitaCredit.TERMS_PRIVATE


class FiscalDocumentFactory(factory.django.DjangoModelFactory):
    """A commercial document of the cash register, 27.00 EUR, issued today."""

    class Meta:
        model = FiscalDocument

    kind = FiscalDocument.KIND_COMMERCIAL
    # a series of its own: never a number of credit_helpers.commercial() nor one a test writes by hand
    number = factory.Sequence(lambda n: f"F012-{n:04d}")
    issued_on = factory.LazyFunction(timezone.localdate)
    amount = Decimal("27.00")
    customer = factory.SubFactory(CustomerFactory)


class PaymentFactory(factory.django.DjangoModelFactory):
    """27.00 EUR in cash received today, without a fiscal document (pass ``fiscal_document``)."""

    class Meta:
        model = Payment

    customer = factory.SubFactory(CustomerFactory)
    received_on = factory.LazyFunction(timezone.localdate)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(obj.received_on))
    amount = Decimal("27.00")
    method = Payment.METHOD_CASH


class PaymentAllocationFactory(factory.django.DjangoModelFactory):
    """27.00 EUR of a payment of the credit's customer allocated to the credit."""

    class Meta:
        model = PaymentAllocation

    credit = factory.SubFactory(PartitaCreditFactory)
    payment = factory.SubFactory(PaymentFactory, customer=factory.SelfAttribute("..credit.customer"))
    amount = Decimal("27.00")


class FiscalDocumentCreditFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = FiscalDocumentCredit

    credit = factory.SubFactory(PartitaCreditFactory)
    document = factory.SubFactory(FiscalDocumentFactory, customer=factory.SelfAttribute("..credit.customer"))
    amount = Decimal("27.00")


class ReconciliationItemFactory(factory.django.DjangoModelFactory):
    """An open ``PAYMENT_WITHOUT_DOCUMENT`` of a payment."""

    class Meta:
        model = ReconciliationItem

    payment = factory.SubFactory(PaymentFactory)
    code = "PAYMENT_WITHOUT_DOCUMENT"
    subject_key = factory.LazyAttribute(lambda obj: f"payment:{obj.payment.id}")
    campaign = factory.LazyAttribute(lambda obj: obj.payment.campaign)
    customer = factory.LazyAttribute(lambda obj: obj.payment.customer)


# --- Phase 2, wave F (docs/specs/amministrazione-sian-pacchetti.md §1.6, F0) -------------------

CENT = Decimal("0.01")


class PackagingFormatFactory(factory.django.DjangoModelFactory):
    """A 5 L can; the codes never clash with the seeded formats (migration 0080: LAT5, BOT100...)."""

    class Meta:
        model = PackagingFormat

    code = factory.Sequence(lambda n: f"FMT{n:03d}")
    name = factory.Sequence(lambda n: f"Formato {n}")
    kind = PackagingFormat.KIND_CAN
    capacity_liters = Decimal("5.000")


class BottlingOrderFactory(factory.django.DjangoModelFactory):
    """An open request of a customer in the current campaign; its lines: BottlingOrderLineFactory."""

    class Meta:
        model = BottlingOrder

    customer = factory.SubFactory(CustomerFactory)
    campaign = factory.LazyFunction(Campaign.current)
    requested_by = factory.SubFactory(UserFactory, role=UserProfile.ROLE_OFFICE)


class BottlingOrderLineFactory(factory.django.DjangoModelFactory):
    """30 units of a 5 L can (150 L expected)."""

    class Meta:
        model = BottlingOrderLine

    order = factory.SubFactory(BottlingOrderFactory)
    format = factory.SubFactory(PackagingFormatFactory)
    quantity = 30


class BottlingRunFactory(factory.django.DjangoModelFactory):
    """A lot ``L<yy>-<n>`` of the request's customer, of the year it is made: 137.40 kg out of a tank
    into 150.00 L (density 0.9160), with its ``bottling_unload`` movement (as services.stock writes
    it: unload, direction −1, the owner, kg and litres). Its lines: BottlingRunLineFactory."""

    class Meta:
        model = BottlingRun

    order = factory.SubFactory(BottlingOrderFactory)
    owner = factory.LazyAttribute(lambda obj: obj.order.customer)
    tank = factory.SubFactory(StorageTankFactory)
    lot_year = factory.LazyAttribute(lambda obj: obj.performed_on.year)
    lot_number = factory.LazyAttribute(
        lambda obj: _allocate(bottling.lot_key(obj.lot_year), BottlingRun.objects.filter(lot_year=obj.lot_year), "lot_number"))
    lot_code = factory.LazyAttribute(lambda obj: f"L{obj.lot_year % 100:02d}-{obj.lot_number:04d}")
    performed_at = factory.LazyFunction(lambda: timezone.now())
    performed_on = factory.LazyAttribute(lambda obj: timezone.localtime(obj.performed_at).date())
    bulk_kg = Decimal("137.40")
    liters_obtained = Decimal("150.00")
    density_implied = Decimal("0.9160")
    tank_movement = factory.SubFactory(
        TankMovementFactory,
        storage_tank=factory.SelfAttribute("..tank"),
        kind=TankMovement.KIND_BOTTLING_UNLOAD,
        movement_type=TankMovement.TYPE_UNLOAD,
        direction=TankMovement.DIRECTION_OUT,
        owner=factory.SelfAttribute("..owner"),
        kg=factory.SelfAttribute("..bulk_kg"),
        liters=factory.SelfAttribute("..liters_obtained"),
        moved_at=factory.SelfAttribute("..performed_at"),  # the bulk leaves the tank when the lot is made
    )
    performed_by = factory.SubFactory(UserFactory, role=UserProfile.ROLE_OFFICE)


class BottlingRunLineFactory(factory.django.DjangoModelFactory):
    """30 units of a 5 L can: 150.00 L."""

    class Meta:
        model = BottlingRunLine

    run = factory.SubFactory(BottlingRunFactory)
    format = factory.SubFactory(PackagingFormatFactory)
    units = 30
    liters = factory.LazyAttribute(lambda obj: (obj.units * obj.format.capacity_liters).quantize(CENT, rounding=ROUND_HALF_UP))


class DeliveryNoteFactory(factory.django.DjangoModelFactory):
    """An issued delivery note of today, numbered from the counter of its year (as
    services.delivery_notes); its lines: DeliveryNoteLineFactory."""

    class Meta:
        model = DeliveryNote

    issued_on = factory.LazyFunction(timezone.localdate)
    year = factory.LazyAttribute(lambda obj: obj.issued_on.year)
    number = factory.LazyAttribute(lambda obj: _allocate(delivery_notes.key(obj.year), DeliveryNote.objects.filter(year=obj.year)))
    customer = factory.SubFactory(CustomerFactory)
    issued_by = factory.SubFactory(UserFactory, role=UserProfile.ROLE_OFFICE)


class DeliveryNoteLineFactory(factory.django.DjangoModelFactory):
    """A packaged line: 30 units of a 5 L can (150.00 L) of a lot of the note's customer.
    ``DeliveryNoteLineFactory(bulk=True)``: a bulk line, the customer's ``return_bulk`` of 10.00 kg."""

    class Meta:
        model = DeliveryNoteLine

    class Params:
        bulk = factory.Trait(
            kind=DeliveryNoteLine.KIND_BULK,
            run=None,
            format=None,
            units=None,
            liters=None,
            tank_movement=factory.SubFactory(
                TankMovementFactory,
                kind=TankMovement.KIND_RETURN_BULK,
                movement_type=TankMovement.TYPE_UNLOAD,
                direction=TankMovement.DIRECTION_OUT,
                owner=factory.SelfAttribute("..note.customer"),
                kg=Decimal("10.00"),
                liters=Decimal("10.92"),
            ),
            kg=Decimal("10.00"),
        )

    note = factory.SubFactory(DeliveryNoteFactory)
    kind = DeliveryNoteLine.KIND_PACKAGED
    run = factory.SubFactory(BottlingRunFactory, order__customer=factory.SelfAttribute("...note.customer"))
    format = factory.SubFactory(PackagingFormatFactory)
    units = 30
    liters = factory.LazyAttribute(
        lambda obj: (obj.units * obj.format.capacity_liters).quantize(CENT, rounding=ROUND_HALF_UP) if obj.format is not None else None
    )


class SianOperationCodeFactory(factory.django.DjangoModelFactory):
    """A code of its own (``X<n>``), never one of the seeded ones (migration 0082)."""

    class Meta:
        model = SianOperationCode

    code = factory.Sequence(lambda n: f"X{n}")
    description = factory.Sequence(lambda n: f"Operazione di prova {n}")
    unit = SianOperationCode.UNIT_KG
    third_party = True
    valid_from = date(2014, 1, 1)
    source = "Fonte di prova"


class SianSubmissionFactory(factory.django.DjangoModelFactory):
    """A generated file of the provisional adapter, with its sha256."""

    class Meta:
        model = SianSubmission

    adapter = AdminPolicy.SIAN_DEFAULT_ADAPTER
    adapter_version = "0"
    content = b"PK\x05\x06" + b"\x00" * 18  # an empty ZIP
    filename = factory.Sequence(lambda n: f"sian-stabilimento-20261125-0900-{n}.zip")
    sha256 = factory.LazyAttribute(lambda obj: hashlib.sha256(obj.content).hexdigest())
    line_count = 1


class SianOperationFactory(factory.django.DjangoModelFactory):
    """A third-party draft of today, due in 6 days: 333.50 kg of olives and 48.00 kg of oil of a
    customer, with a code of its own (pass ``code`` for a seeded one)."""

    class Meta:
        model = SianOperation

    code = factory.SubFactory(SianOperationCodeFactory)
    source_key = factory.Sequence(lambda n: f"batch:{n + 1}")
    operation_date = factory.LazyFunction(timezone.localdate)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(obj.operation_date))
    due_date = factory.LazyAttribute(lambda obj: obj.operation_date + timedelta(days=6))
    customer = factory.SubFactory(CustomerFactory)
    is_third_party = True
    olives_kg = Decimal("333.50")
    oil_kg = Decimal("48.00")


class ByProductFactory(factory.django.DjangoModelFactory):
    """A bag of olive pit of 20 kg, not verified yet."""

    class Meta:
        model = ByProduct

    code = factory.Sequence(lambda n: f"NOC{n:03d}")
    name = "Nocciolino sacco 20 kg"
    unit_weight_kg = Decimal("20.000")


class ByProductMovementFactory(factory.django.DjangoModelFactory):
    """A production of 50 bags (1000.00 kg) now."""

    class Meta:
        model = ByProductMovement

    product = factory.SubFactory(ByProductFactory)
    kind = ByProductMovement.KIND_PRODUCTION
    direction = ByProductMovement.DIRECTION_IN
    units = 50
    kg = factory.LazyAttribute(lambda obj: (obj.units * obj.product.unit_weight_kg).quantize(CENT, rounding=ROUND_HALF_UP))
    occurred_at = factory.LazyFunction(lambda: timezone.now())


class ByProductSaleFactory(factory.django.DjangoModelFactory):
    """40.00 EUR in cash today to a passer-by (no customer), the document still to be issued;
    its lines: ByProductSaleLineFactory."""

    class Meta:
        model = ByProductSale

    sold_on = factory.LazyFunction(timezone.localdate)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(obj.sold_on))
    method = Payment.METHOD_CASH
    amount = Decimal("40.00")
    document_pending_reason = "Documento commerciale da emettere"


class ByProductSaleLineFactory(factory.django.DjangoModelFactory):
    """10 bags at 4.0000 EUR, VAT (22 %) included: 40.00 EUR gross."""

    class Meta:
        model = ByProductSaleLine

    sale = factory.SubFactory(ByProductSaleFactory)
    product = factory.SubFactory(ByProductFactory)
    units = 10
    unit_price = Decimal("4.0000")
    amount = factory.LazyAttribute(lambda obj: (obj.units * obj.unit_price).quantize(CENT, rounding=ROUND_HALF_UP))
    vat_rate = Decimal("22.00")
    vat_included = True
    amount_gross = factory.LazyAttribute(
        lambda obj: obj.amount if obj.vat_included else (obj.amount * (1 + obj.vat_rate / 100)).quantize(CENT, rounding=ROUND_HALF_UP)
    )


# --- wave G (docs/specs/parere-ondata-g.md §0, G0) ------------------------------------------------


class ProcessingLineFactory(factory.django.DjangoModelFactory):
    """A three-phase centrifuge line of its own (``LT<n>``), never the seeded ``L1``."""

    class Meta:
        model = ProcessingLine

    code = factory.Sequence(lambda n: f"LT{n}")
    name = factory.Sequence(lambda n: f"Linea di prova {n}")
    extraction_system = ProcessingLine.SYSTEM_CENTRIFUGE_3PH


class ProtectedFileFactory(factory.django.DjangoModelFactory):
    """A small PDF of the protected archive with its size and sha256 (services.archive.store is the
    writer of the application; the factory writes the row as it would)."""

    class Meta:
        model = ProtectedFile

    kind = ProtectedFile.KIND_QUALITY_CERTIFICATE
    content = factory.Sequence(lambda n: b"%PDF-1.4 documento di prova " + str(n).encode())
    filename = factory.Sequence(lambda n: f"documento-{n}.pdf")
    content_type = "application/pdf"
    size_bytes = factory.LazyAttribute(lambda obj: len(obj.content))
    sha256 = factory.LazyAttribute(lambda obj: hashlib.sha256(obj.content).hexdigest())


class LaboratoryFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Laboratory

    name = factory.Sequence(lambda n: f"Laboratorio {n}")
    accreditation_body = "ACCREDIA"
    accreditation_number = factory.Sequence(lambda n: f"{1000 + n}L")


class TastingPanelFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = TastingPanel

    name = factory.Sequence(lambda n: f"Panel {n}")
    recognition_ref = "Elenco MASAF dei comitati di assaggio"


class OilSampleFactory(factory.django.DjangoModelFactory):
    """A classification sample of a customer's oil in a tank (500.00 kg), now, sent to a laboratory."""

    class Meta:
        model = OilSample

    campaign = factory.LazyFunction(Campaign.current)
    code = factory.Sequence(lambda n: f"C-{n + 1:04d}")
    sampled_at = factory.LazyFunction(lambda: timezone.now())
    tank = factory.SubFactory(StorageTankFactory)
    owner = factory.SubFactory(CustomerFactory)
    represented_kg = Decimal("500.00")
    purpose = OilSample.PURPOSE_CLASSIFICATION
    laboratory = factory.SubFactory(LaboratoryFactory)


class OilAnalysisFactory(factory.django.DjangoModelFactory):
    """A test report of the sample's laboratory and a panel: an extra virgin within table A."""

    class Meta:
        model = OilAnalysis

    sample = factory.SubFactory(OilSampleFactory)
    laboratory = factory.LazyAttribute(lambda obj: obj.sample.laboratory)
    panel = factory.SubFactory(TastingPanelFactory)
    report_number = factory.Sequence(lambda n: f"RdP-{n + 1}")
    report_date = factory.LazyFunction(timezone.localdate)
    free_acidity = Decimal("0.30")
    peroxide_value = Decimal("8.0")
    k232 = Decimal("1.90")
    k_ext = Decimal("0.15")
    k_ext_wavelength = OilAnalysis.K270
    delta_k = Decimal("0.002")
    median_defect = Decimal("0.0")
    median_fruity = Decimal("3.5")
    ethyl_esters = Decimal("12")


class OilQualityLimitFactory(factory.django.DjangoModelFactory):
    """A version of its own (from 2030 on, never a seeded one) of a limit of the waxes of the EVO."""

    class Meta:
        model = OilQualityLimit

    parameter = "waxes"
    category = "evo"
    comparison = OilQualityLimit.COMPARE_LTE
    value = Decimal("150.000")
    decimals = 0
    valid_from = factory.Sequence(lambda n: date(2030, 1, 1) + timedelta(days=n))
    source = "Fonte di prova"


class MillingTemperatureReadingFactory(factory.django.DjangoModelFactory):
    """24.5 °C of the paste in the malaxer, by hand, now, on the batch's line."""

    class Meta:
        model = MillingTemperatureReading

    milling_batch = factory.SubFactory(MillingBatchFactory)
    line = factory.SubFactory(ProcessingLineFactory)
    point = MillingTemperatureReading.POINT_MALAXER_PASTE
    measured_at = factory.LazyFunction(lambda: timezone.now())
    celsius = Decimal("24.5")
    source = MillingTemperatureReading.SOURCE_MANUAL


class PomaceInventoryFactory(factory.django.DjangoModelFactory):
    """A count of today: 4700.00 kg against 5000.00 theoretical (a G6 of 300.00)."""

    class Meta:
        model = PomaceInventory

    campaign = factory.LazyFunction(Campaign.current)
    counted_on = factory.LazyFunction(timezone.localdate)
    theoretical_kg = Decimal("5000.00")
    physical_kg = Decimal("4700.00")


class PomaceMovementFactory(factory.django.DjangoModelFactory):
    """The theoretical production of a completed partita: 400.00 kg (1000 kg of olives at 40 %).
    ``PomaceMovementFactory(exit=True)``: 12340.00 kg to a pomace plant (a customer as the
    counterparty)."""

    class Meta:
        model = PomaceMovement

    class Params:
        exit = factory.Trait(
            kind=PomaceMovement.KIND_EXIT,
            direction=PomaceMovement.DIRECTION_OUT,
            kg=Decimal("12340.00"),
            ticket=None,
            destination=PomaceMovement.DESTINATION_POMACE_PLANT,
            counterparty=factory.SubFactory(CustomerFactory),
        )

    kind = PomaceMovement.KIND_THEORETICAL_PRODUCTION
    direction = PomaceMovement.DIRECTION_IN
    kg = Decimal("400.00")
    occurred_at = factory.LazyFunction(lambda: timezone.now())
    campaign = factory.LazyFunction(Campaign.current)
    ticket = factory.SubFactory(QueueTicketFactory, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("1000.00"))


class VegetationWaterContainerFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = VegetationWaterContainer

    code = factory.Sequence(lambda n: f"V{n:03d}")
    name = factory.Sequence(lambda n: f"Vasca {n}")
    volume_m3 = Decimal("50.000")
    comune_code = "072006"


class VegetationWaterMovementFactory(factory.django.DjangoModelFactory):
    """2.000 m³ estimated from a milling, now."""

    class Meta:
        model = VegetationWaterMovement

    container = factory.SubFactory(VegetationWaterContainerFactory)
    kind = VegetationWaterMovement.KIND_PRODUCTION
    direction = VegetationWaterMovement.DIRECTION_IN
    m3 = Decimal("2.000")
    occurred_at = factory.LazyFunction(lambda: timezone.now())
    campaign = factory.LazyFunction(Campaign.current)


class SpreadingRuleSetFactory(factory.django.DjangoModelFactory):
    """A region of its own with the national water limits (50/80, mixed 50), no wet pomace limit."""

    class Meta:
        model = SpreadingRuleSet

    region = factory.Sequence(lambda n: f"test-{n}")
    name = factory.Sequence(lambda n: f"Regole di prova {n}")
    valid_from = date(2020, 1, 1)
    av_traditional_m3_ha = Decimal("50.000")
    av_continuous_m3_ha = Decimal("80.000")
    av_mixed_m3_ha = Decimal("50.000")
    notice_lead_days = 30
    storage_max_days = 30
    year_mode = SpreadingRuleSet.YEAR_ROLLING


class SpreadingParcelFactory(factory.django.DjangoModelFactory):
    """A plot of 2.0000 ha in Bari, held by a customer, without exclusions."""

    class Meta:
        model = SpreadingParcel

    comune_code = "072006"
    sheet = "12"
    parcel = factory.Sequence(lambda n: str(200 + n))
    area_ha = Decimal("2.0000")
    holder = factory.SubFactory(CustomerFactory)


class SpreadingNoticeFactory(factory.django.DjangoModelFactory):
    """A draft notice (AV1) to the mayor of Bari for the spreading from 1/12/2026 to 31/3/2027."""

    class Meta:
        model = SpreadingNotice

    comune_code = "072006"
    recipient = "Sindaco del Comune di Bari"
    rule_set = factory.SubFactory(SpreadingRuleSetFactory)
    year_start = date(2026, 11, 1)
    period_from = date(2026, 12, 1)
    period_to = date(2027, 3, 31)
    form = SpreadingNotice.FORM_AV1


class SpreadingNoticePlotFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = SpreadingNoticePlot

    notice = factory.SubFactory(SpreadingNoticeFactory)
    parcel = factory.SubFactory(SpreadingParcelFactory)
    material = "vegetation_water"
    planned_m3 = Decimal("100.000")


class SpreadingEventFactory(factory.django.DjangoModelFactory):
    """10.000 m³ of vegetation water today on a plot of a notice."""

    class Meta:
        model = SpreadingEvent

    spread_on = factory.LazyFunction(timezone.localdate)
    parcel = factory.SubFactory(SpreadingParcelFactory)
    notice = factory.SubFactory(SpreadingNoticeFactory)
    material = "vegetation_water"
    m3 = Decimal("10.000")


class FiscalRegimeCodeFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = FiscalRegimeCode

    code = "RF01"
    description = "Ordinario"
    valid_from = factory.Sequence(lambda n: date(2020, 1, 1) + timedelta(days=n))


class VatNatureCodeFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = VatNatureCode

    code = "N2.2"
    description = "Non soggette, altri casi"
    valid_from = factory.Sequence(lambda n: date(2020, 1, 1) + timedelta(days=n))


class TaxLegalReferenceFactory(factory.django.DjangoModelFactory):
    """A concept of its own (``test_concept``), never one seeded by migration 0101."""

    class Meta:
        model = TaxLegalReference

    concept = "test_concept"
    text = "art. 34, c. 6, DPR 633/72"
    valid_from = factory.Sequence(lambda n: date(1973, 1, 1) + timedelta(days=n))


class EInvoiceSeriesFactory(factory.django.DjangoModelFactory):
    """A series of its own (``T<nnn>``), never the seeded A and AF."""

    class Meta:
        model = EInvoiceSeries

    code = factory.Sequence(lambda n: f"T{n % 1000:03d}")
    description = "Serie di prova"
    document_types = ["TD01", "TD04", "TD24"]


class EInvoiceFactory(factory.django.DjangoModelFactory):
    """A TD01 draft (no number) for a customer. ``EInvoiceFactory(generated=True)``: generated
    today with its number, XML and FiscalDocument (``source="sdi"``, 104.00 EUR)."""

    class Meta:
        model = EInvoice

    class Params:
        generated = factory.Trait(
            status=EInvoice.STATUS_GENERATED,
            year=factory.LazyAttribute(lambda obj: obj.issued_on.year),
            number=factory.LazyAttribute(lambda obj: _allocate(
                issue.series_key(obj.series, obj.year), EInvoice.objects.filter(series=obj.series, year=obj.year))),
            issued_on=factory.LazyFunction(timezone.localdate),
            schema_version="1.2.3",
            xml_file=factory.SubFactory(ProtectedFileFactory, kind=ProtectedFile.KIND_EINVOICE_XML,
                                        filename=factory.Sequence(lambda n: f"IT01234567890_{n:05d}.xml"),
                                        content_type="application/xml"),
            fiscal_document=factory.SubFactory(
                FiscalDocumentFactory, kind=FiscalDocument.KIND_INVOICE, source=FiscalDocument.SOURCE_SDI,
                amount=Decimal("104.00"), customer=factory.SelfAttribute("..customer"),
            ),
            generated_at=factory.LazyFunction(lambda: timezone.now()),
            taxable_amount=Decimal("100.00"),
            vat_amount=Decimal("4.00"),
            total_amount=Decimal("104.00"),
        )

    document_type = EInvoice.TD01
    series = factory.SubFactory(EInvoiceSeriesFactory)
    customer = factory.SubFactory(CustomerFactory)


class EInvoiceLineFactory(factory.django.DjangoModelFactory):
    """The milling of 500 kg at 0.20 EUR/kg net, 4 % VAT."""

    class Meta:
        model = EInvoiceLine

    einvoice = factory.SubFactory(EInvoiceFactory)
    line_number = factory.Sequence(lambda n: n + 1)
    description = "Molitura olive conto terzi"
    quantity = Decimal("500.000")
    unit_of_measure = "kg"
    unit_price = Decimal("0.20000000")
    total_price = Decimal("100.00")
    vat_rate = Decimal("4.00")


class EInvoiceReceiptFactory(factory.django.DjangoModelFactory):
    """A delivery receipt (RC) of a generated e-invoice, its file in the archive."""

    class Meta:
        model = EInvoiceReceipt

    einvoice = factory.SubFactory(EInvoiceFactory, generated=True)
    kind = EInvoiceReceipt.KIND_RC
    file = factory.SubFactory(ProtectedFileFactory, kind=ProtectedFile.KIND_SDI_RECEIPT, content_type="application/xml",
                              filename=factory.Sequence(lambda n: f"IT01234567890_{n:05d}_RC_001.xml"))
    sha256 = factory.LazyAttribute(lambda obj: obj.file.sha256)


class HaccpRegisterTypeFactory(factory.django.DjangoModelFactory):
    """A register of its own (``test_<n>``), never a seeded one."""

    class Meta:
        model = HaccpRegisterType

    code = factory.Sequence(lambda n: f"test_{n}")
    name = factory.Sequence(lambda n: f"Registro di prova {n}")
    obligation = HaccpRegisterType.GOOD_PRACTICE


class NonConformityFactory(factory.django.DjangoModelFactory):
    """An open non-conformity of 2026 (test_schema_quality_einvoicing_haccp opens one of 2027 beside it),
    numbered from the counter of its year (as services.haccp)."""

    class Meta:
        model = NonConformity

    year = 2026
    number = factory.LazyAttribute(
        lambda obj: _allocate(f"nonconformity:{obj.year}", NonConformity.objects.filter(year=obj.year)))
    opened_at = factory.LazyFunction(lambda: timezone.now())
    description = "Guarnizione del decanter usurata"


class HaccpEntryFactory(factory.django.DjangoModelFactory):
    """An entry with an OK outcome, now."""

    class Meta:
        model = HaccpEntry

    register_type = factory.SubFactory(HaccpRegisterTypeFactory)
    occurred_at = factory.LazyFunction(lambda: timezone.now())
    area = "Gramola 1"
    outcome = HaccpEntry.OUTCOME_OK


class ComplianceDocumentFactory(factory.django.DjangoModelFactory):
    """The self-control plan, version 3, valid for the campaign."""

    class Meta:
        model = ComplianceDocument

    kind = ComplianceDocument.KIND_SELF_CONTROL_PLAN
    title = "Piano di autocontrollo"
    version = "3"
    valid_from = date(2026, 7, 1)
    valid_to = date(2027, 6, 30)


# --- wave H (docs/specs/parere-ondata-h.md §0, H0) ------------------------------------------------


class OwnWeighingFactory(WeighingFactory):
    """A validated delivery of olives that become the mill's (account ``own``), brought by a supplier."""

    account = ACCOUNT_OWN


class OwnQueueTicketFactory(QueueTicketFactory):
    """A partita of the own account (conto proprio): the mill's, no customer."""

    customer = None
    account = ACCOUNT_OWN


class OliveIntakeFactory(factory.django.DjangoModelFactory):
    """The olives of an own weighing bought from its supplier, in the campaign of its delivery."""

    class Meta:
        model = OliveIntake

    weighing = factory.SubFactory(OwnWeighingFactory)
    kind = OliveIntake.KIND_PURCHASE
    supplier = factory.LazyAttribute(lambda obj: obj.weighing.customer)
    kg = factory.LazyAttribute(lambda obj: obj.weighing.net_kg)
    received_at = factory.LazyAttribute(lambda obj: obj.weighing.occurred_at)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(timezone.localtime(obj.received_at).date()))


class SupplierPaymentFactory(factory.django.DjangoModelFactory):
    """800.00 EUR paid today by bank transfer to a supplier."""

    class Meta:
        model = SupplierPayment

    supplier = factory.SubFactory(CustomerFactory)
    paid_on = factory.LazyFunction(timezone.localdate)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(obj.paid_on))
    amount = Decimal("800.00")
    method = SupplierPayment.METHOD_BANK_TRANSFER


class SupplierPaymentAllocationFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = SupplierPaymentAllocation

    intake = factory.SubFactory(OliveIntakeFactory)
    payment = factory.SubFactory(SupplierPaymentFactory, supplier=factory.SelfAttribute("..intake.supplier"))
    amount = Decimal("800.00")


class ProductArticleFactory(factory.django.DjangoModelFactory):
    """An extra virgin oil of the mill in a 5 L can."""

    class Meta:
        model = ProductArticle

    code = factory.Sequence(lambda n: f"ART{n:03d}")
    name = factory.Sequence(lambda n: f"Olio EVO {n}")
    category = "evo"
    format = factory.SubFactory(PackagingFormatFactory)


class MillBottlingRunFactory(BottlingRunFactory):
    """A lot of the mill (H0-11): no request, no owner; its unload of the mill's oil."""

    order = None
    owner = None


class FinishedGoodsMovementFactory(factory.django.DjangoModelFactory):
    """The production of 30 units of a 5 L can of a lot of the mill (150.00 L)."""

    class Meta:
        model = FinishedGoodsMovement

    run = factory.SubFactory(MillBottlingRunFactory)
    format = factory.SubFactory(PackagingFormatFactory)
    units = 30
    liters = factory.LazyAttribute(lambda obj: (obj.format.capacity_liters * obj.units).quantize(Decimal("0.01")))
    kind = FinishedGoodsMovement.KIND_PRODUCTION
    direction = factory.LazyAttribute(lambda obj: FinishedGoodsMovement.DIRECTIONS.get(obj.kind, -1))
    occurred_at = factory.LazyFunction(lambda: timezone.now())


def _base64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


# the keys a browser sends: an uncompressed P-256 point (65 bytes, 0x04 first) and a 16-byte secret
PUSH_P256DH = _base64url(b"\x04" + bytes(range(1, 65)))
PUSH_AUTH = _base64url(bytes(range(16)))


class PushSubscriptionFactory(factory.django.DjangoModelFactory):
    """A browser subscription on an allowed push service (FCM)."""

    class Meta:
        model = PushSubscription

    user = factory.SubFactory(UserFactory, role=UserProfile.ROLE_OFFICE)
    endpoint = factory.Sequence(lambda n: f"https://fcm.googleapis.com/fcm/send/device-{n}")
    p256dh = PUSH_P256DH
    auth = PUSH_AUTH
