"""Wave G, WG-F (data; docs/specs/parere-ondata-g.md §3.3, §3.5): the code tables of the FatturaPA and the
legal references printed in the documents.

- ``FiscalRegimeCode`` RF01, RF02, RF04-RF20 and RF21 (from the publication of the specifications
  1.10 on 20/11/2026, accepted only by the schema 1.2.4, used from 11/1/2027; RF20 from the schema
  1.2.3, usable from 1/4/2025): the RegimeFiscaleType of
  Schema_VFPR12_v1.2.3.xsd and v1.2.4.xsd (fatturapa.gov.it, "Formato FatturaPA", read on
  25/11/2026), short descriptions written here. ``valid_from`` dates the version of the table
  (the codes are older);
- ``VatNatureCode`` N1, N2.1, N2.2, N3.1-N3.6, N4, N5, N6.1-N6.9, N7 (the subcodes in force since
  1/1/2021; N2, N3, N6 are no longer accepted), ``stamp_duty`` for N1, N2.1, N2.2 and N4 (the
  opinion: "N1, N2.x o N4", the others to be verified): ``verified=False`` for that flag;
- ``TaxLegalReference`` of the opinion's table §3.5: the article until 31/12/2026 (DPR 633/72) and
  from 1/1/2027 (D.Lgs. 10/2026, the VAT consolidated text), ``verified`` only where the opinion
  says "verificato". The note of variation (art. 26) has no reference from 2027 (not identified):
  its row ends on 31/12/2026.

``AGRI_COMPENSATION_OLIVE_OIL`` is still not seeded: the opinion did not read table A part I (the
self-invoice refuses with ``compensation_rate_missing``).

A row already present (same key) is left alone. Reverse: the rows seeded here are deleted (the
versions added later stay).
"""

from datetime import date

from django.db import migrations

XSD_123 = "https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.4/Schema_VFPR12_v1.2.3.xsd"
XSD_124 = "https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/Schema_VFPR12_v1.2.4.xsd"
ART16 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art16"
ART34 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-25"
TU = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art34"
POS_RT = "https://www.agenziaentrate.gov.it/portale/collegamento-pos-rt"
BOLLO = "https://www.agenziaentrate.gov.it/portale/imposta-di-bollo-sulle-fatture-elettroniche"
SINCE_E_INVOICING = date(2019, 1, 1)
SCHEMA_123_FROM = date(2025, 4, 1)
# RF21: in the table from the publication of the specifications 1.10 (20/11/2026), accepted only by
# the schema 1.2.4, used from 11/1/2027 (``schema_from``)
SPEC_110_PUBLISHED = date(2026, 11, 20)
TU_FROM = date(2027, 1, 1)
DPR_UNTIL = date(2026, 12, 31)
DPR_FROM = date(1973, 1, 1)

REGIMES = (
    ("RF01", "Ordinario"),
    ("RF02", "Contribuenti minimi (art. 1, c. 96-117, L. 244/2007)"),
    ("RF04", "Agricoltura e attività connesse e pesca (artt. 34 e 34-bis DPR 633/72)"),
    ("RF05", "Vendita sali e tabacchi (art. 74, c. 1, DPR 633/72)"),
    ("RF06", "Commercio dei fiammiferi"),
    ("RF07", "Editoria"),
    ("RF08", "Gestione di servizi di telefonia pubblica"),
    ("RF09", "Rivendita di documenti di trasporto pubblico e di sosta"),
    ("RF10", "Intrattenimenti, giochi e altre attività (DPR 640/72)"),
    ("RF11", "Agenzie di viaggi e turismo (art. 74-ter DPR 633/72)"),
    ("RF12", "Agriturismo (art. 5, c. 2, L. 413/1991)"),
    ("RF13", "Vendite a domicilio"),
    ("RF14", "Rivendita di beni usati, oggetti d'arte, d'antiquariato o da collezione"),
    ("RF15", "Agenzie di vendite all'asta di oggetti d'arte, d'antiquariato o da collezione"),
    ("RF16", "IVA per cassa P.A."),
    ("RF17", "IVA per cassa (art. 32-bis DL 83/2012)"),
    ("RF18", "Altro"),
    ("RF19", "Regime forfettario"),
)
# code, description, valid_from, schema_from, source
REGIME_ROWS = (
    *((code, text, SINCE_E_INVOICING, "", f"{XSD_123} (RegimeFiscaleType)") for code, text in REGIMES),
    ("RF20", "Franchigia IVA transfrontaliera (Direttiva UE 2020/285)", SCHEMA_123_FROM, "1.2.3",
     f"{XSD_123} (RegimeFiscaleType)"),
    ("RF21", "Regime forfetario dell'art. 86 D.Lgs. 117/2017", SPEC_110_PUBLISHED, "1.2.4",
     f"{XSD_124} (RegimeFiscaleType)"),
)

