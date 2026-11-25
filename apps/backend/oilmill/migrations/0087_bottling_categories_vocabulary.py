"""Wave F fix round, bottling (domain review M1): the category of the lots recorded before the
shared vocabulary (oilmill.oil_categories) gets its code: ``extra_virgin`` -> ``evo``,
``unclassified`` -> ``pending`` (``virgin`` and ``lampante`` are already codes). A row with
another name (``olive_oil``, ``pomace_oil``: never from a milling) keeps it: no code fits it,
and the SIAN check of its TL shows it.

Reverse: ``evo`` -> ``extra_virgin``, ``pending`` -> ``unclassified``, the names ADM-3 wrote
before; a lot recorded with the codes reads them as the old code did. The mapping is inline: a
migration never imports the code of the app, which may change."""

from django.db import migrations

FORWARD = {"extra_virgin": "evo", "unclassified": "pending"}
BACKWARD = {code: name for name, code in FORWARD.items()}


def _rename(apps, mapping):
    BottlingRun = apps.get_model("oilmill", "BottlingRun")
    for old, new in mapping.items():
        BottlingRun.objects.filter(category=old).update(category=new)


def forward(apps, schema_editor):
    _rename(apps, FORWARD)


def backward(apps, schema_editor):
    _rename(apps, BACKWARD)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0086_bottling_fix_round_schema"),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
