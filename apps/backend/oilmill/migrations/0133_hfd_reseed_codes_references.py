"""Domain fix of wave H, B-1 and B-2 (data; the esperto-frantoio's review of wave H, read on the "Guida
rapida al servizio" v6.0 of 02/11/2015, S-AGE-ABAA-C3-11001):

- B-1: the oil codes that move bulk oil in kg with its tank **or** packaged oil in litres with its lot
  (guida v6 p. 61: "il quantitativo (espresso in chilogrammi o litri a seconda se parliamo
  rispettivamente di olio sfuso oppure olio confezionato)", and §8.17 p. 88) take the unit ``kg_or_l``:
  S1-S5, S7, S8, S10 (§8.11.7 p. 72), C0-C3, C5 (§8.11.1 pp. 67-68). A sale of the mill's lot with a DDT
  (``mill_lot_ddt_spec``: S1/S2/S3 in litres with the lot) can be confirmed. C7 is "Reso di olio sfuso da
  clienti" (p. 68): bulk only, it stays in kg with the guide's description;
- B-2: the guide's descriptions of A16 "Cambio origine/qualifica olive" (§8.8 p. 65), F "Filtrazione"
  (§8.11.2 p. 69, with the category at the start and at the end), Q "Separazione morchie" (§8.11.8 p. 73),
  A10 (§8.9 p. 66) and of the codes above (pp. 67-68, 72); the reference ``agri_exemption`` from 1/1/2027,
  art. 133 c. 5 of the TU IVA (D.Lgs. 10/2026, read on Normattiva for the opinion of wave H), verified
  with its URL.

Every code stays ``verified=False`` (``code_unverified``). A code row a superuser marked ``verified`` is
left alone: it was checked on the specification in force. Reverse: the values of migration 0111 (and of
0101 for the reference) come back on the rows this migration changed.
"""

from datetime import date

from django.db import migrations

VALID_FROM = date(2014, 1, 1)
GUIDE = "Guida rapida registro olio SIAN v6.0 del 02/11/2015"
TO_CHECK = "da riscontrare sulla specifica vigente"
UNITS = "unità: p. 61 e §8.17 p. 88, kg con la botte o litri con il lotto"


def _source(where, *, units=False):
    return f"{GUIDE}, {where}{'; ' + UNITS if units else ''} ({TO_CHECK})"[:200]


