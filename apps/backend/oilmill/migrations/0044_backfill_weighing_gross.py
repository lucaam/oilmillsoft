"""Existing weighings get their gross weight back: gross = net + tare (no tare = 0)."""

from decimal import Decimal

from django.db import migrations
from django.db.models import F, Value
from django.db.models.functions import Coalesce


def forwards(apps, schema_editor):
    Weighing = apps.get_model("oilmill", "Weighing")
    Weighing.objects.filter(gross_kg__isnull=True).update(gross_kg=F("net_kg") + Coalesce(F("tare_kg"), Value(Decimal("0"))))


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0043_weighing_gross_box_protect")]

    # rollback: the column is dropped by 0043's reverse, nothing to undo here
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
