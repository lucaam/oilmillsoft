"""Wave G, G0 (data, written by G0; docs/specs/parere-ondata-g.md §0 G0-1, G0-2 and §1.2):

- the processing line ``L1`` "Linea 1", active, with the extraction system not set (``""``):
  which system the mill uses is a question for the owner (§1.6, §5), and until it is said no
  milling gets an "a freddo" flag;
- the ``RegulatoryThreshold`` ``COLD_EXTRACTION_MAX_C`` 27.0 °C (unit ``CELSIUS``), the limit of
  "prima spremitura a freddo" and "estratto a freddo": "a meno di 27 °C", a strict comparison
  (Reg. delegato UE 2022/2104 art. 10 lett. a and b), from 24/11/2022 (its entry into force,
  art. 14);
- the ``OilQualityLimit`` rows of annex I, table A of the same regulation for extra virgin,
  virgin and lampante, from 24/11/2022, at the decimals of the table. Read on EUR-Lex by the
  domain opinion (verified), except the lampante's Md > 3.5, whose note 3 was not read
  (``verified=False``). Table B (waxes and the other purity criteria) was not readable: none of
  its limits is seeded.

A row already present (same key) is left alone, so ``seed`` is idempotent: the tests call it again
after a transactional test. Reverse: the limits and the threshold seeded here are deleted
(versions added later stay); the line only when no milling and no reading uses it.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

LINE_CODE = "L1"
LINE_FIELDS = {
    "name": "Linea 1",
    "extraction_system": "",
    "is_active": True,
    "notes": "Linea di default: il sistema di estrazione va indicato dal titolare (pressa, centrifuga a due, "
             "tre o due fasi e mezzo, percolazione).",
}

REG_2022_2104 = "https://eur-lex.europa.eu/legal-content/IT/TXT/HTML/?uri=CELEX:32022R2104"
VALID_FROM = date(2022, 11, 24)
COLD_CODE = "COLD_EXTRACTION_MAX_C"
COLD_FIELDS = {
    "value": Decimal("27.0"),
    "unit": "CELSIUS",
    "period": "operation",
    "source_title": "Reg. delegato (UE) 2022/2104 art. 10 lett. a) e b)",
    "source_url": REG_2022_2104,
    "notes": "«Prima spremitura a freddo» ed «estratto a freddo»: olio ottenuto «a meno di 27 °C» (confronto "
             "stretto). Quali punti di misura contano è la domanda Q-ICQRF-3.",
}

TABLE_A = "Reg. delegato (UE) 2022/2104, allegato I, tabella A"
NOTE_3 = f"{TABLE_A}; nota 3 non letta (da verificare)"
# parameter, category, comparison, value, decimals, verified, source
LIMITS = (
    ("free_acidity", "evo", "lte", "0.80", 2, True, TABLE_A),
    ("peroxide_value", "evo", "lte", "20.0", 1, True, TABLE_A),
    ("k232", "evo", "lte", "2.50", 2, True, TABLE_A),
    ("k_ext", "evo", "lte", "0.22", 2, True, TABLE_A),
    ("delta_k", "evo", "lte", "0.010", 3, True, TABLE_A),
    ("median_defect", "evo", "eq", "0.0", 1, True, TABLE_A),
    ("median_fruity", "evo", "gt", "0.0", 1, True, TABLE_A),
    ("ethyl_esters", "evo", "lte", "35", 0, True, TABLE_A),
    ("free_acidity", "virgin", "lte", "2.00", 2, True, TABLE_A),
    ("peroxide_value", "virgin", "lte", "20.0", 1, True, TABLE_A),
    ("k232", "virgin", "lte", "2.60", 2, True, TABLE_A),
    ("k_ext", "virgin", "lte", "0.25", 2, True, TABLE_A),
    ("delta_k", "virgin", "lte", "0.010", 3, True, TABLE_A),
    ("median_defect", "virgin", "lte", "3.5", 1, True, TABLE_A),
    ("median_fruity", "virgin", "gt", "0.0", 1, True, TABLE_A),
    # the lampante (note c: acidity and Md may both be outside the values given)
    ("free_acidity", "lampante", "gt", "2.00", 2, True, TABLE_A),
    ("median_defect", "lampante", "gt", "3.5", 1, False, NOTE_3),
)


def seed(apps, schema_editor):
    ProcessingLine = apps.get_model("oilmill", "ProcessingLine")
    ProcessingLine.objects.get_or_create(code=LINE_CODE, defaults=LINE_FIELDS)
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.get_or_create(code=COLD_CODE, valid_from=VALID_FROM, defaults=COLD_FIELDS)
    OilQualityLimit = apps.get_model("oilmill", "OilQualityLimit")
    for parameter, category, comparison, value, decimals, verified, source in LIMITS:
        OilQualityLimit.objects.get_or_create(
            parameter=parameter, category=category, valid_from=VALID_FROM,
            defaults={"comparison": comparison, "value": Decimal(value), "decimals": decimals, "verified": verified,
                      "source": source},
        )


def unseed(apps, schema_editor):
    OilQualityLimit = apps.get_model("oilmill", "OilQualityLimit")
    for parameter, category, *_rest in LIMITS:
        OilQualityLimit.objects.filter(parameter=parameter, category=category, valid_from=VALID_FROM).delete()
    apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code=COLD_CODE, valid_from=VALID_FROM).delete()
    line = apps.get_model("oilmill", "ProcessingLine").objects.filter(code=LINE_CODE).first()
    if line is None:
        return
    used = (apps.get_model("oilmill", "MillingBatch").objects.filter(line_id=line.pk).exists()
            or apps.get_model("oilmill", "MillingTemperatureReading").objects.filter(line_id=line.pk).exists())
    if not used:
        line.delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0088_g0_quality_lines_archive")]

    operations = [migrations.RunPython(seed, unseed)]