# code, description, stamp_duty
NATURES = (
    ("N1", "Escluse (art. 15 DPR 633/72)", True),
    ("N2.1", "Non soggette (artt. 7-7-septies DPR 633/72)", True),
    ("N2.2", "Non soggette, altri casi", True),
    ("N3.1", "Non imponibili: esportazioni", False),
    ("N3.2", "Non imponibili: cessioni intracomunitarie", False),
    ("N3.3", "Non imponibili: cessioni verso San Marino", False),
    ("N3.4", "Non imponibili: operazioni assimilate alle esportazioni", False),
    ("N3.5", "Non imponibili: a seguito di dichiarazioni d'intento", False),
    ("N3.6", "Non imponibili: altre operazioni che non concorrono al plafond", False),
    ("N4", "Esenti", True),
    ("N5", "Regime del margine, IVA non esposta", False),
    ("N6.1", "Inversione contabile: rottami e materiali di recupero", False),
    ("N6.2", "Inversione contabile: oro e argento", False),
    ("N6.3", "Inversione contabile: subappalto nel settore edile", False),
    ("N6.4", "Inversione contabile: cessione di fabbricati", False),
    ("N6.5", "Inversione contabile: telefoni cellulari", False),
    ("N6.6", "Inversione contabile: prodotti elettronici", False),
    ("N6.7", "Inversione contabile: comparto edile e settori connessi", False),
    ("N6.8", "Inversione contabile: settore energetico", False),
    ("N6.9", "Inversione contabile: altri casi", False),
    ("N7", "IVA assolta in altro Stato UE", False),
)
NATURES_FROM = date(2021, 1, 1)
NATURE_NOTE = f"{XSD_123} (NaturaType); stamp_duty da verificare (parere §3.3)"

