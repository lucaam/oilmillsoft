"""Wave H, WH-C (data; docs/specs/parere-ondata-h.md §2.2 points 5-6, §2.1), seeded as the wave G and H0
seeds (0093, 0108, 0112), with the sources as the opinion read them on 26/11/2026:

- the e-invoice series ``AS``: the invoices the cooperative issues on behalf of its contributing members
  at each payment of the price (DPR 633/72 art. 34 c. 7, from 1/1/2027 TU IVA art. 133 c. 6; TD01,
  SoggettoEmittente CC). A series of its own, registered apart as the self-invoices, is the opinion's
  example "AS" and is **to be verified** with the commercialista (§2.6 question 2);
- the threshold ``COOP_RISTORNO_WITHHOLDING_PERCENT`` 12.50 ``PERCENT`` from 2027-01-01: the optional
  withholding on the ristorni assigned to the capital of the members who are natural persons (TU imposte
  sui redditi, D.Lgs. 117/2026, art. 266 c. 2, verified by the opinion). The rule before 2027 (art. 6
  c. 2 DL 63/2002) was not read: no row before 2027, so a resolution of 2026 asks the rate
  (``ristorno_withholding_rate_missing``) instead of a value without a source.

A row already present (same key) is left alone. Reverse: the rows seeded here are deleted, the series
only while no e-invoice uses it.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

SERIES = {"code": "AS", "description": "Fatture per conto dei soci conferenti art. 34 c. 7 DPR 633/72 (da verificare)",
          "self_invoice": True, "document_types": ["TD01"]}
TUIR_117 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-06-19;117"
THRESHOLD = {
    "code": "COOP_RISTORNO_WITHHOLDING_PERCENT", "value": Decimal("12.50"), "unit": "PERCENT", "period": "operation",
    "valid_from": date(2027, 1, 1), "source_title": "D.Lgs. 117/2026 (TU imposte sui redditi) art. 266 c. 2",
    "source_url": TUIR_117,
    "notes": "Ritenuta facoltativa del 12,50 % a titolo d'imposta sui ristorni imputati a capitale dei soci persone fisiche, "
             "su delibera assembleare; esclusi gli imprenditori e i titolari di partecipazioni qualificate; versamento entro "
             "il 16 del mese successivo al trimestre della delibera. La regola fino al 31/12/2026 (art. 6 c. 2 DL 63/2002) non "
             "è stata riletta: nessun valore prima del 2027. Letto il 26/11/2026 (parere ondata H).",
}


def seed(apps, schema_editor):
    fields = dict(SERIES)
    apps.get_model("oilmill", "EInvoiceSeries").objects.get_or_create(code=fields.pop("code"), defaults=fields)
    fields = dict(THRESHOLD)
    apps.get_model("oilmill", "RegulatoryThreshold").objects.get_or_create(
        code=fields.pop("code"), valid_from=fields.pop("valid_from"), defaults=fields)


def unseed(apps, schema_editor):
    EInvoiceSeries = apps.get_model("oilmill", "EInvoiceSeries")
    used = apps.get_model("oilmill", "EInvoice").objects.values_list("series_id", flat=True)
    EInvoiceSeries.objects.filter(code=SERIES["code"]).exclude(pk__in=used).delete()
    apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(
        code=THRESHOLD["code"], valid_from=THRESHOLD["valid_from"]).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0121_whc_cooperative_schema")]

    operations = [migrations.RunPython(seed, unseed)]
