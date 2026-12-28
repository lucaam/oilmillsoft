"""The notes of the withholding's threshold row from 2021 (DL 63/2002 art. 6 c. 2) name the holders of qualified
participations among the excluded (art. 67 c. 1 lett. c TUIR), as the row from 2027 does. Notes edited since 0124
are left alone. Reverse: the notes of 0124 back."""

from datetime import date

from django.db import migrations

CODE = "COOP_RISTORNO_WITHHOLDING_PERCENT"
EXCLUDED_0124 = "esclusi gli imprenditori dell'art. 65 c. 1 TUIR."
EXCLUDED = ("esclusi gli imprenditori dell'art. 65 c. 1 TUIR e i titolari di partecipazioni qualificate (art. 67 c. 1 "
            "lett. c TUIR).")
NOTES_0124 = (
    "Ritenuta facoltativa del 12,50 % a titolo d'imposta sui ristorni imputati ad aumento del capitale dei soci "
    "persone fisiche, su delibera assembleare; esclusi gli imprenditori dell'art. 65 c. 1 TUIR. L'olivicoltore con "
    "reddito agrario sembra incluso (da verificare con il commercialista). Letto il 27/11/2026 (revisione di "
    "dominio WH-C, A-3). Dal 1/1/2027 la regola è l'art. 266 c. 2 D.Lgs. 117/2026."
)
NOTES = NOTES_0124.replace(EXCLUDED_0124, EXCLUDED)


def _rows(apps, notes):
    return apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code=CODE, valid_from=date(2021, 1, 1),
                                                                         notes=notes)


def forwards(apps, schema_editor):
    _rows(apps, NOTES_0124).update(notes=NOTES)


def backwards(apps, schema_editor):
    _rows(apps, NOTES).update(notes=NOTES_0124)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0134_app_brand_colors")]

    operations = [migrations.RunPython(forwards, backwards)]
