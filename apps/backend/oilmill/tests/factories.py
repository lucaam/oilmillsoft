"""factory_boy factories shared by the backend test-suite."""

from datetime import timedelta
from decimal import Decimal

import factory
from django.contrib.auth import get_user_model
from django.utils import timezone

from oilmill.models import (
    Campaign,
    Cultivar,
    Customer,
    CustomerNotification,
    DeliveryReceipt,
    MillingBatch,
    NotificationTemplate,
    OilSettlement,
    PartitaCharge,
    PriceList,
    PriceListItem,
    QueueTicket,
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
    occurred_at = factory.LazyFunction(timezone.now)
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
    started_at = factory.LazyFunction(timezone.now)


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
    last_printed_at = factory.LazyFunction(timezone.now)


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
