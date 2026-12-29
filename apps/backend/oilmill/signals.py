import logging

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model
from django.contrib.auth.signals import user_logged_in, user_logged_out
from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from config.current_user import get_current_user

from .models import Customer, QueueTicket, UserProfile, Weighing
from .notification_prefs import default_preferences_for
from .public_payloads import WEIGHING_KG, decimal_text
from .push_notifications import queue_push_event
from .realtime import publish_layer

User = get_user_model()
logger = logging.getLogger(__name__)


def _publish(group: str, payload: dict) -> None:
    # the short-timeout layer: a Redis that accepts and never answers costs seconds, not minutes
    layer = publish_layer()
    if layer is None:
        return
    async_to_sync(layer.group_send)(
        group,
        {"type": "event_message", "payload": payload},
    )


def _record_audit(payload: dict, target=None) -> None:
    # Savepoint and actor handling in services.audit (never breaks the caller's transaction).
    from .services.audit import record

    record(payload["event"], payload, target=target)


def _broadcast_after_commit(groups, payload: dict, push_payload=None) -> None:
    """``payload`` to the socket ``groups`` and ``push_payload`` to the web push
    (``push_notifications`` decides whether it is pushed), once the data is committed. A Redis or
    broker outage is logged, never an API error after the row was saved."""

    def _send():
        for group in groups:
            try:
                _publish(group, payload)
            except Exception:
                logger.exception("Realtime publish to '%s' failed for %s", group, payload.get("event"))
        if push_payload is not None:
            try:
                queue_push_event(push_payload)  # a Celery task: never in the request
            except Exception:
                logger.exception("Web push failed for %s", payload.get("event"))

    transaction.on_commit(_send)


@receiver(post_save, sender=Customer)
def broadcast_customer_created(sender, instance: Customer, created: bool, **kwargs):
    """``customer.created``/``customer.updated`` on the socket, never as a push. No personal
    data: the clients refetch the customer through the API. The audit is written where the
    customer is changed, with its actor (services.customers, the admin)."""
    payload = {
        "event": "customer.created" if created else "customer.updated",
        "id": instance.id,
        "customer_number": instance.customer_number,
        "created_at": instance.created_at.isoformat(),
    }

    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _broadcast_after_commit(("operations",), payload)


@receiver(post_save, sender=Weighing)
def broadcast_weighing_event(sender, instance: Weighing, created: bool, **kwargs):
    payload = {
        "event": "weighing.created" if created else "weighing.updated",
        "id": instance.id,
        "customer_number": instance.customer.customer_number if instance.customer else None,
        "occurred_at": instance.occurred_at.isoformat(),
        # a decimal string quantized like the column ("412.500"), never a float (CLAUDE.md)
        "net_kg": decimal_text(instance.net_kg, WEIGHING_KG),
        "movement_type": instance.movement_type,
    }
    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _record_audit(payload, target=instance)
    _broadcast_after_commit(("operations",), payload, push_payload=payload)


@receiver(pre_save, sender=QueueTicket)
def remember_the_stored_status(sender, instance: QueueTicket, update_fields=None, **kwargs):
    """The status of the row in the database right before this save, for ``broadcast_queue_event``:
    None for a new partita or a save that leaves the status out. Read here, not kept from the
    load, so a refreshed, stale or hand-built instance compares with what the row really had."""
    instance._stored_status = None
    if instance._state.adding:
        return
    if update_fields is not None and "status" not in update_fields:
        return
    instance._stored_status = QueueTicket.objects.filter(pk=instance.pk).values_list("status", flat=True).first()


@receiver(post_save, sender=QueueTicket)
def broadcast_queue_event(sender, instance: QueueTicket, created: bool, **kwargs):
    """``queue.created``/``queue.updated`` on the socket at every save; the push gets the status
    stored before the save too (``previous_status``), so only a partita born queued or a real
    change of state is pushed."""
    payload = {
        "event": "queue.created" if created else "queue.updated",
        "id": instance.id,
        # an own partita has no customer
        "customer_number": instance.customer.customer_number if instance.customer_id is not None else None,
        "queue_number": instance.queue_number,
        "status": instance.status,
        "updated_at": instance.updated_at.isoformat(),
    }
    user = get_current_user()
    if user and getattr(user, "is_authenticated", False):
        payload["actor_id"] = user.id

    _record_audit(payload, target=instance)
    previous_status = getattr(instance, "_stored_status", None)
    _broadcast_after_commit(("operations",), payload, push_payload={**payload, "previous_status": previous_status})


@receiver(post_save, sender=User)
def create_user_profile(sender, instance, created: bool, **kwargs):
    if created:
        role = UserProfile.ROLE_SUPERUSER if instance.is_superuser else UserProfile.ROLE_VIEWER
        UserProfile.objects.get_or_create(
            user=instance, defaults={"role": role, "notification_preferences": default_preferences_for(role)}
        )


@receiver(user_logged_in)
def give_the_session_a_socket_group(sender, request, user, **kwargs):
    session = getattr(request, "session", None)
    if session is not None:
        import secrets

        from .realtime import SOCKET_GROUP_SESSION_KEY

        # setdefault: the same user logging in again keeps the session data, and the sockets
        # of the other tabs must still close on logout
        session.setdefault(SOCKET_GROUP_SESSION_KEY, secrets.token_hex(16))


@receiver(user_logged_out)
def close_the_sockets_of_the_session(sender, request, user, **kwargs):
    """Every logout (API, Django admin, SSO) closes the sockets of that session only."""
    session = getattr(request, "session", None)
    if session is None:
        return
    from .realtime import disconnect_session, session_socket_id

    socket_id = session_socket_id(session)
    if socket_id:
        disconnect_session(socket_id)

