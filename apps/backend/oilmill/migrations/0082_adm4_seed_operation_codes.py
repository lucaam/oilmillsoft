"""Wave F, ADM-4 (data, written by F0; docs/specs/amministrazione-sian-pacchetti.md §9.2 and the
domain review of wave F): the initial operation codes of the SIAN oil register, with the titles,
sections and pages of the "Guida rapida al servizio" v6.0 of 02/11/2015 (S-AGE-ABAA-C3-11001),
all with ``verified=False``: the codes in force must be checked on the current specification
before confirming real lines (check ``code_unverified``, §13).

- third-party oil (conto terzi, §8.13): T0A, T0B, T1, T2, T3, T4 (§8.13.1); T12, T16 (§8.13.6);
  T10, T11 (§8.13.8); TL, TL1, TL2 (§8.13.9); T6, T9, TP1 (§8.13.11);
- the mill's own oil (§8.11): C4 "Carico olio da molenda" (§8.11.1; after the T6 to the owner in
  a T0B, §8.13.13); M1, M2 (§8.11.2); N (§8.11.3); O1 (§8.11.4); L, L1, L2 for the mill's own
  bottling (§8.11.6); SP, SS, losses and surpluses (§8.11.8);
- Z, the generic operation (§8.16): the notes are mandatory.

Units (§8.17): bulk oil in kg, packaged oil in litres; the packaging codes (TL, TL1, L, L1)
record both, the bulk unloaded in kg and the packaged oil loaded in litres (``kg_l``). The
category at the end is required where the guide says so (M1, M2: §8.11.2; T12, T16: §8.13.6)
and for the codes that attribute or change it (T10, T11, O1). ``valid_from`` is 2014-01-01, the
start of the telematic register (DM 23/12/2013), as ``SIAN_REG_DAYS``. A code already present with
the same ``valid_from`` is left alone. Reverse: the seeded codes that no register line uses are
deleted.

``seed_codes`` is idempotent: the tests that need the codes after a transactional test (which
empties the tables) call it again.
"""

from datetime import date

from django.db import migrations

VALID_FROM = date(2014, 1, 1)
GUIDE = "Guida rapida registro olio SIAN v6.0 del 02/11/2015"
TO_CHECK = "da riscontrare sulla specifica vigente"


def _source(where):
    return f"{GUIDE}, {where} ({TO_CHECK})"


# code: (description, unit, requires_tank, requires_lot, requires_document, requires_category_end,
#        third_party, source)
CODES = {
    # third-party oil, olives and production (§8.13.1)
    "T0A": ("Carico olive e produzione olio con restituzione immediata",
            "kg", False, False, False, False, True, _source("§8.13.1, p. 75")),
    "T0B": ("Carico olive e produzione olio stoccato presso il frantoio",
            "kg", True, False, False, False, True, _source("§8.13.1, p. 76")),
    "T1": ("Carico di olive", "kg", False, False, False, False, True, _source("§8.13.1, p. 76")),
    "T2": ("Scarico giornaliero di olive", "kg", False, False, False, False, True, _source("§8.13.1, p. 76")),
    "T3": ("Produzione di olio con restituzione immediata", "kg", False, False, False, False, True, _source("§8.13.1, p. 76")),
    "T4": ("Produzione di olio con presa in carico dell'olio di terzi",
           "kg", True, False, False, False, True, _source("§8.13.1, p. 76")),
    # third-party oil, internal movements, classification, processing, exit
    "T12": ("Movimentazione interna di olio sfuso (senza cambio di origine nel recipiente di destinazione)",
            "kg", True, False, False, True, True, _source("§8.13.6, p. 78")),
    "T16": ("Movimentazione interna di olio sfuso (con cambio di origine nel recipiente di destinazione)",
            "kg", True, False, False, True, True, _source("§8.13.6, p. 78")),
    "T10": ("Classificazione (attribuzione di categoria extravergine o vergine)",
            "kg", True, False, False, True, True, _source("§8.13.8, p. 80")),
    "T11": ("Cambio categoria/origine/qualifica", "kg", True, False, False, True, True, _source("§8.13.8, p. 80")),
    "TL": ("Confezionamento ed etichettatura", "kg_l", True, True, False, False, True, _source("§8.13.9, p. 80; §8.17, p. 88")),
    "TL1": ("Confezionamento senza etichettatura", "kg_l", True, True, False, False, True, _source("§8.13.9, p. 80; §8.17, p. 88")),
    "TL2": ("Etichettatura", "l", False, True, False, False, True, _source("§8.13.9, p. 80")),
    "T6": ("Scarico per restituzione di olio sfuso", "kg", True, False, True, False, True, _source("§8.13.11, p. 81")),
    "T9": ("Restituzione a terzi di olio confezionato", "l", False, True, True, False, True, _source("§8.13.11, p. 81")),
    "TP1": ("Perdita di olio", "kg", True, False, False, False, True, _source("§8.13.11, p. 81")),
    # the mill's own oil (§8.11)
    "C4": ("Carico olio da molenda", "kg", True, False, False, False, False, _source("§8.11.1, p. 67; §8.13.13, p. 82")),
    "M1": ("Movimentazione interna di olio sfuso (senza cambio di origine nel recipiente di destinazione)",
           "kg", True, False, False, True, False, _source("§8.11.2, p. 68")),
    "M2": ("Miscelazione di oli extravergine e di vergine (cambio di origine olio)",
           "kg", True, False, False, True, False, _source("§8.11.2, p. 69")),
    "N": ("Cambio designazione origine nello stesso recipiente di stoccaggio",
          "kg", True, False, False, False, False, _source("§8.11.3, p. 69")),
    "O1": ("Cambio di categoria/qualifica", "kg", True, False, False, True, False, _source("§8.11.4, p. 70")),
    "L": ("Confezionamento ed etichettatura", "kg_l", True, True, False, False, False, _source("§8.11.6, p. 70; §8.17, p. 88")),
    "L1": ("Confezionamento senza etichettatura", "kg_l", True, True, False, False, False, _source("§8.11.6, p. 70; §8.17, p. 88")),
    "L2": ("Etichettatura", "l", False, True, False, False, False, _source("§8.11.6, p. 70")),
    "SP": ("Perdite o cali di olio (per esempio per rettifiche inventariali)",
           "kg", True, False, False, False, False, _source("§8.11.8, p. 73")),
    "SS": ("Superi di olio (ovvero rettifiche inventariali)", "kg", True, False, False, False, False, _source("§8.11.8, p. 73")),
    # the generic operation: only for what no code covers, with the notes; conto terzi with its flag
    "Z": ("Operazione generica (note obbligatorie con la descrizione dell'operazione)",
          "kg", False, False, False, False, False, _source("§8.16, p. 88")),
}


def seed_codes(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    for code, (description, unit, tank, lot, document, category_end, third_party, source) in CODES.items():
        SianOperationCode.objects.get_or_create(
            code=code,
            valid_from=VALID_FROM,
            defaults={
                "description": description,
                "unit": unit,
                "requires_tank": tank,
                "requires_lot": lot,
                "requires_document": document,
                "requires_category_end": category_end,
                "third_party": third_party,
                "verified": False,
                "source": source,
            },
        )


def unseed_codes(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    used = apps.get_model("oilmill", "SianOperation").objects.filter(code__isnull=False).values_list("code_id", flat=True)
    SianOperationCode.objects.filter(code__in=list(CODES), valid_from=VALID_FROM).exclude(pk__in=set(used)).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0081_adm4_sian_registry")]

    operations = [migrations.RunPython(seed_codes, unseed_codes)]
