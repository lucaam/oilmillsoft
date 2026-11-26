"""Wave H, H0-5 (data; docs/specs/parere-ondata-h.md §0 H0-5, §1.1): the operation codes of the SIAN oil
register for the mill's own olives and oil (conto proprio), from the "Guida rapida al servizio" v6.0
of 02/11/2015 (S-AGE-ABAA-C3-11001), with the same shape as migration 0082: ``verified=False`` until
checked on the specification in force (check ``code_unverified``), ``valid_from`` 2014-01-01 (the
start of the telematic register, DM 23/12/2013), ``third_party`` false, the guide's section and page
as the source. 0082 had seeded only L, L1, L2, C4, M1, M2, N, O1, SP, SS and Z of the own account
(and 0085 O0).

- olives, in kg, no tank: AP, A1, A2, A3, A7, A8 (§8.6.1 pp. 62-63); B0 (§8.6.2 p. 63); A9-A12 (§8.9
  p. 66); A13-A15 (§8.10 p. 67); A16 (§8.8 p. 65). B1, B2 and B3 produce oil (B3 with its olives):
  unlike the opinion's grouping they need the tank (``requires_tank``), as T0B and T4 in 0082, because
  the oil of an own milling is always in a tank of the mill (H0-4, ``milling_batch_own_tank``; P-03
  "botte P1") and the check ``tank_code`` must ask for the tank's SIAN code;
- oil loads: C0, C1, C2, C3, C5, C7, C10 (kg, tank) and C8 (litres, lot: the packaged oil given back)
  (§8.11.1 pp. 67-68); C9 (§8.11.5 p. 70); X (kg and litres, the category at the end, §8.11.6 p. 71);
  F (kg, the category at the end, p. 69); Q (kg, p. 73);
- oil exits: S1-S5, S7, S8, S10 (kg, tank); S0, S6, S9 (litres, lot) (§8.11.7 pp. 71-72);
- out of force (``valid_to`` equal to ``valid_from``): M3 and M4, which are no operations of a mill
  (the refineries' blends, guida v6 p. 69; oilmill.oil_categories).

The descriptions are short texts written here from the opinion's reading of the guide; A16, F and Q
have only the section the opinion cites, their text is to be checked on the guide. A code already
present with the same ``valid_from`` is left alone (``seed_codes`` is idempotent: the tests call it
again after a transactional test). Reverse: the codes seeded here that no register line uses are
deleted.
"""

from datetime import date

from django.db import migrations

VALID_FROM = date(2014, 1, 1)
GUIDE = "Guida rapida registro olio SIAN v6.0 del 02/11/2015"
TO_CHECK = "da riscontrare sulla specifica vigente"


def _source(where):
    return f"{GUIDE}, {where} ({TO_CHECK})"


