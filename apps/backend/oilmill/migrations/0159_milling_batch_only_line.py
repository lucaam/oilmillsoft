"""The millings recorded without a line while the mill had a single one take it: the line was then
read from the only active line (ProcessingLine.for_batch), and a second line activated later would
leave them without one. Only when the mill has ever had exactly one line (no ambiguity); otherwise
nothing changes. Reverse: nothing to restore (the line was implied)."""

from django.db import migrations


def forwards(apps, schema_editor):
    ProcessingLine = apps.get_model("oilmill", "ProcessingLine")
    MillingBatch = apps.get_model("oilmill", "MillingBatch")
    lines = list(ProcessingLine.objects.values_list("id", flat=True)[:2])
    if len(lines) == 1:
        MillingBatch.objects.filter(line__isnull=True).update(line_id=lines[0])


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0158_audit_queue_removed_partita_number")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
