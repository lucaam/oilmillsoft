"""Events for the office only: the websocket group ``staff``, after the commit, with ids, states and
counts only (``realtime.slim_event``); the office events are also pushed, filtered, while
``AdminPolicy.push_staff_events`` is on. ``daily_digest`` (07:30 Europe/Rome) publishes once a day the
counts of what waits: overdue credits never reported, corrections pending for a day, old reconciliation
items, SIAN deadlines, HACCP documents (their ids, never names: a certificate names a person).
"""

import logging
from datetime import timedelta

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from .. import realtime
from ..models import AdminPolicy, AuditEvent, OilCorrection, PartitaCredit, ReconciliationItem
from ..notification_prefs import STAFF_TYPES
from .audit import record as audit

logger = logging.getLogger(__name__)

GROUP = "staff"
DIGEST_AUDIT = "staff.digest_sent"
CORRECTION_REMINDER_AGE = timedelta(hours=24)


def push_staff_events_enabled() -> bool:
    """``AdminPolicy.push_staff_events``, read without creating the row and in a savepoint: a
    failed read must not doom the caller's transaction (off, then)."""
    try:
        with transaction.atomic():
            return bool(AdminPolicy.objects.filter(pk=1).values_list("push_staff_events", flat=True).first())
    except Exception:
        logger.exception("Staff push: cannot read the policy")
        return False


def _push_after_commit(payload) -> None:
    def _send():
        try:
            from ..push_notifications import queue_staff_push

            queue_staff_push(payload)  # a Celery task: a slow push service never holds the request
        except Exception:
            logger.exception("Staff push failed for %s", payload.get("event"))

    transaction.on_commit(_send)


def publish(event, *, actor=None, **ids):
    """``event`` with ``ids`` to the ``staff`` sockets after the commit; the office events also
    as a filtered push while the policy allows it. ``actor``: who caused it, sent as
    ``actor_id`` (the author's own toast and push are skipped)."""
    actor_id = getattr(actor, "pk", None) if getattr(actor, "is_authenticated", False) else None
    if actor_id is not None:
        ids["actor_id"] = actor_id
    payload = realtime.slim_event({"event": event, **ids})
    realtime.publish_after_commit(GROUP, payload)
    if event in STAFF_TYPES and push_staff_events_enabled():
        _push_after_commit(payload)


# --- counts -----------------------------------------------------------------------------------


def _overdue_candidates(day):
    """Ids of the open credits with a residual, past their due date on ``day``."""
    return PartitaCredit.objects.overdue(day).with_residual().filter(residual__gt=0).values_list("id", flat=True)


def _pending_corrections(now, *, older_than=None):
    corrections = OilCorrection.objects.filter(status=OilCorrection.STATUS_PENDING)
    if older_than is not None:
        corrections = corrections.filter(requested_at__lt=now - older_than)
    return corrections.count()


def _sian_due(day) -> int:
    from . import sian_hooks  # here: the packages that publish import this module

    counts = sian_hooks.due_counts(day) or {}
    return int(counts.get("due_soon") or 0) + int(counts.get("overdue") or 0)


def _haccp_alerts(day) -> dict:
    from . import haccp  # here: it publishes through this module

    return haccp.alert_ids(day)


def summary(*, now=None) -> dict:
    """What the office has to look at now: overdue credits, pending corrections, open
    reconciliation items, SIAN deadlines, receipt links locked by wrong attempts, HACCP documents
    expired or expiring (counts only)."""
    from .portal import locked_links_count  # here: the portal publishes through this module

    now = now or timezone.now()
    day = timezone.localdate(now)
    return {
        "overdue_credits": _overdue_candidates(day).count(),
        "pending_corrections": _pending_corrections(now),
        "open_items": ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN).count(),
        "sian_due": _sian_due(day),
        "locked_links": locked_links_count(now),
        "haccp_documents": sum(len(ids) for ids in _haccp_alerts(day).values()),
    }


# --- the morning digest -----------------------------------------------------------------------


def already_sent(day) -> bool:
    return AuditEvent.objects.filter(event_type=DIGEST_AUDIT, payload__day=day.isoformat()).exists()


def run_digest(*, now=None):
    """The counts published, or None when the digest is off or already sent today."""
    now = now or timezone.now()
    day = timezone.localdate(now)
    with transaction.atomic():
        AdminPolicy.get_current()
        # one digest at a time: a concurrent run waits here, then finds the audit of the first
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        if not policy.staff_digest_enabled:
            return None
        if already_sent(day):
            return None

        # 1. credits past due never reported: marked under their row locks (ids ascending), the
        # state read again under the lock (a credit settled meanwhile is not counted)
        candidates = list(_overdue_candidates(day))
        overdue_ids = list(
            PartitaCredit.objects.select_for_update()
            .overdue(day)
            .filter(pk__in=candidates, overdue_notified_at__isnull=True)
            .order_by("id")
            .values_list("id", flat=True)
        )
        if overdue_ids:
            PartitaCredit.objects.filter(pk__in=overdue_ids).update(overdue_notified_at=now)

        # 2. corrections waiting for the second approval for more than a day
        corrections = _pending_corrections(now, older_than=CORRECTION_REMINDER_AGE)

        # 3. reconciliation items left open too long
        from . import reconciliation  # here: it publishes through this module

        # the items counted are the items marked: one rule (open_items_older_than) at the digest's ``now``
        days = policy.reconciliation_reminder_days
        items = int(reconciliation.count_open(older_than_days=days, now=now) or 0)
        if items:
            # locked by increasing id, the order of every lock of the items (reconciliation._sync)
            reminded = list(reconciliation.open_items_older_than(days, now=now).select_for_update().order_by("id")
                            .values_list("id", flat=True))
            ReconciliationItem.objects.filter(pk__in=reminded).update(last_reminded_at=now)

        # 4. SIAN deadlines
        sian = _sian_due(day)

        # 5. HACCP documents expired or expiring: their ids, never their names
        haccp_ids = _haccp_alerts(day)
        ids = {"haccp.document_expired": {"document_ids": haccp_ids["document_expired"]},
               "haccp.document_expiring": {"document_ids": haccp_ids["document_expiring"]}}

        counts = {
            "credit.overdue": len(overdue_ids),
            "oil_correction.reminder": corrections,
            "reconciliation.digest": items,
            "sian.due": sian,
            "haccp.document_expired": len(haccp_ids["document_expired"]),
            "haccp.document_expiring": len(haccp_ids["document_expiring"]),
        }
        for event, count in counts.items():
            if count > 0:
                publish(event, count=count, **ids.get(event, {}))
        audit(
            "staff.digest_sent",  # DIGEST_AUDIT, a literal for the audit types check of the web UI
            {"day": day.isoformat(), **{event.replace(".", "_"): count for event, count in counts.items()}},
            actor=None,
        )
    logger.info("Staff digest %s: %s", day.isoformat(), counts)
    return counts


@shared_task
def daily_digest():
    run_digest()
