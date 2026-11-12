"""Restore the unique (source, source_ref) constraint dropped in 0016.

Existing duplicates are never deleted here (some may be validated, billed or queued): every
record but the one to keep gets ``#dup-<id>`` appended to its source_ref, which lets the
constraint in and leaves them visible to ``manage.py weighing_duplicates``, the command that
reports them and removes the safe ones. Kept: validated, then in a partita, then the oldest.
"""

from django.db import migrations, models
from django.db.models import Count

MAX_REF = 120


def _keep_order(weighing):
    return (not weighing.is_validated, weighing.queue_ticket_id is None, weighing.pk)


def rename_duplicates(apps, schema_editor):
    Weighing = apps.get_model("oilmill", "Weighing")
    groups = (
        Weighing.objects.exclude(source_ref="")
        .values("source", "source_ref")
        .annotate(n=Count("id"))
        .filter(n__gt=1)
    )
    for group in groups:
        rows = sorted(Weighing.objects.filter(source=group["source"], source_ref=group["source_ref"]), key=_keep_order)
        for duplicate in rows[1:]:
            suffix = f"#dup-{duplicate.pk}"
            Weighing.objects.filter(pk=duplicate.pk).update(source_ref=group["source_ref"][: MAX_REF - len(suffix)] + suffix)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0044_backfill_weighing_gross")]

    operations = [
        migrations.RunPython(rename_duplicates, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="weighing",
            constraint=models.UniqueConstraint(
                condition=models.Q(("source_ref", ""), _negated=True), fields=("source", "source_ref"), name="uq_weighing_source_ref"
            ),
        ),
    ]
