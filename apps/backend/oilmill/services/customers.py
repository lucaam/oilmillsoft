"""Customers: creation, update (row lock and If-Match) and deletion, each audited by its actor.

The audit names the changed fields, never their values (personal data)."""

from django.db import transaction
from django.db.models.deletion import ProtectedError
from rest_framework.exceptions import NotFound

from ..errors import DomainError
from ..models import AdminPolicy, Customer
from ..preconditions import check_version
from .audit import record as audit
from .numbering import next_customer_number


class CustomerError(DomainError):
    """A refused change of the customers' registry."""


def _refuse_membership_change(validated, customer=None):
    # with the cooperative on, the members' book decides who is a member (services.cooperative)
    if "is_member" not in validated or validated["is_member"] == (customer.is_member if customer else False):
        return
    if AdminPolicy.get_current().cooperative_mode == AdminPolicy.ON:
        raise CustomerError(409, "member_book_managed", "Con la cooperativa attiva lo stato di socio si cambia dal libro soci.",
                            field="is_member")


def _serializer(*args, **kwargs):
    from ..serializers import CustomerSerializer  # serializers import the services

    return CustomerSerializer(*args, **kwargs)


def create(data, *, actor, context=None):
    # the next customer number is allocated in the INSERT's transaction: a failed INSERT gives it back
    serializer = _serializer(data=data, context=context or {})
    serializer.is_valid(raise_exception=True)
    _refuse_membership_change(serializer.validated_data)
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
        _refuse_membership_change(serializer.validated_data, customer)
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
    """400 ``customer_in_use``, the audit rolled back, when other records cite the customer."""
    try:
        with transaction.atomic():
            customer = Customer.objects.select_for_update().filter(pk=pk).first()
            if customer is None:
                raise NotFound("Cliente non trovato.")
            audit("customer.deleted", {"customer_number": customer.customer_number}, actor=actor, target=customer)
            customer.delete()
    except ProtectedError:
        raise CustomerError(400, "customer_in_use", "Il cliente ha pesate, partite o documenti collegati: non si può eliminare.",
                            related=sorted(references(pk))) from None


def references(customer_id) -> dict:
    """``{relation: count}`` of the records that cite the customer, by the relation's name."""
    counts = {}
    for relation in Customer._meta.related_objects:
        count = relation.related_model._default_manager.filter(**{relation.field.name: customer_id}).count()
        if count:
            counts[relation.get_accessor_name()] = count
    return counts
