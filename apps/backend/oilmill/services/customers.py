"""Customers: creation and update outside the generic ModelViewSet (Phase 2, WP1).

- ``create`` validates with CustomerSerializer and allocates the next customer number when
  none is given, in the INSERT's transaction (a failed INSERT gives the number back).
- ``update`` locks the row, compares the client's If-Match (``expected_version``: 412
  ``version_mismatch``, nothing written), validates against the locked row and saves only
  when something changed.
- One audit event per change, with the actor passed explicitly: ``customer.created``
  ``{customer_id, customer_number, version}`` and ``customer.updated`` with the names of
  the changed ``fields``, never their values (personal data); ``customer.deleted`` with the
  ``customer_number`` only. The post_save signal only
  publishes the websocket event.
"""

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
    """A new customer from request ``data`` (ValidationError: a 400), audited as
    ``customer.created`` by ``actor``."""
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
    """Apply request ``data`` to customer ``pk`` under its row lock; returns the customer."""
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
    """Delete customer ``pk`` under its row lock, audited as ``customer.deleted`` with the
    actor and the customer number only (no name or tax data). A ProtectedError (the customer
    has partite or weighings) rolls the event back with the transaction."""
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=pk).first()
        if customer is None:
            raise NotFound("Cliente non trovato.")
        audit("customer.deleted", {"customer_number": customer.customer_number}, actor=actor, target=customer)
        customer.delete()
