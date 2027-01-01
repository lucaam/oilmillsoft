"""Customers: creation, update (row lock and If-Match), deletion and the merge of a duplicate, each
audited by its actor.

The audit names the changed fields, never their values (personal data)."""

from django.db import IntegrityError, transaction
from django.db.models import F
from django.db.models.deletion import ProtectedError
from rest_framework.exceptions import NotFound

from .. import realtime
from ..errors import DomainError
from ..models import (
    AdminPolicy,
    Booking,
    Customer,
    CustomerCampaignProfile,
    PartitaCredit,
    QueueTicket,
    VersionedModel,
    Weighing,
)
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


def _refuse_taken_number(number, customer_id=None):
    if number and Customer.objects.filter(customer_number=number).exclude(pk=customer_id).exists():
        raise CustomerError(409, "customer_number_taken", "Numero cliente già usato: scegline un altro.",
                            field="customer_number")


def _save(serializer, customer_id=None, **fields):
    """``serializer.save()``, with the number another INSERT took meanwhile refused as already taken."""
    try:
        with transaction.atomic():
            return serializer.save(**fields)
    except IntegrityError:
        _refuse_taken_number(fields.get("customer_number") or serializer.validated_data.get("customer_number"), customer_id)
        raise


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
        _refuse_taken_number(customer_number)
        customer = _save(serializer) if customer_number else _save(serializer, customer_number=next_customer_number())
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
        _refuse_taken_number(serializer.validated_data.get("customer_number"), customer.pk)
        customer = _save(serializer, customer.pk)
        audit(
            "customer.updated",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "fields": changed, "version": customer.version},
            actor=actor,
            target=customer,
        )
        return customer


def delete(pk, *, actor):
    """409 ``customer_in_use``, the audit rolled back, when other records cite the customer."""
    try:
        with transaction.atomic():
            customer = Customer.objects.select_for_update().filter(pk=pk).first()
            if customer is None:
                raise NotFound("Cliente non trovato.")
            audit("customer.deleted", {"customer_number": customer.customer_number}, actor=actor, target=customer)
            customer.delete()
    except ProtectedError:
        raise CustomerError(409, "customer_in_use", "Il cliente ha pesate, partite o documenti collegati: non si può eliminare.",
                            related=sorted(references(pk))) from None


def references(customer_id) -> dict:
    """``{relation: count}`` of the records that cite the customer, by the relation's name."""
    counts = {}
    for relation in Customer._meta.related_objects:
        count = relation.related_model._default_manager.filter(**{relation.field.name: customer_id}).count()
        if count:
            counts[relation.get_accessor_name()] = count
    return counts


# --- merge of a duplicate ------------------------------------------------------------------------

# What follows the kept customer: its deliveries and what hangs on them before any document. Every
# other record citing the duplicate (SIAN rows, fiscal documents, payments, oil in a tank, the
# members' book, ...) names the customer of that day and blocks the merge (default-deny).
MERGE_MOVES = {
    (Weighing, "customer"): "weighings",
    (QueueTicket, "customer"): "partite",
    (PartitaCredit, "customer"): "credits",
    (CustomerCampaignProfile, "customer"): "campaign_profiles",
    (Booking, "customer"): "bookings",
}
# registry data the kept customer lacks: named in the answer (never their values) to be copied first
REGISTRY_FIELDS = (
    "tax_code", "vat_number", "cuaa", "birth_date", "phone", "mobile", "email", "pec", "sdi_recipient_code", "address",
    "street_name", "street_number", "city", "postal_code", "province", "comune_code", "sian_subject_code",
)


def _blockers(duplicate, kept):
    moved = {model for model, _field in MERGE_MOVES}
    blockers = sorted(
        relation.get_accessor_name() for relation in Customer._meta.related_objects
        if relation.related_model not in moved
        and relation.related_model._default_manager.filter(**{relation.field.name: duplicate.id}).exists()
    )
    # one compliance profile per customer and campaign: the two would collide
    if CustomerCampaignProfile.objects.filter(customer_id=kept.id, campaign__customer_profiles__customer_id=duplicate.id).exists():
        blockers.append("campaign_profiles")
    return blockers


def merge(kept_id, duplicate_id, *, actor, dry_run=False):
    """Move the duplicate's deliveries to ``kept_id`` and delete the duplicate; ``dry_run`` only tells."""
    from . import credits

    if kept_id == duplicate_id:
        raise CustomerError(400, "merge_same_customer", "Scegli due clienti diversi.", field="duplicate_id")
    with transaction.atomic():
        # Lock order: the customers first, by id, FOR NO KEY UPDATE (the writers of their money take
        # the same lock); then weighings, partite and credits. The DELETE upgrades the duplicate's
        # lock at the end, once nothing waited for holds it.
        locked = {customer_id: credits.lock_customer(customer_id) for customer_id in sorted((kept_id, duplicate_id))}
        kept, duplicate = locked[kept_id], locked[duplicate_id]
        if kept is None:
            raise CustomerError(404, "not_found", "Cliente non trovato.")
        if duplicate is None:
            raise CustomerError(404, "not_found", "Cliente da unire non trovato.", field="duplicate_id")
        ids = {
            code: list(model._default_manager.select_for_update(of=("self",)).filter(**{field: duplicate.id})
                       .order_by("pk").values_list("pk", flat=True))
            for (model, field), code in MERGE_MOVES.items()
        }
        blockers = _blockers(duplicate, kept)
        summary = {
            "merged_customer_id": duplicate.id,
            "merged_customer_number": duplicate.customer_number,
            "moved": {code: len(rows) for code, rows in ids.items()},
            "blockers": blockers,
            "fields_only_on_duplicate": [
                name for name in REGISTRY_FIELDS if getattr(duplicate, name) and not getattr(kept, name)
            ],
        }
        if dry_run:
            return kept, summary
        if blockers:
            raise CustomerError(409, "merge_blocked", "Il cliente da unire ha documenti o registrazioni a suo nome.",
                                blockers=blockers)
        for (model, field), code in MERGE_MOVES.items():
            changes = {field: kept.id, **({"version": F("version") + 1} if issubclass(model, VersionedModel) else {})}
            model._default_manager.filter(pk__in=ids[code]).update(**changes)
        fields = []
        # an objection to the reminders is the person's (GDPR art. 21): it survives the merge
        if duplicate.reminders_opt_out and not kept.reminders_opt_out:
            kept.reminders_opt_out, kept.reminders_opt_out_at = True, duplicate.reminders_opt_out_at
            kept.save(update_fields=["reminders_opt_out", "reminders_opt_out_at"])
            fields.append("reminders_opt_out")
        audit("customer.merged", {
            "customer_id": kept.id, "customer_number": kept.customer_number,
            "merged_customer_id": duplicate.id, "merged_customer_number": duplicate.customer_number,
            "weighing_ids": ids["weighings"], "queue_ticket_ids": ids["partite"], "credit_ids": ids["credits"],
            "moved": summary["moved"], "fields": fields,
        }, actor=actor, target=kept)
        try:
            duplicate.delete()
        except ProtectedError:  # a record citing the duplicate was written meanwhile
            raise CustomerError(409, "merge_blocked", "Il cliente da unire ha documenti o registrazioni a suo nome.",
                                blockers=sorted(references(duplicate.id))) from None
        realtime.publish_after_commit(("customers", "operations"), {
            "event": "customer.merged", "customer_id": kept.id, "merged_customer_id": duplicate.id,
            "customer_number": kept.customer_number,
        })
        kept.refresh_from_db()
        return kept, summary
