"""Storage tanks: create, update and delete, audited (Phase 2, wave C fix; ADM-2, wave E).

Every write runs in one transaction with the row locked (updates and deletes) and writes an
AuditEvent with the actor passed explicitly and a before/after snapshot:
``tank.created|updated|deleted``. The snapshots hold codes, ids, quantities (decimal strings),
states and the retirement time only. The free texts (a tank's ``name`` and ``notes``) may name a
customer, so the payload lists which fields changed (``fields``) but never their text
(CLAUDE.md, personal data). A tank with movements (or a T0B milling) is never deleted: it is
retired (``retired_at``, ADMINS), and a retired tank takes no loads (services.stock).

Movements (ADM-2): ``services.stock`` is their only writer and they are immutable. The generic
create, edit and delete of wave C (``tank_movement.created|updated|deleted``) are gone; only
``to_stock_form`` stays, for the seed's ``legacy`` rows in the form of migration 0064.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from rest_framework.exceptions import NotFound

from ..models import StorageTank, TankMovement
from ..public_payloads import HUNDREDTHS as LITERS
from ..public_payloads import decimal_text
from .audit import record as audit

LEGACY_DENSITY = Decimal("0.9160")  # migration 0064's default for a movement without a batch

TANK_FIELDS = (
    "code", "name", "capacity_liters", "capacity_kg", "material", "location", "status", "notes", "sian_code", "retired_at",
    # wave H (H0-4): the oil the tank is meant for (any, the mill's, the customers'): a warning only (tank_reserved_mismatch)
    "reserved_for",
)


def tank_snapshot(tank):
    return {
        "id": tank.id,
        "code": tank.code,
        "capacity_liters": decimal_text(tank.capacity_liters, LITERS),
        # ADM-4 (wave F): the capacity in kg of the SIAN container registry (ANAGSILO)
        "capacity_kg": decimal_text(tank.capacity_kg, LITERS) if tank.capacity_kg is not None else None,
        "material": tank.material,
        "location": tank.location,
        "status": tank.status,
        "sian_code": tank.sian_code,
        "retired_at": tank.retired_at.isoformat() if tank.retired_at else None,
        "reserved_for": tank.reserved_for,
        "has_name": bool(tank.name),
        "has_notes": bool(tank.notes),
    }


def _changed(instance, data, fields):
    """Names of the fields of ``data`` (validated) that differ from ``instance``."""
    return sorted(key for key, value in data.items() if key in fields and getattr(instance, key) != value)


def _apply(instance, data):
    for key, value in data.items():
        setattr(instance, key, value)
    instance.save()


def _payload(changed):
    return {"fields": changed}  # the names only, never the values of the free texts


# --- tanks -----------------------------------------------------------------------------------


def create_tank(data, *, actor):
    """A new tank from serializer ``validated_data``, audited as ``tank.created``."""
    with transaction.atomic():
        tank = StorageTank.objects.create(**data)
        audit("tank.created", {"tank_id": tank.id, "code": tank.code}, actor=actor, target=tank, after=tank_snapshot(tank))
        return tank


def update_tank(pk, data, *, actor):
    """Apply ``validated_data`` to tank ``pk`` under its row lock; no audit when nothing changed."""
    with transaction.atomic():
        tank = StorageTank.objects.select_for_update().filter(pk=pk).first()
        if tank is None:
            raise NotFound("Botte non trovata.")
        changed = _changed(tank, data, TANK_FIELDS)
        if not changed:
            return tank
        before = tank_snapshot(tank)
        _apply(tank, data)
        audit("tank.updated", {"tank_id": tank.id, "code": tank.code, **_payload(changed)},
              actor=actor, target=tank, before=before, after=tank_snapshot(tank))
        return tank


def delete_tank(pk, *, actor):
    """Delete tank ``pk``; ProtectedError (rolled back, audit included) when it has movements."""
    with transaction.atomic():
        tank = StorageTank.objects.select_for_update().filter(pk=pk).first()
        if tank is None:
            raise NotFound("Botte non trovata.")
        # audited first: a ProtectedError below rolls the event back with the transaction
        audit("tank.deleted", {"tank_id": tank.id, "code": tank.code}, actor=actor, target=tank, before=tank_snapshot(tank))
        tank.delete()


# --- movements -------------------------------------------------------------------------------


def to_stock_form(movement):
    """In memory, a legacy movement in the form of migration 0064 (from the API form)."""
    liters = movement.liters
    if movement.movement_type == TankMovement.TYPE_ADJUSTMENT and liters < 0:
        movement.direction, movement.liters = TankMovement.DIRECTION_OUT, -liters
    elif movement.movement_type == TankMovement.TYPE_UNLOAD:
        movement.direction = TankMovement.DIRECTION_OUT
    else:
        movement.direction = TankMovement.DIRECTION_IN
    batch = movement.milling_batch
    density = (batch.oil_density_kg_per_l if batch is not None else None) or LEGACY_DENSITY
    movement.density_kg_per_l = density
    movement.kg = (abs(liters) * density).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    movement.ticket_id = batch.ticket_id if batch is not None else None
    movement.owner_id = batch.ticket.customer_id if batch is not None else None
