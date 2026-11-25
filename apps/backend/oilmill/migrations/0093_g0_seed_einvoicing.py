"""Wave G, G0 (data, written by G0; docs/specs/parere-ondata-g.md §3.3-§3.4, §3.8):

- the ``RegulatoryThreshold`` rows of the e-invoices: ``INVOICE_ISSUE_DAYS`` 12 (an immediate
  invoice within 12 days of the operation, DPR 633/72 art. 21 c. 4; AdE compilation guide v1.10
  p. 7), ``DEFERRED_INVOICE_DAY`` 15 (a deferred invoice by the 15th of the next month, art. 21 c. 4
  lett. a; guide pp. 26-27), ``BOLLO_THRESHOLD`` 77.47 EUR and ``BOLLO_AMOUNT`` 2.00 EUR (the stamp
  duty of the invoices without VAT, DPR 642/1972 tariff annex A part I art. 13, to be checked on the
  AdE guide of June 2026). ``AGRI_COMPENSATION_OLIVE_OIL`` (the compensation rate of the olive oil
  for the self-invoice of art. 34 c. 6) is named in services.thresholds but **not** seeded: the
  table was not read, it waits for the commercialista. The dates only date the versions (the rules
  are older or contemporary): to be checked;
- the numbering series ``A`` (TD01, TD02, TD04, TD24) and ``AF`` (the self-invoices of art. 34
  c. 6, registered apart), to be confirmed by the commercialista.

A row already present (same key) is left alone (``seed`` is idempotent). Reverse: the thresholds
seeded here are deleted (versions added later stay), the series only when no e-invoice uses them.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

GUIDE_V110 = "https://www.agenziaentrate.gov.it/portale/documents/d/guest/guida_compilazione-fe-esterometro-v1-10_aprile_2025"
BOLLO = "https://www.agenziaentrate.gov.it/portale/imposta-di-bollo-sulle-fatture-elettroniche"
TO_CHECK = "Decorrenza da riscontrare."
# code, value, unit, valid_from, title, url, notes
THRESHOLDS = (
    ("INVOICE_ISSUE_DAYS", "12", "DAYS", date(2019, 7, 1), "DPR 633/72 art. 21 c. 4 (guida AdE v1.10, p. 7)", GUIDE_V110,
     f"Fattura immediata (TD01) entro 12 giorni dall'effettuazione dell'operazione. {TO_CHECK}"),
    ("DEFERRED_INVOICE_DAY", "15", "DAYS", date(2019, 1, 1), "DPR 633/72 art. 21 c. 4 lett. a) (guida AdE v1.10, pp. 26-27)",
     GUIDE_V110, f"Fattura differita (TD24) entro il giorno 15 del mese successivo alle operazioni. {TO_CHECK}"),
    ("BOLLO_THRESHOLD", "77.47", "EUR", date(2019, 1, 1), "DPR 642/1972, tariffa all. A, parte I, art. 13", BOLLO,
     f"Bollo sulle fatture con importi senza IVA oltre 77,47 €: da riscontrare sulla guida AdE (giugno 2026). {TO_CHECK}"),
    ("BOLLO_AMOUNT", "2.00", "EUR", date(2019, 1, 1), "DPR 642/1972, tariffa all. A, parte I, art. 13", BOLLO,
     f"Importo del bollo virtuale sulle fatture elettroniche: da riscontrare sulla guida AdE (giugno 2026). {TO_CHECK}"),
)

SERIES = (
    {"code": "A", "description": "Fatture, fatture differite e note di credito", "self_invoice": False,
     "document_types": ["TD01", "TD02", "TD04", "TD24"]},
    {"code": "AF", "description": "Autofatture art. 34 c. 6 DPR 633/72 (registrazione separata)", "self_invoice": True,
     "document_types": ["TD01"]},
)


def seed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, value, unit, valid_from, title, url, notes in THRESHOLDS:
        RegulatoryThreshold.objects.get_or_create(
            code=code, valid_from=valid_from,
            defaults={"value": Decimal(value), "unit": unit, "period": "operation", "source_title": title,
                      "source_url": url, "notes": notes},
        )
    EInvoiceSeries = apps.get_model("oilmill", "EInvoiceSeries")
    for row in SERIES:
        fields = dict(row)
        EInvoiceSeries.objects.get_or_create(code=fields.pop("code"), defaults=fields)


def unseed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, _value, _unit, valid_from, *_rest in THRESHOLDS:
        RegulatoryThreshold.objects.filter(code=code, valid_from=valid_from).delete()
    used = set(apps.get_model("oilmill", "EInvoice").objects.values_list("series_id", flat=True))
    apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code__in=[row["code"] for row in SERIES]).exclude(
        pk__in=used).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0092_g0_einvoicing")]

    operations = [migrations.RunPython(seed, unseed)]
