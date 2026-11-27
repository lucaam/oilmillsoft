"""Domain fix of wave H, M-5 (data): the oil "in attesa di classificazione" is not put on sale (guida
SIAN v6 §7.7 p. 56: the category is only for the virgin oils "non ancora posti in commercio"). The
policy ``bulk_sale_unclassified`` loses its ``confirm`` (0131): a policy that had it becomes ``block``.

Reverse: nothing to undo. The value ``confirm`` is gone from the choices, and which policy had it is
not kept: the row stays ``block`` (documented, the safe value).
"""

from django.db import migrations


def to_block(apps, schema_editor):
    apps.get_model("oilmill", "AdminPolicy").objects.exclude(bulk_sale_unclassified="block").update(bulk_sale_unclassified="block")


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0131_hfd_schema")]

    operations = [migrations.RunPython(to_block, migrations.RunPython.noop)]
