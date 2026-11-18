"""Credits of the partite, payments and their fiscal documents (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5, fase-2-pagamenti-e-limiti.md §2).

PLACEHOLDER written by E0 with the final signatures of §1.5 and a neutral behaviour: today's
behaviour does not change until WP-PAG+ADM-5 completes this module. Changing a signature
needs a foundations request.

Contract (every hook runs inside the caller's transaction, after its writes; lock order of
§1.4: the credit after the ticket, its charges and delivery)
- ``on_delivered(settlement, *, actor)``: services.molenda, when a delivery is recorded.
- ``on_collected(ticket, *, actor)``: ``queue.transition`` (→ collected), after the ticket is
  saved: the provisional credit of a pickup without delivery.
- ``on_amount_changed(ticket, *, actor)``: ``pricing.close`` and ``pricing.reopen``.
- ``on_delivery_undone(ticket, *, actor)``: services.molenda; may refuse with
  ``CreditError(409, "credit_has_payments")``.
- ``pickup_warnings(ticket, *, user) -> list[dict]``: the ``set-status`` view (→ collected),
  in the transaction of the move: ``[{"code": "open_balance", "residual"?}]`` (the residual
  for the STAFF only); ``CreditError(409, "open_balance")`` refuses the pickup (policy
  ``block_tablet``) and rolls the move back.
- ``summaries(customer_ids) -> dict[int, dict]``: ``{customer_id: {"state", "residual",
  "overdue_days"}}`` for the weighing and queue lists, STAFF only, once per page. Constant
  queries.

Amounts are decimal strings with 2 decimals; never a debt outside the office (tablet, public
pages, websocket, push).
"""


class CreditError(Exception):
    """A credit operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids
    and amounts as strings). The queue view answers ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sui crediti non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def on_delivered(settlement, *, actor):
    """Placeholder: no credit."""
    return None


def on_collected(ticket, *, actor):
    """Placeholder: no provisional credit."""
    return None


def on_amount_changed(ticket, *, actor):
    """Placeholder: nothing to update."""
    return None


def on_delivery_undone(ticket, *, actor):
    """Placeholder: nothing to release."""
    return None


def pickup_warnings(ticket, *, user) -> list:
    """Placeholder: a pickup never warns."""
    return []


def summaries(customer_ids) -> dict:
    """Placeholder: no credit summary."""
    return {}
