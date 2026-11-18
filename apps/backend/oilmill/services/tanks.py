"""Storage tanks and their movements: create, update and delete, audited (Phase 2, wave C fix).

Every write runs in one transaction with the row locked (updates and deletes) and writes an
AuditEvent with the actor passed explicitly and a before/after snapshot:
``tank.created|updated|deleted`` and ``tank_movement.created|updated|deleted``.

The snapshots hold codes, ids, quantities (decimal strings) and states only. The free texts
(a tank's ``name`` and ``notes``, a movement's ``notes``) may name a customer, so the payload
lists which fields changed (``fields``) but never their text; a movement's milling is referenced by batch and ticket ids, never by the
customer's name (CLAUDE.md, personal data).

ADM-2 (wave E) will make the movements immutable; for now they are only audited.

Wave E (E0): the movements written here are ``legacy`` rows kept in the form of migration 0064,
so the stock of ADM-2 reads them like the migrated ones: the sign in ``direction`` (−1 for an
unload or a negative adjustment, whose litres are stored positive), ``kg`` from the litres and
the batch's density (or 0.9160), owner and partita from the batch. The API still speaks
signed litres for an adjustment (``TankMovement.api_liters``), and so do the audit snapshots.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from rest_framework.exceptions import NotFound

from ..models import StorageTank, TankMovement
from ..public_payloads import HUNDREDTHS as LITERS
from ..public_payloads import decimal_text
from .audit import record as audit

LEGACY_DENSITY = Decimal("0.9160")  # migration 0064's default for a movement without a batch

TANK_FIELDS = ("code", "name", "capacity_liters", "material", "location", "status", "notes")
MOVEMENT_FIELDS = ("storage_tank", "milling_batch", "movement_type", "liters", "moved_at", "notes")


def tank_snapshot(tank):
    return {
        "id": tank.id,
        "code": tank.code,
        "capacity_liters": decimal_text(tank.capacity_liters, LITERS),
        "material": tank.material,
        "location": tank.location,
        "status": tank.status,
        "has_name": bool(tank.name),
        "has_notes": bool(tank.notes),
    }


def movement_snapshot(movement):
    batch = movement.milling_batch
    return {
        "id": movement.id,
        "storage_tank_id": movement.storage_tank_id,
        "storage_tank_code": movement.storage_tank.code if movement.storage_tank_id else None,
        "milling_batch_id": movement.milling_batch_id,
        "queue_ticket_id": batch.ticket_id if batch is not None else None,
        "movement_type": movement.movement_type,
        "liters": decimal_text(movement.api_liters, LITERS),
        "moved_at": movement.moved_at.isoformat() if movement.moved_at else None,
        "has_notes": bool(movement.notes),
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


def _locked_movement(pk):
    movement = (
        TankMovement.objects.select_for_update(of=("self",))
        .select_related("storage_tank", "milling_batch")
        .filter(pk=pk)
        .first()
    )
    if movement is None:
        raise NotFound("Movimento non trovato.")
    return movement


def _from_api(movement):
    """In memory, the litres as the API gives them (an adjustment signed, direction 1)."""
    movement.liters = movement.api_liters
    movement.direction = TankMovement.DIRECTION_IN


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


def create_movement(data, *, actor):
    """A new movement from serializer ``validated_data``, audited as ``tank_movement.created``."""
    with transaction.atomic():
        movement = TankMovement(**data)
        to_stock_form(movement)
        movement.save()
        audit("tank_movement.created", {"movement_id": movement.id, "tank_id": movement.storage_tank_id},
              actor=actor, target=movement, after=movement_snapshot(movement))
        return movement


def update_movement(pk, data, *, actor):
    with transaction.atomic():
        movement = _locked_movement(pk)
        _from_api(movement)  # the request's litres are signed: compared and applied as such
        changed = _changed(movement, data, MOVEMENT_FIELDS)
        if not changed:
            return movement
        before = movement_snapshot(movement)
        for key, value in data.items():
            setattr(movement, key, value)
        to_stock_form(movement)
        movement.save()
        audit("tank_movement.updated", {"movement_id": movement.id, "tank_id": movement.storage_tank_id, **_payload(changed)},
              actor=actor, target=movement, before=before, after=movement_snapshot(movement))
        return movement


def delete_movement(pk, *, actor):
    with transaction.atomic():
        movement = _locked_movement(pk)
        audit("tank_movement.deleted", {"movement_id": movement.id, "tank_id": movement.storage_tank_id},
              actor=actor, target=movement, before=movement_snapshot(movement))
        movement.delete()
