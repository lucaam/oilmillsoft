"""Wave E, E0 (data): the legal thresholds in force (docs/specs/amministrazione-sian-pacchetti.md
§2 E0, from fase-2-pagamenti-e-limiti.md §2.3), without ``OIL_DENSITY``: the density has one
source, ``AppConfiguration.oil_density_kg_per_l`` (F1).

A row that already exists (same code and ``valid_from``) is left alone. Reverse: the seeded
rows (code and ``valid_from``) are deleted; versions added later by the superuser stay.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

DLGS_231_2007_49 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2007-11-21;231~art49"
L_9_2013_16 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art16"
DM_2013 = (
    "https://www.gazzettaufficiale.it/atto/serie_generale/caricaDettaglioAtto/originario"
    "?atto.dataPubblicazioneGazzetta=2014-02-08&atto.codiceRedazionale=14A00759"
)
DPR_633_34 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34"
DLGS_231_2002_4 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2002-10-09;231~art4"

# code, value, unit, period, valid_from, source title, source url, notes
THRESHOLDS = (
    ("CASH_LIMIT", "5000", "EUR", "operation", date(2023, 1, 1),
     "D.Lgs. 231/2007 art. 49 c. 3-bis", DLGS_231_2007_49,
     "Limite all'uso del contante (R6)."),
    ("FASCICOLO_SELF_USE_MAX", "350", "KG", "campaign", date(2016, 8, 25),
     "L. 9/2013 art. 16 c. 3-bis", L_9_2013_16,
     "Olio per autoconsumo senza fascicolo aziendale (R1). Data di vigore della L. 154/2016 da verificare."),
    ("MONTHLY_REG_MAX", "700", "KG", "campaign", date(2014, 1, 1),
     "DM 23/12/2013 art. 5 c. 5", DM_2013,
     "Annotazione mensile per gli olivicoltori (R3): valore e data da verificare."),
    ("AGRI_EXEMPT_TURNOVER", "7000", "EUR", "year", date(2014, 1, 1),
     "DPR 633/72 art. 34 c. 6", DPR_633_34,
     "Produttori agricoli in regime di esonero (R8); dal 2027 TU IVA art. 133 c. 5."),
    ("SIAN_REG_DAYS", "6", "DAYS", "operation", date(2014, 1, 1),
     "DM 23/12/2013 art. 5 c. 4", DM_2013,
     "Termine di registrazione delle operazioni nel registro telematico (R4)."),
    ("B2B_TERMS_DAYS", "30", "DAYS", "operation", date(2013, 1, 1),
     "D.Lgs. 231/2002 art. 4 c. 2", DLGS_231_2002_4,
     "Termine di pagamento tra imprese in assenza di accordo (R11)."),
    ("B2B_TERMS_AGREEMENT_OVER", "60", "DAYS", "operation", date(2013, 1, 1),
     "D.Lgs. 231/2002 art. 4 c. 3", DLGS_231_2002_4,
     "Oltre questi giorni serve un accordo espresso tra le imprese (R11)."),
)


def seed_thresholds(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, value, unit, period, valid_from, title, url, notes in THRESHOLDS:
        RegulatoryThreshold.objects.get_or_create(
            code=code,
            valid_from=valid_from,
            defaults={
                "value": Decimal(value),
                "unit": unit,
                "period": period,
                "source_title": title,
                "source_url": url,
                "notes": notes,
            },
        )


def remove_thresholds(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, _value, _unit, _period, valid_from, _title, _url, _notes in THRESHOLDS:
        RegulatoryThreshold.objects.filter(code=code, valid_from=valid_from).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0060_e0_policy_thresholds")]

    operations = [migrations.RunPython(seed_thresholds, remove_thresholds)]
