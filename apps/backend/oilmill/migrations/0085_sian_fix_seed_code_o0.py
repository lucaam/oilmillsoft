"""Wave F, fix round of the SIAN register (data; the domain review of the implementation, A1): the
code O0 "Classificazione" of the mill's own oil, from the "Guida rapida al servizio" v6.0 of
02/11/2015 (S-AGE-ABAA-C3-11001) §8.11.4, pp. 69-70, with ``verified=False`` like the codes of 0082:
the attribution of a category (extra vergine, vergine, lampante) to the mill's oil "in attesa di
classificazione". The third-party T10 is in 0082 already.

A code already present with the same ``valid_from`` is left alone (``seed`` is idempotent: the
tests call it again after a transactional test). Reverse: O0 is deleted when no register line
uses it.
"""

from datetime import date

from django.db import migrations

VALID_FROM = date(2014, 1, 1)
SOURCE = (
    "Guida rapida registro olio SIAN v6.0 del 02/11/2015, §8.11.4, pp. 69-70 "
    "(da riscontrare sulla specifica vigente)"
)
CODE = "O0"
FIELDS = {
    "description": "Classificazione (attribuzione di categoria extra vergine, vergine, lampante)",
    "unit": "kg",
    "requires_tank": True,
    "requires_lot": False,
    "requires_document": False,
    "requires_category_end": True,
    "third_party": False,
    "verified": False,
    "source": SOURCE,
}


def seed(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    SianOperationCode.objects.get_or_create(code=CODE, valid_from=VALID_FROM, defaults=FIELDS)


def unseed(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    used = apps.get_model("oilmill", "SianOperation").objects.filter(code__code=CODE).exists()
    if not used:
        SianOperationCode.objects.filter(code=CODE, valid_from=VALID_FROM).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0084_sian_fix_classification_dop_fields")]

    operations = [migrations.RunPython(seed, unseed)]
