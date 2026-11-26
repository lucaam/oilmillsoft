"""Wave G, G0 (data, written by G0; docs/specs/parere-ondata-g.md §0 G0-1, G0-2 and §1.2):

- the processing line ``L1`` "Linea 1", active, with the extraction system not set (``""``):
  which system the mill uses is a question for the owner (§1.6, §5), and until it is said no
  milling gets an "a freddo" flag;
- the ``RegulatoryThreshold`` ``COLD_EXTRACTION_MAX_C`` 27.0 °C (unit ``CELSIUS``), the limit of
  "prima spremitura a freddo" and "estratto a freddo": "a meno di 27 °C", a strict comparison
  (Reg. delegato UE 2022/2104 art. 10 lett. a and b), from 24/11/2022 (its entry into force,
  art. 14);
- the ``OilQualityLimit`` rows of annex I for extra virgin, virgin and lampante, in two versions with
  the same values: Reg. delegato UE 2022/2104, annex I, table A, from 24/11/2022 to 23/10/2026; then
  the annex I as replaced by Reg. delegato UE 2026/2358 (in force 24/10/2026), from 24/10/2026
  (https://eur-lex.europa.eu/legal-content/IT/TXT/HTML/?uri=CELEX:32026R2358).
  Each limit at the decimals the table prints, because note a) says the results are expressed with
  the same number of decimals as the characteristic, the last digit raised by one when the next
  one is above 4 (services.quality rounds half up): ΔK "≤ 0,01" (2 decimals, extra virgin and
  virgin), the virgin's acidity "≤ 2,0" and the lampante's "> 2,0" (1 decimal), the extra
  virgin's "≤ 0,80" (2). The lampante's Md > 3.5 carries note 3 (the Md may be ≤ 3.5 when the
  Mf is 0.0), read in the text of 2026/2358 (``verified``). The version of 2026/2358 adds the waxes
  as purity criteria (a warning, never a category): C42+C44+C46 ≤ 150 mg/kg for extra virgin and
  virgin, C40+C42+C44+C46 ≤ 300 mg/kg for lampante; the 2022 table B was not readable, none of its
  limits is seeded.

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

VALID_TO_2022 = date(2026, 10, 23)
VALID_FROM_2026 = date(2026, 10, 24)
TABLE_A = "Reg. delegato (UE) 2022/2104, allegato I, tabella A"
TABLE_2026 = "Reg. delegato (UE) 2026/2358, allegato I (sostituisce l'allegato I del Reg. 2022/2104)"
NOTE_A = ("Nota a): risultati con lo stesso numero di decimali della caratteristica; l'ultima cifra aumenta di "
          "un'unità se la successiva è maggiore di 4.")
NOTE_3 = ("Nota 3: la mediana del difetto può essere inferiore o uguale a 3,5 quando la mediana del fruttato è "
          "uguale a 0,0.")
NOTE_PURITY = "Criterio di purezza: fuori limite è un avviso, la categoria resta una decisione umana."
# parameter, category, comparison, value, decimals, notes: table A, the same in both versions
TABLE_A_LIMITS = (
    ("free_acidity", "evo", "lte", "0.80", 2, NOTE_A),
    ("peroxide_value", "evo", "lte", "20.0", 1, NOTE_A),
    ("k232", "evo", "lte", "2.50", 2, NOTE_A),
    ("k_ext", "evo", "lte", "0.22", 2, NOTE_A),
    ("delta_k", "evo", "lte", "0.01", 2, NOTE_A),
    ("median_defect", "evo", "eq", "0.0", 1, NOTE_A),
    ("median_fruity", "evo", "gt", "0.0", 1, NOTE_A),
    ("ethyl_esters", "evo", "lte", "35", 0, NOTE_A),
    ("free_acidity", "virgin", "lte", "2.0", 1, NOTE_A),
    ("peroxide_value", "virgin", "lte", "20.0", 1, NOTE_A),
    ("k232", "virgin", "lte", "2.60", 2, NOTE_A),
    ("k_ext", "virgin", "lte", "0.25", 2, NOTE_A),
    ("delta_k", "virgin", "lte", "0.01", 2, NOTE_A),
    ("median_defect", "virgin", "lte", "3.5", 1, NOTE_A),
    ("median_fruity", "virgin", "gt", "0.0", 1, NOTE_A),
    # the lampante (note c: acidity and Md may both be outside the values given; note 3)
    ("free_acidity", "lampante", "gt", "2.0", 1, NOTE_A),
    ("median_defect", "lampante", "gt", "3.5", 1, f"{NOTE_A} {NOTE_3}"),
)
# the waxes of 2026/2358 (purity, a warning only)
PURITY_LIMITS = (
    ("waxes", "evo", "lte", "150", 0, f"C42+C44+C46. {NOTE_PURITY}"),
    ("waxes", "virgin", "lte", "150", 0, f"C42+C44+C46. {NOTE_PURITY}"),
    ("waxes_c40_c46", "lampante", "lte", "300", 0, f"C40+C42+C44+C46. {NOTE_PURITY}"),
)
# (valid_from, valid_to, source, limits)
VERSIONS = (
    (VALID_FROM, VALID_TO_2022, f"{TABLE_A}; dal 24/10/2026 il Reg. 2026/2358", TABLE_A_LIMITS),
    (VALID_FROM_2026, None, TABLE_2026, TABLE_A_LIMITS + PURITY_LIMITS),
)
# the rows (parameter, category, valid_from) this migration seeds, for the reverse
LIMITS = tuple((parameter, category, valid_from) for valid_from, _to, _source, rows in VERSIONS
               for parameter, category, *_rest in rows)


def seed(apps, schema_editor):
    ProcessingLine = apps.get_model("oilmill", "ProcessingLine")
    ProcessingLine.objects.get_or_create(code=LINE_CODE, defaults=LINE_FIELDS)
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    RegulatoryThreshold.objects.get_or_create(code=COLD_CODE, valid_from=VALID_FROM, defaults=COLD_FIELDS)
    OilQualityLimit = apps.get_model("oilmill", "OilQualityLimit")
    for valid_from, valid_to, source, rows in VERSIONS:
        for parameter, category, comparison, value, decimals, notes in rows:
            OilQualityLimit.objects.get_or_create(
                parameter=parameter, category=category, valid_from=valid_from,
                defaults={"comparison": comparison, "value": Decimal(value), "decimals": decimals, "verified": True,
                          "source": source, "valid_to": valid_to, "notes": notes},
            )


def unseed(apps, schema_editor):
    OilQualityLimit = apps.get_model("oilmill", "OilQualityLimit")
    for parameter, category, valid_from in LIMITS:
        OilQualityLimit.objects.filter(parameter=parameter, category=category, valid_from=valid_from).delete()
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
