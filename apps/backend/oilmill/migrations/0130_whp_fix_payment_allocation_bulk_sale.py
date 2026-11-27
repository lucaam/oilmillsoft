"""Wave H fix round (WH-P, docs/specs/parere-ondata-h.md §1.2 point 9): an incoming payment is allocated
to a bulk oil sale of the mill too. ``PaymentAllocation.credit`` becomes nullable and
``PaymentAllocation.bulk_sale`` (FK, PROTECT) is new, with the check "exactly one of credit and
bulk_sale" and one allocation per payment and sale. Every row before this migration has its credit,
so the check holds on them. The way back refuses while allocations to a bulk sale exist (the old
column takes no null): unallocate them first."""

import django.db.models.deletion
from django.db import migrations, models


def refuse_back_with_bulk_sale_allocations(apps, schema_editor):
    count = apps.get_model("oilmill", "PaymentAllocation").objects.filter(bulk_sale__isnull=False).count()
    if count:
        raise RuntimeError(f"Impossibile tornare prima della 0130: esistono {count} imputazioni di incassi a vendite di sfuso.")


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0129_whr_retail_schema"),
    ]

    operations = [
        migrations.AlterField(
            model_name="paymentallocation",
            name="credit",
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="allocations",
                to="oilmill.partitacredit",
            ),
        ),
        migrations.AddField(
            model_name="paymentallocation",
            name="bulk_sale",
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="allocations",
                to="oilmill.bulkoilsale",
            ),
        ),
        migrations.AddConstraint(
            model_name="paymentallocation",
            constraint=models.UniqueConstraint(fields=("payment", "bulk_sale"), name="uq_payment_allocation_bulk_sale"),
        ),
        migrations.AddConstraint(
            model_name="paymentallocation",
            constraint=models.CheckConstraint(
                condition=models.Q(models.Q(("bulk_sale__isnull", True), ("credit__isnull", False)),
                                   models.Q(("bulk_sale__isnull", False), ("credit__isnull", True)), _connector="OR"),
                name="payment_allocation_one_target",
            ),
        ),
        # last: on the way back it runs first
        migrations.RunPython(migrations.RunPython.noop, refuse_back_with_bulk_sale_allocations),
    ]
