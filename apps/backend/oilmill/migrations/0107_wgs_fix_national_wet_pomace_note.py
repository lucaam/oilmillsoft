"""Wave G, WG-S fix round (data; the domain review, S-7): the note of the national rule set seeded by
0091 said the wet pomace is "not defined" by the law. L. 574/1996 art. 1 c. 2 extends to the wet
pomace the rules on the vegetation water, art. 2 (the limits) included, art. 6 (the storage)
excluded: whether the 50 and 80 m³/ha/year hold for the wet pomace too, and how they are measured,
is a question for the environmental consultant. The limit stays empty (the prudent default: the
spreading of the wet pomace is refused, ``limit_missing``, until a region or the consultant
defines it): only the note changes.

Only a note still equal to the seeded text changes (an edited one is left alone); reverse: the
seeded text again, on the same condition.
"""

from datetime import date

from django.db import migrations

L_574_FROM = date(1996, 11, 27)
L_574_DATE = "Entrata in vigore da riscontrare (GU 265 del 12/11/1996)."
SEEDED = ("Acque 50 e 80 m³/ha (art. 2). Impianto misto a 50 e anno su 365 giorni: scelte prudenti del parere, "
          "non testo di legge. Sanse umide non definite: lo spandimento resta bloccato finché la regione non "
          f"le definisce. {L_574_DATE}")
REWRITTEN = ("Acque 50 e 80 m³/ha (art. 2). Impianto misto a 50 e anno su 365 giorni: scelte prudenti del parere, "
             "non testo di legge. Sanse umide: l'art. 1 c. 2 estende loro le norme sulle acque di vegetazione, art. 2 "
             "compreso (escluso l'art. 6 sullo stoccaggio); se i limiti di 50 e 80 m³/ha valgano anche per le sanse e "
             "come si misurano è una domanda per il consulente ambientale. Finché non risponde, il limite resta vuoto e "
             f"lo spandimento delle sanse umide è rifiutato, salvo una regola regionale. {L_574_DATE}")


def _rewrite(apps, before, after):
    SpreadingRuleSet = apps.get_model("oilmill", "SpreadingRuleSet")
    SpreadingRuleSet.objects.filter(region="national", valid_from=L_574_FROM, notes=before).update(notes=after)


def forward(apps, schema_editor):
    _rewrite(apps, SEEDED, REWRITTEN)


def backward(apps, schema_editor):
    _rewrite(apps, REWRITTEN, SEEDED)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0106_wgs_fix_ordinances_declarations")]

    operations = [migrations.RunPython(forward, backward)]
