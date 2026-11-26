"""WH-E (docs/specs/parere-ondata-h.md §4.2 point 2): the "a freddo" of the lots bottled before WH-E,
the open point of wave G "il confezionamento non memorizza il flag a freddo" (docs/piano-ripresa.md §6).

For every lot not reversed, the flags of its tank just before its unload, read as
services.quality_cold.tank_cold_state reads them: the movements of the tank in order, without the
reversed ones and their reversals; an incoming movement (a milling, a molenda, a transfer in, an
opening balance, a legacy row) takes the ``cold_after`` stored on it (none before wave G: not cold,
a legacy row never), a tank that goes empty starts again. The lots after WH-E take the same value
when they are recorded (services.bottling). The way back puts every lot back to False (the columns
go away with 0125's way back).
"""

from decimal import Decimal

from django.db import migrations
from django.db.models import Q

FLAGS = ("cold_extraction", "first_cold_pressing")
INCOMING = ("milling_load", "molenda_load", "transfer_in", "opening_balance", "legacy")


def tank_state(TankMovement, tank_id, movement):
    reversed_ids = set(
        TankMovement.objects.filter(storage_tank_id=tank_id, kind="reversal").values_list("reverses_id", flat=True)
    )
    rows = (
        TankMovement.objects.filter(storage_tank_id=tank_id).exclude(kind="reversal").exclude(pk__in=reversed_ids)
        .filter(Q(moved_at__lt=movement.moved_at) | Q(moved_at=movement.moved_at, id__lt=movement.id))
        .order_by("moved_at", "id").values_list("kind", "direction", "kg", "liters", "cold_after")
    )
    stock, state = Decimal("0"), None
    for kind, direction, kg, liters, stored in rows:
        amount = (kg if kg is not None else (liters or Decimal("0"))) * direction
        if direction == 1 and kind in INCOMING:
            after = stored if kind != "legacy" and isinstance(stored, dict) else {}
            state = {flag: bool(after.get(flag)) for flag in FLAGS}
        stock += amount
        if stock <= 0:
            state = None
    return state


def backfill(apps, schema_editor):
    BottlingRun = apps.get_model("oilmill", "BottlingRun")
    TankMovement = apps.get_model("oilmill", "TankMovement")
    for run in BottlingRun.objects.filter(reversed_at__isnull=True).select_related("tank_movement").order_by("id").iterator():
        state = tank_state(TankMovement, run.tank_id, run.tank_movement)
        if state and any(state.values()):
            BottlingRun.objects.filter(pk=run.pk).update(**state)


def unfill(apps, schema_editor):
    apps.get_model("oilmill", "BottlingRun").objects.update(cold_extraction=False, first_cold_pressing=False)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0125_whe_labels_schema")]

    operations = [migrations.RunPython(backfill, unfill)]
