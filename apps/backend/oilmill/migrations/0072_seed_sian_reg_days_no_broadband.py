"""Domain review of wave E, B3 (data): the SIAN registration term of the mills in an area without
broadband, 7 days (guida rapida al registro olio SIAN v6, §7.3), a ``RegulatoryThreshold`` the
stock policy ``sian_no_broadband`` picks instead of ``SIAN_REG_DAYS``. A row that already exists
(same code and ``valid_from``) is left alone. Reverse: the seeded row is deleted; versions added
later stay.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

GUIDA_V6 = (
    "https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/"
    "297e0552-06c6-b910-5e1f-884195618f0a"
)
CODE = "SIAN_REG_DAYS_NO_BROADBAND"
VALID_FROM = date(2014, 1, 1)


def seed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.get_or_create(
        code=CODE,
        valid_from=VALID_FROM,
        defaults={
            "value": Decimal("7"),
            "unit": "DAYS",
            "period": "operation",
            "source_title": "Guida rapida registro olio SIAN v6 §7.3",
            "source_url": GUIDA_V6,
            "notes": "Termine di registrazione per le imprese in zone senza banda larga (deroga ai 6 giorni). "
                     "Si applica con la regola delle giacenze «zona senza banda larga».",
        },
    )


def unseed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.filter(code=CODE, valid_from=VALID_FROM).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0071_domain_compliance_stock")]

    operations = [migrations.RunPython(seed, unseed)]
