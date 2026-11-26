"""factory_boy factories shared by the backend test-suite."""

import hashlib
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

import factory

# Times: `factory.LazyFunction(lambda: timezone.now())`, never `LazyFunction(timezone.now)`: the latter
# captures the function at import, so a test that patches timezone.now (sian_helpers.setup_time)
# would get objects dated with the real clock and fail on another day.
from django.contrib.auth import get_user_model
from django.utils import timezone

from oilmill.models import (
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
    Cultivar,
    Customer,
    CustomerCampaignProfile,
    CustomerNotification,
    DeliveryNote,
    DeliveryNoteLine,
    DeliveryReceipt,
    FiscalDocument,
    FiscalDocumentCredit,
    MillingBatch,
    NotificationTemplate,
    OilCorrection,
    OilSettlement,
    PackagingFormat,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    PriceList,
    PriceListItem,
    QueueTicket,
    ReconciliationItem,
    RegulatoryThreshold,
    SianOperation,
    SianOperationCode,
    SianSubmission,
    StorageTank,
    TankMovement,
    UserProfile,
    Weighing,
    WeighingParcel,
)

User = get_user_model()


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
    # unique dates: the campaign start, then one day later for each further list
    valid_from = factory.Sequence(lambda n: Campaign.bounds_for(timezone.localdate())[1] + timedelta(days=n))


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
    """Numbers come from the factory sequence here; the receipt service allocates them."""

    class Meta:
        model = DeliveryReceipt

    weighing = factory.SubFactory(WeighingFactory)
    campaign = factory.LazyAttribute(lambda obj: Campaign.for_date(timezone.localtime(obj.weighing.occurred_at).date()))
    number = factory.Sequence(lambda n: n + 1)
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
    number = factory.Sequence(lambda n: f"0012-{n:04d}")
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
    """A lot ``L26-<n>`` of the request's customer: 137.40 kg out of a tank into 150.00 L (density
    0.9160), with its ``bottling_unload`` movement (as services.stock writes it: unload, direction
    −1, the owner, kg and litres). Its lines: BottlingRunLineFactory."""

    class Meta:
        model = BottlingRun

    order = factory.SubFactory(BottlingOrderFactory)
    owner = factory.LazyAttribute(lambda obj: obj.order.customer)
    tank = factory.SubFactory(StorageTankFactory)
    lot_year = 2026
    lot_number = factory.Sequence(lambda n: n + 1)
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
    """An issued delivery note of today, numbered in its year by the factory sequence (the service
    allocates the numbers); its lines: DeliveryNoteLineFactory."""

    class Meta:
        model = DeliveryNote

    issued_on = factory.LazyFunction(timezone.localdate)
    year = factory.LazyAttribute(lambda obj: obj.issued_on.year)
    number = factory.Sequence(lambda n: n + 1)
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
