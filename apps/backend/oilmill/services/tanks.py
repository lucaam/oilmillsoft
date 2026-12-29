"""Storage tanks: create, update and delete, each in one transaction and audited with a before/after
snapshot. A tank with movements or a T0B milling is never deleted: it is retired (``retired_at``).
Movements are written only by services.stock."""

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
    "reserved_for",
)


def tank_snapshot(tank):
    # name and notes are free texts that may name a customer: only whether they are set (privacy)
    return {
        "id": tank.id,
        "code": tank.code,
        "capacity_liters": decimal_text(tank.capacity_liters, LITERS),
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
    return sorted(key for key, value in data.items() if key in fields and getattr(instance, key) != value)


def _apply(instance, data):
    for key, value in data.items():
        setattr(instance, key, value)
    instance.save()


def _payload(changed):
    return {"fields": changed}


# --- tanks -----------------------------------------------------------------------------------


def create_tank(data, *, actor):
    with transaction.atomic():
        tank = StorageTank.objects.create(**data)
        audit("tank.created", {"tank_id": tank.id, "code": tank.code}, actor=actor, target=tank, after=tank_snapshot(tank))
        return tank


def update_tank(pk, data, *, actor):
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
    """ProtectedError, audit rolled back with it, when the tank has movements."""
    with transaction.atomic():
        tank = StorageTank.objects.select_for_update().filter(pk=pk).first()
        if tank is None:
            raise NotFound("Botte non trovata.")
        audit("tank.deleted", {"tank_id": tank.id, "code": tank.code}, actor=actor, target=tank, before=tank_snapshot(tank))
        tank.delete()


# --- movements -------------------------------------------------------------------------------


def to_stock_form(movement):
    """In memory, a movement of the seed in the form migration 0064 gave the legacy rows."""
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
