"""``AdminPolicy.self_invoice_deferred`` keeps ``off`` only (0144): a policy that had ``on`` becomes ``off``.

Reverse: nothing to undo; which policy had ``on`` is not kept, the row stays ``off`` (documented: the value
had no effect, no service issues a deferred self-invoice)."""

from django.db import migrations


def to_off(apps, schema_editor):
    apps.get_model("oilmill", "AdminPolicy").objects.exclude(self_invoice_deferred="off").update(self_invoice_deferred="off")


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0144_customer_is_oil_operator")]

    operations = [migrations.RunPython(to_off, migrations.RunPython.noop)]