TO_CHECK = "Da riscontrare (parere ondata G §3.5)."
# concept, text, valid_from, valid_to, url, verified, notes
REFERENCES = (
    ("goods_production_rate", "art. 16, c. 3, DPR 633/72", DPR_FROM, DPR_UNTIL, ART16, True,
     "Aliquota delle prestazioni che producono beni: quella del bene prodotto."),
    ("goods_production_rate", "art. 34, c. 3, D.Lgs. 10/2026", TU_FROM, None, TU, True,
     "TU IVA: stessa regola dell'art. 16 c. 3."),
    ("agri_exemption", "art. 34, c. 6, DPR 633/72", DPR_FROM, DPR_UNTIL, ART34, True,
     "Produttori agricoli esonerati: autofattura del cessionario."),
    ("agri_exemption", "art. 133, c. 5, D.Lgs. 10/2026", TU_FROM, None, "", False,
     f"Dalla specifica dei pagamenti (R8). {TO_CHECK}"),
    ("invoice", "art. 21 DPR 633/72", DPR_FROM, DPR_UNTIL, "", False, TO_CHECK),
    ("invoice", "art. 72 D.Lgs. 10/2026", TU_FROM, None, XSD_124, False,
     f"Lo schema 1.2.4 (TD24) cita l'art. 72, c. 4. {TO_CHECK}"),
    ("deferred_invoice", "art. 21, c. 4, DPR 633/72", DPR_FROM, DPR_UNTIL, XSD_123, False,
     f"Lo schema 1.2.3 (TD24) cita l'art. 21, c. 4, lett. a). {TO_CHECK}"),
    ("deferred_invoice", "art. 72, c. 4, D.Lgs. 10/2026", TU_FROM, None, XSD_124, False,
     f"Lo schema 1.2.4 (TD24) cita l'art. 72, c. 4, lett. a). {TO_CHECK}"),
    ("exchange", "art. 11 DPR 633/72", DPR_FROM, DPR_UNTIL, "", False, f"Permuta (molenda). {TO_CHECK}"),
    ("exchange", "art. 30 D.Lgs. 10/2026", TU_FROM, None, "", False, f"Permuta (molenda). {TO_CHECK}"),
    ("credit_note", "art. 26 DPR 633/72", DPR_FROM, DPR_UNTIL, "", False,
     "Nota di variazione; il riferimento del TU dal 2027 non è individuato (parere §3.5)."),
    ("fees", "art. 2 D.Lgs. 127/2015", date(2015, 8, 22), DPR_UNTIL, POS_RT, True, "Corrispettivi telematici."),
    ("fees", "art. 82 D.Lgs. 10/2026", TU_FROM, None, POS_RT, True, "Corrispettivi telematici."),
    ("conservation", "art. 39 DPR 633/72", DPR_FROM, DPR_UNTIL, "", False, f"Conservazione. {TO_CHECK}"),
    ("conservation", "art. 95 D.Lgs. 10/2026", TU_FROM, None, "", False, f"Conservazione. {TO_CHECK}"),
    ("stamp_duty", "art. 13, tariffa all. A, parte I, DPR 642/1972", DPR_FROM, None, BOLLO, False,
     f"Il bollo resta fuori dal TU IVA. {TO_CHECK}"),
    ("stamp_duty_virtual", "art. 6 DM 17/06/2014", date(2014, 6, 27), None, BOLLO, False, TO_CHECK),
    ("stamp_duty_exclusion", "Escluse art. 15 DPR 633/72", DPR_FROM, DPR_UNTIL, XSD_123, False,
     f"Rimborso del bollo addebitato al cliente (N1). {TO_CHECK}"),
    ("stamp_duty_exclusion", "Escluse art. 29 D.Lgs. 10/2026", TU_FROM, None, XSD_124, False,
     f"Lo schema 1.2.4 (N1) cita l'art. 29. {TO_CHECK}"),
)


def seed(apps, schema_editor):
    FiscalRegimeCode = apps.get_model("oilmill", "FiscalRegimeCode")
    for code, description, valid_from, schema_from, source in REGIME_ROWS:
        FiscalRegimeCode.objects.get_or_create(code=code, valid_from=valid_from, defaults={
            "description": description, "schema_from": schema_from, "verified": True, "source": source[:200]})
    VatNatureCode = apps.get_model("oilmill", "VatNatureCode")
    for code, description, stamp_duty in NATURES:
        VatNatureCode.objects.get_or_create(code=code, valid_from=NATURES_FROM, defaults={
            "description": description, "stamp_duty": stamp_duty, "verified": False, "source": NATURE_NOTE[:200]})
    TaxLegalReference = apps.get_model("oilmill", "TaxLegalReference")
    for concept, text, valid_from, valid_to, url, verified, notes in REFERENCES:
        TaxLegalReference.objects.get_or_create(concept=concept, valid_from=valid_from, defaults={
            "text": text, "valid_to": valid_to, "source_url": url, "verified": verified, "notes": notes})


def unseed(apps, schema_editor):
    FiscalRegimeCode = apps.get_model("oilmill", "FiscalRegimeCode")
    for code, _description, valid_from, *_rest in REGIME_ROWS:
        FiscalRegimeCode.objects.filter(code=code, valid_from=valid_from).delete()
    apps.get_model("oilmill", "VatNatureCode").objects.filter(
        code__in=[row[0] for row in NATURES], valid_from=NATURES_FROM).delete()
    TaxLegalReference = apps.get_model("oilmill", "TaxLegalReference")
    for concept, _text, valid_from, *_rest in REFERENCES:
        TaxLegalReference.objects.filter(concept=concept, valid_from=valid_from).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0100_wgf_einvoicing_flow")]

    operations = [migrations.RunPython(seed, unseed)]
