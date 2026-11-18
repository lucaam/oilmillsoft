"""Stock of oil per tank and owner, immutable movements, T0A/T0B (F6+ADM-2,
docs/specs/amministrazione-sian-pacchetti.md §4).

PLACEHOLDER written by E0 with the final signatures of §1.5 and a neutral behaviour: the
milling hooks do nothing and the movement API raises ``NotImplementedError`` until F6+ADM-2
completes this module. Changing a signature needs a foundations request.

Contract
- ``on_milling_completed(batch, *, destination=None, tank_id=None, actor)``: called by
  ``queue.transition`` (milling → completed) and ``queue.advance``, inside their transaction,
  after the batch (with its oil) is saved. ``destination`` (``"t0a"``/``"t0b"``, None = the
  policy's default) and ``tank_id`` come from the ``set-status``/``advance-queue`` body. It may
  refuse with ``StockError`` (400 ``tank_required``; 409 ``tank_retired``,
  ``tank_capacity_exceeded``): the queue view answers it and the transaction rolls back.
- ``on_milling_reopened(batch, *, actor)``: ``queue.transition`` (completed → milling), after
  ``compliance.oil_edit_allowed`` allowed it.
- ``on_oil_corrected(batch, correction, *, actor)``: services.compliance, when a correction is
  applied (may raise ``StockError`` 409 ``stock_negative``).
- ``move(...) -> (movement, warnings)``, ``reverse(movement, *, reason, actor) -> (reversal,
  warnings)``, ``balance(tank=None, *, owner=ANY_OWNER, on=None) -> Decimal`` (kg): §4.3.
  ``owner`` None is the mill; ``ANY_OWNER`` sums every owner.

Lock order (§1.4): tanks by increasing id, after tickets, batches, corrections and charges.
"""

ANY_OWNER = object()  # balance(): every owner (owner=None is the mill)


class StockError(Exception):
    """A stock operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids,
    kg and litres as strings). The queue view answers ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sulle giacenze non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def on_milling_completed(batch, *, destination=None, tank_id=None, actor):
    """Placeholder: no movement, the destination is not recorded."""
    return None


def on_milling_reopened(batch, *, actor):
    """Placeholder: nothing to reverse."""
    return None


def on_oil_corrected(batch, correction, *, actor):
    """Placeholder: no correction movement."""
    return None


def move(*, kind, tank, owner, kg, liters=None, density=None, actor, ticket=None, settlement=None, correction=None,
         reason="", document_ref="", occurred_at=None, reverses=None):
    """The only writer of tank movements (§4.3): returns ``(movement, warnings)``."""
    raise NotImplementedError("stock.move: F6+ADM-2")


def reverse(movement, *, reason, actor):
    """A reversal of ``movement`` (§4.3): returns ``(reversal, warnings)``."""
    raise NotImplementedError("stock.reverse: F6+ADM-2")


def balance(tank=None, *, owner=ANY_OWNER, on=None):
    """Σ kg × direction of the movements of ``tank`` (None: every tank) and ``owner``."""
    raise NotImplementedError("stock.balance: F6+ADM-2")
