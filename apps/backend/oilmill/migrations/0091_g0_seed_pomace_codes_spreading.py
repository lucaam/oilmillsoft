"""Wave G, G0 (data, written by G0; docs/specs/parere-ondata-g.md §0 G0-1, G0-5 and §2.1-§2.3):

- the SIAN pomace codes of the "Guida rapida al servizio" v6.0 of 02/11/2015 (S-AGE-ABAA-C3-11001),
  all in kg, ``requires_tank=False`` (whether the SIAN asks for a container of pomace is not
  verified, Q-ICQRF-9) and ``verified=False``, from 2014-01-01 like the codes of 0082: G1, G2, G3,
  G4, G5, G6, G7, G9 of the mill (§8.12, pp. 73-75; ``third_party=False``) and TG1-TG9 with the same
  meanings for the third parties' pomace (§8.13.12, pp. 81-82; ``third_party=True``). G8 and TG8,
  the production of crude pomace oil, belong to the pomace extraction plant, not to the mill: seeded
  out of force (``valid_to`` = ``valid_from``). The exits with a delivery note (G3, G4, G5 and their
  TG) need the document;
- the national spreading limits of L. 574/1996 as ``RegulatoryThreshold`` rows: the vegetation
  water at 50 m³/ha/year from a traditional plant and 80 from a continuous one (art. 2, unit
  ``M3_HA``), the notice 30 days before (art. 3) and the storage at most 30 days (art. 6);
- the ``SpreadingRuleSet`` rows: "Nazionale L. 574/1996" (``national``: water 50/80, mixed plant 50
  as the prudent rule, wet pomace not defined so its spreading is refused until a region defines
  it, any 365 days as the prudent reading of "nel periodo di un anno") and "Campania, guida
  tecnica 2006" (``campania``: 50/80/50, wet pomace 10 and 15, the year from 1 September). Both
  ``verified=False``: the regional norm in force and the prudent choices are questions for the
  environmental consultant (§2.7).

The law's entry into force (published in GU 265 of 12/11/1996) and the date of the Campania guide
are to be checked: they only date the versions. A row already present (same key) is left alone
(``seed`` is idempotent). Reverse: the seeded rows nobody uses are deleted (a code with a register
line, a rule set with a notice stay); versions added later stay.
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

CODES_FROM = date(2014, 1, 1)
GUIDE = "Guida rapida registro olio SIAN v6.0 del 02/11/2015"
TO_CHECK = "da riscontrare sulla specifica vigente"


def _source(where):
    return f"{GUIDE}, {where} ({TO_CHECK})"


# code: (description, requires_document, in force, section)
POMACE = {
    "1": ("Carico di sansa da ditta italiana", False, True, "§8.12.1, pp. 73-74"),
    "2": ("Carico di sansa da ditta estera", False, True, "§8.12.1, pp. 73-74"),
    "3": ("Scarico/vendita di sansa a ditta italiana", True, True, "§8.12.2, p. 74"),
    "4": ("Scarico/vendita di sansa a ditta estera", True, True, "§8.12.2, p. 74"),
    "5": ("Trasferimento di sansa verso altro stabilimento proprio", True, True, "§8.12.2, p. 74"),
    "6": ("Perdite o cali di sansa", False, True, "§8.12.3, p. 75"),
    "7": ("Superi di sansa", False, True, "§8.12.3, p. 75"),
    "8": ("Produzione di olio di sansa greggio", False, False, "§8.12.4, pp. 73-75"),
    "9": ("Scarico sansa non destinata alla produzione di olio", False, True, "§8.12.2, p. 74"),
}
THIRD_PARTY_SECTION = "§8.13.12, pp. 81-82"


def code_rows():
    """``{code: fields}`` of the G and TG codes."""
    rows = {}
    for suffix, (description, document, in_force, section) in POMACE.items():
        common = {"unit": "kg", "requires_tank": False, "requires_lot": False, "requires_document": document,
                  "requires_category_end": False, "verified": False, "valid_to": None if in_force else CODES_FROM}
        rows[f"G{suffix}"] = {**common, "description": description, "third_party": False, "source": _source(section)}
        rows[f"TG{suffix}"] = {**common, "description": f"{description} (per conto terzi)", "third_party": True,
                               "source": _source(THIRD_PARTY_SECTION)}
    return rows


L_574 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1996-11-11;574"
L_574_FROM = date(1996, 11, 27)
L_574_DATE = "Entrata in vigore da riscontrare (GU 265 del 12/11/1996)."
# code, value, unit, period, title, notes
THRESHOLDS = (
    ("SPREADING_AV_TRADITIONAL_M3_HA", "50", "M3_HA", "year", "L. 574/1996 art. 2",
     f"Acque di vegetazione da impianti a ciclo tradizionale: al massimo 50 m³ per ettaro nell'anno. {L_574_DATE}"),
    ("SPREADING_AV_CONTINUOUS_M3_HA", "80", "M3_HA", "year", "L. 574/1996 art. 2",
     f"Acque di vegetazione da impianti a ciclo continuo: al massimo 80 m³ per ettaro nell'anno. {L_574_DATE}"),
    ("SPREADING_NOTICE_LEAD_DAYS", "30", "DAYS", "operation", "L. 574/1996 art. 3",
     f"La comunicazione al sindaco precede lo spandimento di almeno 30 giorni. {L_574_DATE}"),
    ("AV_STORAGE_MAX_DAYS", "30", "DAYS", "operation", "L. 574/1996 art. 6",
     f"Le acque di vegetazione restano stoccate al massimo 30 giorni. {L_574_DATE}"),
)

CAMPANIA = "https://agricoltura.regione.campania.it/reflui_oleari/guida-tecnica.pdf"
RULE_SETS = (
    {
        "region": "national", "valid_from": L_574_FROM, "name": "Nazionale L. 574/1996",
        "av_traditional_m3_ha": Decimal("50.000"), "av_continuous_m3_ha": Decimal("80.000"),
        "av_mixed_m3_ha": Decimal("50.000"), "wet_pomace_traditional_m3_ha": None, "wet_pomace_continuous_m3_ha": None,
        "notice_lead_days": 30, "storage_max_days": 30, "year_mode": "rolling_365", "year_start_month": None,
        "year_start_day": None, "source_title": "L. 574/1996 artt. 2, 3, 5 e 6", "source_url": L_574, "verified": False,
        "notes": "Acque 50 e 80 m³/ha (art. 2). Impianto misto a 50 e anno su 365 giorni: scelte prudenti del parere, "
                 "non testo di legge. Sanse umide non definite: lo spandimento resta bloccato finché la regione non "
                 f"le definisce. {L_574_DATE}",
    },
    {
        "region": "campania", "valid_from": date(2006, 1, 1), "name": "Campania, guida tecnica 2006",
        "av_traditional_m3_ha": Decimal("50.000"), "av_continuous_m3_ha": Decimal("80.000"),
        "av_mixed_m3_ha": Decimal("50.000"), "wet_pomace_traditional_m3_ha": Decimal("10.000"),
        "wet_pomace_continuous_m3_ha": Decimal("15.000"), "notice_lead_days": 30, "storage_max_days": 30,
        "year_mode": "fixed", "year_start_month": 9, "year_start_day": 1,
        "source_title": "Regione Campania, guida tecnica sullo spandimento dei reflui oleari (2006), pp. 2-5",
        "source_url": CAMPANIA, "verified": False,
        "notes": "Anno dal 1/9 al 31/8. La norma regionale vigente va confermata dal consulente ambientale; la data "
                 "della guida è da riscontrare.",
    },
)


def seed(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    for code, fields in code_rows().items():
        SianOperationCode.objects.get_or_create(code=code, valid_from=CODES_FROM, defaults=fields)
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, value, unit, period, title, notes in THRESHOLDS:
        RegulatoryThreshold.objects.get_or_create(
            code=code, valid_from=L_574_FROM,
            defaults={"value": Decimal(value), "unit": unit, "period": period, "source_title": title, "source_url": L_574,
                      "notes": notes},
        )
    SpreadingRuleSet = apps.get_model("oilmill", "SpreadingRuleSet")
    for row in RULE_SETS:
        fields = dict(row)
        SpreadingRuleSet.objects.get_or_create(region=fields.pop("region"), valid_from=fields.pop("valid_from"), defaults=fields)


def unseed(apps, schema_editor):
    SianOperationCode = apps.get_model("oilmill", "SianOperationCode")
    used = set(apps.get_model("oilmill", "SianOperation").objects.filter(code__isnull=False).values_list("code_id", flat=True))
    SianOperationCode.objects.filter(code__in=list(code_rows()), valid_from=CODES_FROM).exclude(pk__in=used).delete()
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, *_rest in THRESHOLDS:
        RegulatoryThreshold.objects.filter(code=code, valid_from=L_574_FROM).delete()
    SpreadingRuleSet = apps.get_model("oilmill", "SpreadingRuleSet")
    noticed = set(apps.get_model("oilmill", "SpreadingNotice").objects.values_list("rule_set_id", flat=True))
    for row in RULE_SETS:
        SpreadingRuleSet.objects.filter(region=row["region"], valid_from=row["valid_from"]).exclude(pk__in=noticed).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0090_g0_pomace_spreading")]

    operations = [migrations.RunPython(seed, unseed)]
