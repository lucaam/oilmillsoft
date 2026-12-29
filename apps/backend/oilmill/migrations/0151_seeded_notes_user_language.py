"""The notes and sources seeded by the earlier data migrations, without the internal references (the opinions and
reviews of the development, their paragraphs, the requirement numbers, the migration numbers, field names): the
user reads them on the thresholds, legal references, VAT natures, spreading rules and processing lines.

Each fragment is replaced where it still appears, also in notes edited since; the rest of the text is left alone.
Reverse: the old fragments back.
"""

from django.db import migrations
from django.db.models import Value
from django.db.models.functions import Replace

READ_26 = ("Letto il 26/11/2026 (parere ondata H).", "Fonte letta il 26/11/2026.")

# (model, field): (old fragment, new fragment), applied in order
FRAGMENTS = {
    ("RegulatoryThreshold", "notes"): (
        READ_26,
        ("Letto il 27/11/2026 (revisione di dominio WH-C, A-3).", "Fonte letta il 27/11/2026."),
        ("DL 63/2002 (riga dal 2021, migrazione 0124).", "DL 63/2002 (versione della soglia dal 2021)."),
        ("Limite all'uso del contante (R6).", "Limite all'uso del contante."),
        ("Olio per autoconsumo senza fascicolo aziendale (R1).", "Olio per autoconsumo senza fascicolo aziendale."),
        ("Annotazione mensile per gli olivicoltori (R3):", "Annotazione mensile per gli olivicoltori:"),
        ("Produttori agricoli in regime di esonero (R8);", "Produttori agricoli in regime di esonero;"),
        ("Termine di registrazione delle operazioni nel registro telematico (R4).",
         "Termine di registrazione delle operazioni nel registro telematico."),
        ("Termine di pagamento tra imprese in assenza di accordo (R11).",
         "Termine di pagamento tra imprese in assenza di accordo."),
        ("Oltre questi giorni serve un accordo espresso tra le imprese (R11).",
         "Oltre questi giorni serve un accordo espresso tra le imprese."),
        ("Quali punti di misura contano è la domanda Q-ICQRF-3.",
         "Quali punti di misura contino è da chiarire con l'ICQRF."),
        ("voci di listino senza una propria (revisione C2).", "voci di listino senza una propria."),
    ),
    ("TaxLegalReference", "notes"): (
        ("Verificato nel parere dell'ondata H (26/11/2026).", "Testo verificato il 26/11/2026."),
        ("Da riscontrare (parere ondata G §3.5).", "Riferimento da riscontrare."),
        ("letto su Normattiva per il parere dell'ondata H, 26/11/2026", "letto su Normattiva il 26/11/2026"),
        ("il riferimento del TU dal 2027 non è individuato (parere §3.5).",
         "il riferimento del TU dal 2027 non è ancora individuato."),
        ("Dalla mappatura dell'ondata E: articolo del TU IVA da riscontrare.", "Articolo del TU IVA da riscontrare."),
    ),
    ("VatNatureCode", "source"): (
        ("(NaturaType); stamp_duty da verificare (parere §3.3)", "(NaturaType); obbligo di bollo da verificare"),
        ("(NaturaType, letto il 26/11/2026); stamp_duty da verificare",
         "(NaturaType, letto il 26/11/2026); obbligo di bollo da verificare"),
        ("(NaturaType); bollo dovuto secondo la revisione F-4: da riscontrare",
         "(NaturaType); bollo dovuto, da riscontrare"),
    ),
    ("SpreadingRuleSet", "notes"): (
        ("scelte prudenti del parere, non testo di legge", "scelte prudenti, non testo di legge"),
    ),
    ("ProcessingLine", "notes"): (
        ("Linea di default: il sistema di estrazione", "Linea predefinita: il sistema di estrazione"),
    ),
}


def _replace(apps, reverse):
    for (model_name, field), pairs in FRAGMENTS.items():
        manager = apps.get_model("oilmill", model_name).objects
        for old, new in reversed(pairs) if reverse else pairs:
            if reverse:
                old, new = new, old
            manager.filter(**{f"{field}__contains": old}).update(**{field: Replace(field, Value(old), Value(new))})


def forwards(apps, schema_editor):
    _replace(apps, reverse=False)


def backwards(apps, schema_editor):
    _replace(apps, reverse=True)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0150_bottling_run_reclassified_by")]

    operations = [migrations.RunPython(forwards, backwards)]
