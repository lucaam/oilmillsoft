"""Wave F, ADM-3 (data, written by F0; docs/specs/amministrazione-sian-pacchetti.md §8.2): the
initial packaging formats, all "packaged" within the default limit of 5 L (guida v6 §7.5). A
format whose code already exists is left alone. Reverse: the seeded formats that no request,
run or delivery note uses are deleted; a used one stays (PROTECT), deactivated by hand if needed.

``seed_formats`` is idempotent: the tests that need the catalogue after a transactional test
(which empties the tables) call it again.
"""

from decimal import Decimal

from django.db import migrations

# code, name, kind, capacity in litres
FORMATS = (
    ("LAT5", "Latta 5 L", "can", Decimal("5.000")),
    ("LAT3", "Latta 3 L", "can", Decimal("3.000")),
    ("BOT100", "Bottiglia 1 L", "bottle", Decimal("1.000")),
    ("BOT075", "Bottiglia 0,75 L", "bottle", Decimal("0.750")),
    ("BOT050", "Bottiglia 0,5 L", "bottle", Decimal("0.500")),
    ("BOT025", "Bottiglia 0,25 L", "bottle", Decimal("0.250")),
)
CODES = tuple(code for code, *_ in FORMATS)


def seed_formats(apps, schema_editor):
    PackagingFormat = apps.get_model("oilmill", "PackagingFormat")
    for position, (code, name, kind, capacity) in enumerate(FORMATS, start=1):
        PackagingFormat.objects.get_or_create(
            code=code,
            defaults={"name": name, "kind": kind, "capacity_liters": capacity, "position": position * 10},
        )


def unseed_formats(apps, schema_editor):
    PackagingFormat = apps.get_model("oilmill", "PackagingFormat")
    used = set()
    for model in ("BottlingOrderLine", "BottlingRunLine", "DeliveryNoteLine"):
        used |= set(apps.get_model("oilmill", model).objects.filter(format__isnull=False).values_list("format_id", flat=True))
    PackagingFormat.objects.filter(code__in=CODES).exclude(pk__in=used).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0079_adm3_bottling")]

    operations = [migrations.RunPython(seed_formats, unseed_formats)]
