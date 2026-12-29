"""One live replacement of a discarded invoice: refused while two live invoices replace the same one (discard one
first), then the partial unique constraint. Backwards the constraint is dropped."""

from django.db import migrations, models
from django.db.models import Count


def refuse_duplicates(apps, schema_editor):
    EInvoice = apps.get_model("oilmill", "EInvoice")
    duplicated = list(EInvoice.objects.filter(replaces__isnull=False).exclude(status="discarded").order_by().values("replaces_id")
                      .annotate(count=Count("id")).filter(count__gt=1).values_list("replaces_id", flat=True))
    if duplicated:
        raise RuntimeError(f"Fatture sostituite da più fatture vive (id {sorted(duplicated)}): annulla le copie prima.")


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0147_audit_queue_oil_regulatory'),
    ]

    operations = [
        migrations.RunPython(refuse_duplicates, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='einvoice',
            constraint=models.UniqueConstraint(condition=models.Q(('replaces__isnull', False), models.Q(('status', 'discarded'), _negated=True)), fields=('replaces',), name='uq_einvoice_live_replacement'),
        ),
    ]
