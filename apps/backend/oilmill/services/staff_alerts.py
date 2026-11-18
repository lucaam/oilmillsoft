"""Events for the office only: the websocket group ``staff`` (wave E, E0 and WP-NOT;
docs/specs/amministrazione-sian-pacchetti.md §1.4 and §7.3).

- ``publish(event, **ids)`` (complete, E0): sends ``{"event": event, **ids}`` to the ``staff``
  group once the current transaction commits, without push. Only ids, states and counts survive
  (``realtime.slim_event``: ``id``, ``status``, ``count``, ``*_id``, ``*_ids``); a Redis outage
  is logged, never an error for the caller. Only STAFF sockets join the group
  (``consumers.StaffEventsConsumer``, ``/ws/staff/``). WP-NOT adds the filtered push.
- task ``daily_digest()`` (Celery beat, 07:30 Europe/Rome): PLACEHOLDER, it does nothing until
  WP-NOT completes it (§7.3: overdue credits, pending corrections, open reconciliation items,
  SIAN deadlines; counts only, idempotent in the day).

The events of §7.3 (``credit.overdue {count}``, ``payment.recorded {id, customer_id}``,
``oil_correction.requested {id, batch_id, ticket_id}``, ``compliance.override {ticket_id}``,
...) never carry names, amounts or contacts: the clients read the details through the API.
"""

from celery import shared_task

from .. import realtime

GROUP = "staff"


def publish(event, **ids):
    """``event`` with ``ids`` to the ``staff`` sockets, after the commit (no push)."""
    realtime.publish_after_commit(GROUP, {"event": event, **ids}, push=False)


@shared_task
def daily_digest():
    """Placeholder of the morning digest (CELERY_BEAT_SCHEDULE, 07:30)."""
    return None
