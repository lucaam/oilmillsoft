"""Customer position, self-use threshold and oil corrections (ADM-1,
docs/specs/amministrazione-sian-pacchetti.md §3).

PLACEHOLDER written by E0 with the final signatures of §1.5 and a neutral behaviour: today's
behaviour does not change until ADM-1 completes this module. Changing a signature needs a
foundations request (competitor §5.1, point 2).

Contract
- ``guard_milling_start(ticket, *, actor, reason=None) -> list[dict]``: called by
  ``queue.transition`` (queued → milling, inside its transaction, after its checks and before
  its writes) and by ``queue.advance`` (for every partita it would start). Returns the
  warnings of a start that goes ahead (``[{"code": ...}]``, they reach the ``set-status``
  response); refuses with ``ComplianceError(409, "fascicolo_required", ...)``. ``reason`` is
  the ``override_reason`` of ``set-status`` (``advance-queue`` has none: a refused partita
  stays queued and is listed in ``skipped``). The guard writes its own audit and staff events.
- ``oil_edit_allowed(batch) -> tuple[bool, str]``: ``(allowed, code)``. Called by
  ``queue.record_oil`` (when the request carries oil) and by ``queue.transition``
  (completed → milling); a refusal becomes a 409 with ``code`` (``oil_locked``,
  ``correction_pending``).
- ``badges(customer_ids, *, campaign=None) -> dict[int, list[dict]]``: ``{customer_id:
  [{"code", "severity"}]}`` for the weighing and queue lists, STAFF only (the views call it once
  per page: serializers.staff_summaries_context). Constant queries.
- ``advisories_for_oil_transfer(customer, *, kind) -> list[dict]``: ``kind`` is ``molenda``
  (services.molenda) or ``oil_payment`` (services.credits).

Never personal data (name, CF/CUAA, VAT number) in the errors, warnings or badges: codes,
ids, kg and policies only.
"""

TRANSFER_KINDS = ("molenda", "oil_payment")


class ComplianceError(Exception):
    """A start, an edit or a correction refused by the compliance rules: HTTP ``status``, a
    stable ``code`` and ``extra`` data (ids, kg as strings, codes and flags only). The queue
    view answers ``{"detail", "code", **extra}`` with ``status``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione non consentita dalle regole di conformità.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def guard_milling_start(ticket, *, actor, reason=None) -> list:
    """Placeholder: every start goes ahead, without warnings."""
    return []


def oil_edit_allowed(batch) -> tuple:
    """Placeholder: the oil of a milling is always editable, as before wave E."""
    return True, ""


def badges(customer_ids, *, campaign=None) -> dict:
    """Placeholder: no badge."""
    return {}


def advisories_for_oil_transfer(customer, *, kind) -> list:
    """Placeholder: no advisory."""
    if kind not in TRANSFER_KINDS:
        raise ValueError(f"unknown oil transfer kind {kind!r}")
    return []
