"""Wave E, F6+ADM-2 (data): the tank movements recorded before wave E, in the form of the new
columns (docs/specs/amministrazione-sian-pacchetti.md §4.2). For every ``legacy`` movement:

- a negative ``adjustment`` gets direction −1 and its litres in absolute value;
- an ``unload`` gets direction −1;
- ``kg`` = |litres| × the density of the linked batch, or × 0.9160 (2 decimals, HALF_UP), with
  the density used kept in ``density_kg_per_l``;
- ``owner`` and ``ticket`` come from the batch (its partita's customer), when there is one.

Negative balances of old data are not corrected here (ADM-2 shows them as
``stock_negative_legacy``). ``StorageTank.current_liters`` reads both forms
(``TankMovement.signed_liters``), so the tanks' volumes do not change.

Reverse: the litres get their sign back, the direction goes back to 1, kilos, density, owner
and partita are cleared.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import migrations

DEFAULT_DENSITY = Decimal("0.9160")
CENT = Decimal("0.01")
BATCH_SIZE = 500


def _legacy(TankMovement):
    return TankMovement.objects.filter(kind="legacy").order_by("id")


def backfill(apps, schema_editor):
    TankMovement = apps.get_model("oilmill", "TankMovement")
    movements = _legacy(TankMovement).select_related("milling_batch__ticket")
    changed = []
    for movement in movements.iterator(chunk_size=BATCH_SIZE):
        liters = movement.liters or Decimal("0")
        if movement.movement_type == "adjustment" and liters < 0:
            movement.direction = -1
            movement.liters = -liters
        elif movement.movement_type == "unload":
            movement.direction = -1
        batch = movement.milling_batch
        density = (batch.oil_density_kg_per_l if batch is not None else None) or DEFAULT_DENSITY
        movement.density_kg_per_l = density
        movement.kg = (abs(liters) * density).quantize(CENT, rounding=ROUND_HALF_UP)
        if batch is not None:
            movement.ticket_id = batch.ticket_id
            movement.owner_id = batch.ticket.customer_id
        changed.append(movement)
        if len(changed) >= BATCH_SIZE:
            TankMovement.objects.bulk_update(changed, ["direction", "liters", "density_kg_per_l", "kg", "ticket", "owner"])
            changed = []
    if changed:
        TankMovement.objects.bulk_update(changed, ["direction", "liters", "density_kg_per_l", "kg", "ticket", "owner"])


def restore(apps, schema_editor):
    TankMovement = apps.get_model("oilmill", "TankMovement")
    legacy = _legacy(TankMovement)
    for movement in legacy.filter(movement_type="adjustment", direction=-1).iterator(chunk_size=BATCH_SIZE):
        movement.liters = -abs(movement.liters)
        movement.save(update_fields=["liters"])
    legacy.update(direction=1, kg=None, density_kg_per_l=None, owner=None, ticket=None)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0063_adm2_stock")]

    operations = [migrations.RunPython(backfill, restore)]
