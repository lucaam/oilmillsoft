"""F1, oil in kilograms (data): the batches recorded in litres before Phase 2 get their kilos.

kg = L x 0.9160 (the default density, guida SIAN v6 §8.17), quantized to 0.01 HALF_UP, with
that density and the measured unit "l" recorded on the batch (e.g. 41.25 L -> 37.79 kg).
Batches without oil keep no kilos. Reverse: nothing to undo, the reverse of 0048 drops the
columns.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import migrations

DENSITY = Decimal("0.9160")
CENT = Decimal("0.01")


def backfill_oil_kg(apps, schema_editor):
    MillingBatch = apps.get_model("oilmill", "MillingBatch")
    batches = MillingBatch.objects.filter(oil_liters__gt=0, oil_kg__isnull=True).only("id", "oil_liters")
    for batch in batches.iterator():
        MillingBatch.objects.filter(pk=batch.pk).update(
            oil_kg=(batch.oil_liters * DENSITY).quantize(CENT, rounding=ROUND_HALF_UP),
            oil_density_kg_per_l=DENSITY,
            oil_measured_unit="l",
        )


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0048_oil_kg_density")]

    operations = [migrations.RunPython(backfill_oil_kg, migrations.RunPython.noop)]
