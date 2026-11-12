"""factory_boy factories shared by the backend test-suite."""

from datetime import timedelta
from decimal import Decimal

import factory
from django.contrib.auth import get_user_model
from django.utils import timezone

from oilmill.models import Customer, QueueTicket, UserProfile, Weighing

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