# code: (description, unit, requires_category_end, source); the tank, lot and document flags do not change
# (the tank of the bulk form, the lot of the packaged form: services.sian.checks reads the unit)
CODES = {
    "S1": ("Vendita/cessione olio a ditta italiana", "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S2": ("Vendita/cessione olio a ditta comunitaria", "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S3": ("Vendita/cessione olio a ditta extracomunitaria", "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S4": ("Scarico di olio per trasferimento di prodotto verso altro stabilimento o deposito della stessa impresa",
           "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S5": ("Scarico di olio per trasferimento di prodotto verso stabilimento o deposito di terzi",
           "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S7": ("Scarico di olio destinato ad altri usi (non è un'uscita dallo stabilimento)",
           "kg_or_l", False, _source("§8.11.7, pp. 72-73", units=True)),
    "S8": ("Scarico olio per autoconsumo", "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "S10": ("Scarico di olio reso al fornitore", "kg_or_l", False, _source("§8.11.7, p. 72", units=True)),
    "C0": ("Acquisto/introduzione olio da ditta italiana", "kg_or_l", False, _source("§8.11.1, p. 67", units=True)),
    "C1": ("Acquisto/introduzione olio da ditta comunitaria", "kg_or_l", False, _source("§8.11.1, p. 67", units=True)),
    "C2": ("Acquisto/introduzione olio da ditta extracomunitaria", "kg_or_l", False, _source("§8.11.1, p. 67", units=True)),
    "C3": ("Carico di olio proveniente da lavorazione/deposito presso terzi", "kg_or_l", False,
           _source("§8.11.1, p. 67", units=True)),
    "C5": ("Carico di olio proveniente da altro stabilimento o deposito della stessa impresa", "kg_or_l", False,
           _source("§8.11.1, p. 67", units=True)),
    "C7": ("Reso di olio sfuso da clienti", "kg", False, _source("§8.11.1, p. 68")),
    "A16": ("Cambio origine/qualifica olive", "kg", False, _source("§8.8, p. 65")),
    "A10": ("Scarico/vendita olive a ditta estera", "kg", False, _source("§8.9, p. 66")),
    "F": ("Filtrazione (categoria all'inizio e alla fine dell'operazione)", "kg", True, _source("§8.11.2, p. 69")),
    "Q": ("Separazione morchie (scarico diretto dal recipiente di morchie e fondami)", "kg", False, _source("§8.11.8, p. 73")),
}
# the values of migration 0111 (the reverse)
PREVIOUS = {
    "S1": ("Vendita di olio sfuso a ditta italiana", "kg", False, "§8.11.7, p. 71"),
    "S2": ("Vendita di olio sfuso a ditta comunitaria", "kg", False, "§8.11.7, p. 71"),
    "S3": ("Vendita di olio sfuso a ditta extracomunitaria", "kg", False, "§8.11.7, p. 71"),
    "S4": ("Trasferimento di olio sfuso ad altro stabilimento della stessa impresa", "kg", False, "§8.11.7, p. 71"),
    "S5": ("Uscita di olio sfuso verso deposito di terzi", "kg", False, "§8.11.7, p. 71"),
    "S7": ("Olio sfuso destinato ad altri usi interni", "kg", False, "§8.11.7, p. 72"),
    "S8": ("Autoconsumo di olio sfuso", "kg", False, "§8.11.7, p. 72"),
    "S10": ("Reso di olio sfuso al fornitore", "kg", False, "§8.11.7, p. 72"),
    "C0": ("Carico di olio sfuso acquistato da ditta italiana", "kg", False, "§8.11.1, p. 67"),
    "C1": ("Carico di olio sfuso acquistato da ditta comunitaria", "kg", False, "§8.11.1, p. 67"),
    "C2": ("Carico di olio sfuso acquistato da ditta extracomunitaria", "kg", False, "§8.11.1, p. 67"),
    "C3": ("Carico di olio da lavorazione o deposito presso terzi", "kg", False, "§8.11.1, p. 67"),
    "C5": ("Carico di olio da altro stabilimento della stessa impresa", "kg", False, "§8.11.1, p. 68"),
    "C7": ("Carico di olio sfuso per reso", "kg", False, "§8.11.1, p. 68"),
    "A16": ("Operazione sulle olive del §8.8 della guida (descrizione da riscontrare)", "kg", False, "§8.8, p. 65"),
    "A10": ("Vendita o scarico di olive verso ditta comunitaria o extracomunitaria", "kg", False, "§8.9, p. 66"),
    "F": ("Operazione sull'olio sfuso con categoria finale (descrizione da riscontrare)", "kg", True, "p. 69"),
    "Q": ("Scarico di morchie", "kg", False, "§8.11.8, p. 73"),
}

TU_FROM = date(2027, 1, 1)
TU_133 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art133"
REFERENCE_NOTES = ("Produttori agricoli esonerati: autofattura del cessionario (TU IVA art. 133 c. 5, già art. 34 c. 6; "
                   "letto su Normattiva per il parere dell'ondata H, 26/11/2026).")
PREVIOUS_REFERENCE_NOTES = "Dalla specifica dei pagamenti (R8). Da riscontrare (parere ondata G §3.5)."


def _apply(apps, values, *, previous):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    for code, (description, unit, category_end, source) in values.items():
        SianOperationCode.objects.filter(code=code, valid_from=VALID_FROM, verified=False).update(
            description=description, unit=unit, requires_category_end=category_end,
            source=f"{GUIDE}, {source} ({TO_CHECK})"[:200] if previous else source,
        )


def reseed(apps, schema_editor):
    _apply(apps, CODES, previous=False)
    apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="agri_exemption", valid_from=TU_FROM).update(
        verified=True, source_url=TU_133, notes=REFERENCE_NOTES)


def unseed(apps, schema_editor):
    _apply(apps, PREVIOUS, previous=True)
    apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="agri_exemption", valid_from=TU_FROM).update(
        verified=False, source_url="", notes=PREVIOUS_REFERENCE_NOTES)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0132_hfd_bulk_sale_unclassified_block")]

    operations = [migrations.RunPython(reseed, unseed)]