# code: (description, unit, requires_tank, requires_lot, requires_document, requires_category_end, source)
OLIVES = {
    "AP": ("Carico di olive proprie (da oliveti condotti dalla ditta titolare del frantoio)",
           "kg", False, False, False, False, _source("§8.6.1, p. 62")),
    "A1": ("Carico di olive acquistate, cedute o conferite da ditta italiana",
           "kg", False, False, True, False, _source("§8.6.1, pp. 62-63")),
    "A2": ("Carico di olive acquistate, cedute o conferite da ditta comunitaria",
           "kg", False, False, True, False, _source("§8.6.1, p. 62")),
    "A3": ("Carico di olive acquistate, cedute o conferite da ditta extracomunitaria",
           "kg", False, False, True, False, _source("§8.6.1, p. 62")),
    "A7": ("Carico di olive da altro stabilimento della stessa impresa o di terzi",
           "kg", False, False, True, False, _source("§8.6.1, p. 62")),
    "A8": ("Carico di olive per reso da clienti", "kg", False, False, True, False, _source("§8.6.1, p. 62")),
    "B0": ("Scarico giornaliero di olive avviate alla molitura", "kg", False, False, False, False, _source("§8.6.2, p. 63")),
    "B1": ("Produzione di olio vergine classificato", "kg", True, False, False, False, _source("§8.6.3, pp. 63-64")),
    "B2": ("Produzione di olio in attesa di classificazione", "kg", True, False, False, False, _source("§8.6.3, pp. 63-64")),
    "B3": ("Scarico di olive e produzione di olio (presuppone un carico di olive A1, A2, A3 o AP)",
           "kg", True, False, False, False, _source("§8.6.4, p. 64")),
    "A16": ("Operazione sulle olive del §8.8 della guida (descrizione da riscontrare)",
            "kg", False, False, False, False, _source("§8.8, p. 65")),
    "A9": ("Vendita o scarico di olive verso ditta italiana (anche verso il frantoio di terzi)",
           "kg", False, False, True, False, _source("§8.9, p. 66")),
    "A10": ("Vendita o scarico di olive verso ditta comunitaria o extracomunitaria",
            "kg", False, False, True, False, _source("§8.9, p. 66")),
    "A11": ("Trasferimento di olive verso un deposito proprio", "kg", False, False, True, False, _source("§8.9, p. 66")),
    "A12": ("Scarico di olive per autoconsumo o non destinate alla produzione di olio",
            "kg", False, False, False, False, _source("§8.9, p. 66")),
    "A13": ("Perdite o cali di olive", "kg", False, False, False, False, _source("§8.10, p. 67")),
    "A14": ("Superi di olive", "kg", False, False, False, False, _source("§8.10, p. 67")),
    "A15": ("Reso di olive al fornitore", "kg", False, False, True, False, _source("§8.10, p. 67")),
}
OIL_LOADS = {
    "C0": ("Carico di olio sfuso acquistato da ditta italiana", "kg", True, False, True, False, _source("§8.11.1, p. 67")),
    "C1": ("Carico di olio sfuso acquistato da ditta comunitaria", "kg", True, False, True, False, _source("§8.11.1, p. 67")),
    "C2": ("Carico di olio sfuso acquistato da ditta extracomunitaria",
           "kg", True, False, True, False, _source("§8.11.1, p. 67")),
    "C3": ("Carico di olio da lavorazione o deposito presso terzi", "kg", True, False, True, False, _source("§8.11.1, p. 67")),
    "C5": ("Carico di olio da altro stabilimento della stessa impresa",
           "kg", True, False, True, False, _source("§8.11.1, p. 68")),
    "C7": ("Carico di olio sfuso per reso", "kg", True, False, True, False, _source("§8.11.1, p. 68")),
    "C8": ("Carico di olio confezionato per reso (\"vedi note\" senza documento commerciale)",
           "l", False, True, True, False, _source("§8.11.1, p. 68")),
    "C10": ("Carico di olio lampante da recupero", "kg", True, False, False, False, _source("§8.11.1, p. 68")),
    "C9": ("Certificazione dell'olio DOP/IGP", "kg", True, False, True, False, _source("§8.11.5, p. 70")),
    "X": ("Svuotamento di olio confezionato in olio sfuso", "kg_l", True, True, False, True, _source("§8.11.6, p. 71")),
    "F": ("Operazione sull'olio sfuso con categoria finale (descrizione da riscontrare)",
          "kg", True, False, False, True, _source("p. 69")),
    "Q": ("Scarico di morchie", "kg", True, False, False, False, _source("§8.11.8, p. 73")),
}
OIL_EXITS = {
    "S0": ("Vendita di olio confezionato al consumatore finale", "l", False, True, False, False, _source("§8.11.7, p. 71")),
    "S1": ("Vendita di olio sfuso a ditta italiana", "kg", True, False, True, False, _source("§8.11.7, p. 71")),
    "S2": ("Vendita di olio sfuso a ditta comunitaria", "kg", True, False, True, False, _source("§8.11.7, p. 71")),
    "S3": ("Vendita di olio sfuso a ditta extracomunitaria", "kg", True, False, True, False, _source("§8.11.7, p. 71")),
    "S4": ("Trasferimento di olio sfuso ad altro stabilimento della stessa impresa",
           "kg", True, False, True, False, _source("§8.11.7, p. 71")),
    "S5": ("Uscita di olio sfuso verso deposito di terzi", "kg", True, False, True, False, _source("§8.11.7, p. 71")),
    "S6": ("Omaggio di olio confezionato", "l", False, True, False, False, _source("§8.11.7, p. 72")),
    "S7": ("Olio sfuso destinato ad altri usi interni", "kg", True, False, False, False, _source("§8.11.7, p. 72")),
    "S8": ("Autoconsumo di olio sfuso", "kg", True, False, False, False, _source("§8.11.7, p. 72")),
    "S9": ("Uscita di olio confezionato verso punti vendita aziendali", "l", False, True, True, False, _source("§8.11.7, p. 72")),
    "S10": ("Reso di olio sfuso al fornitore", "kg", True, False, True, False, _source("§8.11.7, p. 72")),
}
# out of force since their validity starts: the refineries' blends, never an operation of a mill
OUT_OF_FORCE = {
    "M3": ("Produzione di olio di oliva (miscela di oli raffinati e vergini): non è un'operazione del frantoio",
           "kg", True, False, False, True, _source("§8.11.2, p. 69")),
    "M4": ("Produzione di olio di sansa di oliva: non è un'operazione del frantoio",
           "kg", True, False, False, True, _source("§8.11.2, p. 69")),
}
CODES = {**OLIVES, **OIL_LOADS, **OIL_EXITS, **OUT_OF_FORCE}


def seed_codes(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    for code, (description, unit, tank, lot, document, category_end, source) in CODES.items():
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
                "third_party": False,
                "verified": False,
                "source": source,
                "valid_to": VALID_FROM if code in OUT_OF_FORCE else None,
            },
        )


def unseed_codes(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    used = apps.get_model("oilmill", "SianOperation").objects.filter(code__isnull=False).values_list("code_id", flat=True)
    SianOperationCode.objects.filter(code__in=list(CODES), valid_from=VALID_FROM).exclude(pk__in=set(used)).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0110_h0_schema")]

    operations = [migrations.RunPython(seed_codes, unseed_codes)]
