"""Review of wave E, C2 (data): the default VAT rate of the price list items without their own,
``RegulatoryThreshold`` ``DEFAULT_VAT_RATE``, 4 % (unit ``PERCENT``).

The rate of a milling for third parties is the one of the good produced (DPR 633/72 art. 16
c. 3): 4 % for olive oil is the review's suggestion, still a question for the commercialista
(amministrazione-revisione-ondata-e.md, "Commercialista" 2). With the default
``price_list_vat_mode = included`` it changes no amount: it only says how much VAT the gross
amounts contain. The superuser versions it like the other thresholds.

A row that already exists (same code and ``valid_from``) is left alone. Reverse: the seeded row
is deleted; versions added later stay.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

CODE = "DEFAULT_VAT_RATE"
VALID_FROM = date(1973, 1, 1)  # DPR 633/72 in force: before any partita of the system
DPR_633_16 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art16"


def seed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.get_or_create(
        code=CODE,
        valid_from=VALID_FROM,
        defaults={
            "value": Decimal("4.0000"),
            "unit": "PERCENT",
            "period": "operation",
            "source_title": "DPR 633/72 art. 16 c. 3 (aliquota del bene prodotto)",
            "source_url": DPR_633_16,
            "notes": "Aliquota IVA delle voci di listino senza una propria (revisione C2). "
            "Da confermare con il commercialista.",
        },
    )


def unseed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.filter(code=CODE, valid_from=VALID_FROM).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0076_fiscal_review_link_tickets")]

    operations = [migrations.RunPython(seed, unseed)]
