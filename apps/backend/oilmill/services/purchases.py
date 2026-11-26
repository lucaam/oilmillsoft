"""The own account (conto proprio): the olives that become the mill's, their valuation, the mill's own
millings and the payments to the suppliers (wave H, WH-P; docs/specs/parere-ondata-h.md §1.2).

PLACEHOLDER written by H0 with the final signatures and a neutral behaviour: **owner: WH-P** (WH-C
uses it for the members' contributions). The schema is in place (migration 0110):
``QueueTicket.account`` and the partite without a customer, ``Weighing.account`` and
``trader_acquired_at``, ``Customer.is_olive_trader``, ``OliveIntake``, ``SupplierPayment`` and
``SupplierPaymentAllocation``, ``MillingBatch.sian_mode`` ``own`` with its tank, the tank movements
of the own account, ``StorageTank.reserved_for``, ``SianOperation.principal_customer`` and the
document type ``receipt``; the codes of 0111, the thresholds of 0112; the AdminPolicy section
``own_account``; the capabilities ``purchases.write``, ``purchases.prices``,
``supplier_payments.write``; ``services.countries.counterparty_area`` for A1/A2/A3, C0/C1/C2,
S1/S2/S3; the SIAN keys ``intake:<id>``, ``intake_day:<supplier>:<aaaammgg>``,
``batch:<id>:B3|B0|B1|B2`` and ``sale:<id>`` (services/sian/sources.py, no draft yet).

Hooks, called by the existing services in their transaction (as services.sian_hooks: never raise
for incomplete data, the audit with the actor and ids only, never the supplier's name):

- ``on_weighing_validated(weighing, *, actor)``: services.weighings.validate, for a weighing of
  account ``own``: the ``OliveIntake`` (kind by the policy and the member's state, the supplier,
  the kg and ``received_at`` of the weighing) and its A1/AP draft. Placeholder: nothing;
- ``on_weighing_invalidated(weighing, *, actor)``: its reversal (``intake_in_use`` once a B3 used
  it). Placeholder: nothing;
- ``on_own_milling_completed(batch, *, destination=None, tank_id=None, actor) -> (movements,
  warnings)``: services.stock.on_milling_completed for an own partita: the ``own_milling_load``
  into a tank of the mill (``tank_required``; ``tank_reserved_mismatch`` on a tank reserved to the
  customers), ``sian_mode`` ``own``, then the B3 (or B0 + B1/B2) through the SIAN hooks.
  Placeholder: ``([], [])`` (no movement, ``sian_mode`` left as it is);
- ``on_own_milling_reopened(batch, *, actor) -> list``: the reversal of its load. Placeholder: ``[]``.

Services (WH-P's endpoints call them; the placeholders write nothing and return None):

- ``record_intake(weighing, *, actor, kind=None, supplier=None)``: the intake of a validated own
  weighing (also for a weighing validated before the policy changed);
- ``void_intake(intake_id, data, *, actor)``: with a reason (``intake_in_use``);
- ``price_intake(intake_id, data, *, actor)`` and ``approve_intake(intake_id, *, actor)``: the
  valuation (``price_status`` open → priced → approved, ``price_approved_immutable``);
- ``record_supplier_payment(data, *, actor)`` and ``void_supplier_payment(payment_id, data, *,
  actor)``: the payments in output, with the cash limit (409 ``cash_limit``) and
  ``supplier_payment_void_roles``.

Lock order (as §1.4 of wave E): the weighing, the intake, the partita, the batch, the tanks by id;
a supplier payment locks its supplier (FOR NO KEY UPDATE, as ``credits.lock_customer``), then the
intakes by id.
"""


def on_weighing_validated(weighing, *, actor):
    """Placeholder (owner: WH-P): no intake is recorded."""
    return None


def on_weighing_invalidated(weighing, *, actor):
    """Placeholder (owner: WH-P): nothing to reverse."""
    return None


def on_own_milling_completed(batch, *, destination=None, tank_id=None, actor):
    """Placeholder (owner: WH-P): no movement and no warning."""
    return [], []


def on_own_milling_reopened(batch, *, actor):
    """Placeholder (owner: WH-P): nothing to reverse."""
    return []


def record_intake(weighing, *, actor, kind=None, supplier=None):
    """Placeholder (owner: WH-P): no intake."""
    return None


def void_intake(intake_id, data, *, actor):
    """Placeholder (owner: WH-P)."""
    return None


def price_intake(intake_id, data, *, actor):
    """Placeholder (owner: WH-P)."""
    return None


def approve_intake(intake_id, *, actor):
    """Placeholder (owner: WH-P)."""
    return None


def record_supplier_payment(data, *, actor):
    """Placeholder (owner: WH-P): no payment."""
    return None


def void_supplier_payment(payment_id, data, *, actor):
    """Placeholder (owner: WH-P)."""
    return None
