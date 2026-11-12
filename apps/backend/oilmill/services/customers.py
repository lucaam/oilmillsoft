"""Customers: creation and update outside the generic ModelViewSet (Phase 2, WP1).

- ``create`` validates with CustomerSerializer and allocates the next customer number when
  none is given, in the INSERT's transaction (a failed INSERT gives the number back).
- ``update`` locks the row, compares the client's If-Match (``expected_version``: 412
  ``version_mismatch``, nothing written), validates against the locked row and saves only
  when something changed. The audit event lists the names of the changed fields, never their
  values (personal data); the post_save signal publishes ``customer.updated`` as before.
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
    """A new customer from request ``data`` (ValidationError: a 400). The post_save signal
    audits ``customer.created`` with the request's user and publishes it."""
    serializer = _serializer(data=data, context=context or {})
    serializer.is_valid(raise_exception=True)
    customer_number = (serializer.validated_data.get("customer_number") or "").strip()
    with transaction.atomic():
        return serializer.save() if customer_number else serializer.save(customer_number=next_customer_number())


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
            "customer.edited",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "fields": changed, "version": customer.version},
            actor=actor,
            target=customer,
        )
        return customer
