"""Customers: creation, update (row lock and If-Match) and deletion, each audited by its actor.

The audit names the changed fields, never their values (personal data)."""

from django.db import transaction
from rest_framework.exceptions import NotFound

from ..models import Customer
from ..preconditions import check_version
from .audit import record as audit
from .numbering import next_customer_number


def _serializer(*args, **kwargs):
    from ..serializers import CustomerSerializer  # serializers import the services

    return CustomerSerializer(*args, **kwargs)


def create(data, *, actor, context=None):
    # the next customer number is allocated in the INSERT's transaction: a failed INSERT gives it back
    serializer = _serializer(data=data, context=context or {})
    serializer.is_valid(raise_exception=True)
    customer_number = (serializer.validated_data.get("customer_number") or "").strip()
    with transaction.atomic():
        customer = serializer.save() if customer_number else serializer.save(customer_number=next_customer_number())
        audit(
            "customer.created",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "version": customer.version},
            actor=actor,
            target=customer,
        )
        return customer


def update(pk, data, *, actor, expected_version=None, partial=True, context=None):
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=pk).first()
        if customer is None:
            raise NotFound("Cliente non trovato.")
        check_version(customer, expected_version)
        serializer = _serializer(customer, data=data, partial=partial, context=context or {})
        serializer.is_valid(raise_exception=True)
        changed = sorted(field for field, value in serializer.validated_data.items() if getattr(customer, field) != value)
        if not changed:
            return customer
        customer = serializer.save()
        audit(
            "customer.updated",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "fields": changed, "version": customer.version},
            actor=actor,
            target=customer,
        )
        return customer


def delete(pk, *, actor):
    """ProtectedError, audit rolled back with it, when other records cite the customer."""
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=pk).first()
        if customer is None:
            raise NotFound("Cliente non trovato.")
        audit("customer.deleted", {"customer_number": customer.customer_number}, actor=actor, target=customer)
        customer.delete()
