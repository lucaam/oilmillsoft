import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from config.current_user import get_current_user

from .models import AuditEvent, Customer, QueueTicket, UserProfile, Weighing
from .push_notifications import send_push_event

User = get_user_model()
logger = logging.getLogger(__name__)


def _publish(group: str, payload: dict) -> None:
    layer = get_channel_layer()
    if layer is None:
        return
    async_to_sync(layer.group_send)(
        group,
        {"type": "event_message", "payload": payload},
    )


def _record_audit(payload: dict) -> None:
    # Savepoint: a failed audit insert must not poison the caller's transaction.
    try:
        with transaction.atomic():
            AuditEvent.objects.create(event_type=payload["event"], payload=payload)
    except Exception:
        logger.exception("Audit write failed for %s", payload.get("event"))


def _broadcast_after_commit(groups, payload: dict) -> None:
    """Realtime + web push only once the data is committed. Redis/push outages are logged,
    never turned into an API error after the row has already been saved."""

    def _send():
        for group in groups:
            try:
                _publish(group, payload)
            except Exception:
                logger.exception("Realtime publish to '%s' failed for %s", group, payload.get("event"))
        try:
            send_push_event(payload)
        except Exception:
            logger.exception("Web push failed for %s", payload.get("event"))

    transaction.on_commit(_send)


@receiver(post_save, sender=Customer)
def broadcast_customer_created(sender, instance: Customer, created: bool, **kwargs):
    payload = {
        "event": "customer.created" if created else "customer.updated",
        "id": instance.id,
        "customer_number": instance.customer_number,
        "full_name": instance.full_name,
        "tax_code": instance.tax_code,
        "vat_number": instance.vat_number,
        "phone": instance.phone,
        "address": instance.address,
        "created_at": instance.created_at.isoformat(),
    }

    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _record_audit(payload)
    _broadcast_after_commit(("customers", "operations"), payload)


@receiver(post_save, sender=Weighing)
def broadcast_weighing_event(sender, instance: Weighing, created: bool, **kwargs):
    payload = {
        "event": "weighing.created" if created else "weighing.updated",
        "id": instance.id,
        "customer_number": instance.customer.customer_number if instance.customer else None,
        "occurred_at": instance.occurred_at.isoformat(),
        "net_kg": float(instance.net_kg),
        "movement_type": instance.movement_type,
    }
    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _record_audit(payload)
    _broadcast_after_commit(("operations",), payload)


@receiver(post_save, sender=QueueTicket)
def broadcast_queue_event(sender, instance: QueueTicket, created: bool, **kwargs):
    payload = {
        "event": "queue.created" if created else "queue.updated",
        "id": instance.id,
        "customer_number": instance.customer.customer_number,
        "queue_number": instance.queue_number,
        "status": instance.status,
        "updated_at": instance.updated_at.isoformat(),
    }
    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _record_audit(payload)
    _broadcast_after_commit(("operations",), payload)


@receiver(post_save, sender=User)
def create_user_profile(sender, instance, created: bool, **kwargs):
    if created:
        UserProfile.objects.get_or_create(user=instance, defaults={"role": UserProfile.ROLE_VIEWER})
