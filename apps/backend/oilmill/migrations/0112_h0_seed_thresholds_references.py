"""Wave H, H0-6 and H0-13 (data; docs/specs/parere-ondata-h.md §0, §1.1, §2.3, §4.1), seeded like the
wave G seeds (0093, 0101), with their sources as the opinion read them on 26/11/2026:

- ``RegulatoryThreshold`` (H0-6):
  - ``OLIVE_TRADER_DELIVERY_HOURS`` 6 ``HOURS`` from 2025-07-01: DM MASAF 18/9/2024 art. 1 c. 2 (the
    deliveries of an olive trader to the mill within six hours from the growers' delivery to the
    trader, the time rounded up to the hour) and art. 3 (applied from 1/7/2025). It binds the
    trader, not the mill: for the mill a warning (§1.2 point 4);
  - ``AGRI_PAYMENT_DAYS_PERISHABLE`` 30 and ``AGRI_PAYMENT_DAYS_NON_PERISHABLE`` 60 ``DAYS`` from
    2023-08-11, the date of the version read (D.Lgs. 198/2021 art. 4 c. 1);
  - ``AGRI_LATE_PAYMENT_EXTRA_POINTS`` 4 ``PERCENT`` (art. 4 c. 2: the interest increased by 4 points);
  - ``AGRI_CONTRACT_MIN_MONTHS`` 12 ``MONTHS`` from 2024-07-14 (art. 3 c. 4);
  - ``LABEL_ORIGIN_MIN_X_HEIGHT_MM`` 1.20 ``MM`` from 2016-07-23 (L. 9/2013 art. 1 c. 2);
  - ``AGRI_COMPENSATION_OLIVES`` is named in services.thresholds and **not** seeded, as
    ``AGRI_COMPENSATION_OLIVE_OIL`` of WG-F: the MEF decree of the compensation rates was not read
    (409 ``compensation_rate_missing`` until the commercialista gives it);
- ``TaxLegalReference`` (H0-13, §2.3): ``agri_special_regime``, ``coop_as_producer``,
  ``coop_transfer_effectuation``, ``coop_invoice_on_behalf``, ``self_invoice_registration``,
  ``retail_invoice_on_request``, ``coop_ristorni_deduction``: the article until 31/12/2026 and from
  1/1/2027 (the VAT consolidated text D.Lgs. 10/2026; the income tax consolidated text D.Lgs.
  117/2026 for the ristorni), ``verified`` where the opinion says "verificato"; art. 81 of the TU IVA
  (the invoice on request at the counter) comes from the mapping of wave E, not read again.

A row already present (same key) is left alone (``seed`` is idempotent). Reverse: the rows seeded
here are deleted (versions added later stay).
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

DM_TRADERS = "https://saappianmonitorprod001.blob.core.windows.net/documentiprod/Decreti/5748.pdf"
DLGS_198_ART3 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2021-11-08;198~art3"
DLGS_198_ART4 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2021-11-08;198~art4"
L9_ART1 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art1"
ART34 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-26"
ART22 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art22!vig=2026-11-26"
TU_133 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10:1~art133"
DPR_601_ART12 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1973-09-29;601~art12!vig=2026-11-26"
TUIR_117 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-06-19;117"

READ = "Letto il 26/11/2026 (parere ondata H)."
# code, value, unit, valid_from, title, url, notes
THRESHOLDS = (
    ("OLIVE_TRADER_DELIVERY_HOURS", "6", "HOURS", date(2025, 7, 1),
     "DM MASAF 18/9/2024 art. 1 c. 2 e art. 3 (GU n. 226 del 26/9/2024)", DM_TRADERS,
     "Consegna delle olive del commerciante al frantoio entro 6 ore dalla consegna degli olivicoltori al commerciante; "
     "orario nelle note arrotondato all'ora successiva, con più acquisizioni conta la prima (allegato 1). Obbligo del "
     f"commerciante: per il frantoio solo un avviso. Copia consultata: stampa da gazzettaufficiale.it del 27/9/2024. {READ}"),
    ("AGRI_PAYMENT_DAYS_PERISHABLE", "30", "DAYS", date(2023, 8, 11), "D.Lgs. 198/2021 art. 4 c. 1", DLGS_198_ART4,
     "Pagamento dei prodotti agricoli deperibili entro 30 giorni dalla consegna o dalla data in cui è stabilito l'importo, "
     f"la più tarda. Decorrenza: la data della versione letta. {READ}"),
    ("AGRI_PAYMENT_DAYS_NON_PERISHABLE", "60", "DAYS", date(2023, 8, 11), "D.Lgs. 198/2021 art. 4 c. 1", DLGS_198_ART4,
     "Pagamento dei prodotti agricoli non deperibili entro 60 giorni dalla consegna o dalla data in cui è stabilito "
     f"l'importo, la più tarda. Decorrenza: la data della versione letta. {READ}"),
    ("AGRI_LATE_PAYMENT_EXTRA_POINTS", "4", "PERCENT", date(2023, 8, 11), "D.Lgs. 198/2021 art. 4 c. 2", DLGS_198_ART4,
     f"Interessi di mora automatici maggiorati di 4 punti percentuali. {READ}"),
    ("AGRI_CONTRACT_MIN_MONTHS", "12", "MONTHS", date(2024, 7, 14), "D.Lgs. 198/2021 art. 3 c. 4", DLGS_198_ART3,
     "Durata minima del contratto di cessione: 12 mesi, salvo deroga motivata; altrimenti si considera comunque di "
     f"dodici mesi (un avviso, mai un blocco). {READ}"),
    ("LABEL_ORIGIN_MIN_X_HEIGHT_MM", "1.20", "MM", date(2016, 7, 23), "L. 9/2013 art. 1 c. 2", L9_ART1,
     "Origine in etichetta con caratteri la cui parte mediana è pari o superiore a 1,2 mm, con contrasto significativo; "
     f"in alternativa caratteri uguali alla denominazione di vendita (c. 3). {READ}"),
)

TU_FROM = date(2027, 1, 1)
DPR_UNTIL = date(2026, 12, 31)
DPR_633_FROM = date(1973, 1, 1)
DPR_601_FROM = date(1974, 1, 1)
VERIFIED = "Verificato nel parere dell'ondata H (26/11/2026)."
# concept, text, valid_from, valid_to, url, verified, notes
REFERENCES = (
    ("agri_special_regime", "art. 34, c. 1, DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART34, True,
     f"Regime speciale dei produttori agricoli: aliquote pari alle percentuali di compensazione. {VERIFIED}"),
    ("agri_special_regime", "art. 133, c. 1, D.Lgs. 10/2026", TU_FROM, None, TU_133, True,
     f"TU IVA: regime speciale per i produttori agricoli. {VERIFIED}"),
    ("coop_as_producer", "art. 34, c. 2, lett. c), DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART34, True,
     f"Le cooperative che cedono beni prodotti prevalentemente dai soci sono produttori agricoli. {VERIFIED}"),
    ("coop_as_producer", "art. 133, c. 2, lett. c), D.Lgs. 10/2026", TU_FROM, None, TU_133, True, VERIFIED),
    ("coop_transfer_effectuation", "art. 34, c. 7, DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART34, True,
     f"I passaggi dei soci alla cooperativa si considerano effettuati al versamento del prezzo. {VERIFIED}"),
    ("coop_transfer_effectuation", "art. 133, c. 6, D.Lgs. 10/2026", TU_FROM, None, TU_133, True, VERIFIED),
    ("coop_invoice_on_behalf", "art. 34, c. 7, DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART34, True,
     f"La fattura può essere emessa dalla cooperativa per conto del socio conferente, con copia al socio. {VERIFIED}"),
    ("coop_invoice_on_behalf", "art. 133, c. 6, D.Lgs. 10/2026", TU_FROM, None, TU_133, True, VERIFIED),
    ("self_invoice_registration", "art. 25 DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART34, True,
     f"Registrazione separata dell'autofattura del cessionario (dal testo dell'art. 34, c. 6). {VERIFIED}"),
    ("self_invoice_registration", "art. 88 D.Lgs. 10/2026", TU_FROM, None, TU_133, True,
     f"Dal testo dell'art. 133, c. 5, del TU IVA. {VERIFIED}"),
    ("retail_invoice_on_request", "art. 22 DPR 633/72", DPR_633_FROM, DPR_UNTIL, ART22, True,
     "Commercio al minuto: la fattura è obbligatoria solo se il cliente la chiede non oltre il momento di "
     f"effettuazione dell'operazione. {VERIFIED}"),
    ("retail_invoice_on_request", "art. 81 D.Lgs. 10/2026", TU_FROM, None, "", False,
     "Dalla mappatura dell'ondata E: articolo del TU IVA da riscontrare."),
    ("coop_ristorni_deduction", "art. 12 DPR 601/1973", DPR_601_FROM, DPR_UNTIL, DPR_601_ART12, True,
     "Deducibilità delle somme ripartite tra i soci come ristorni; abrogato dal D.Lgs. 117/2026 dal 1/1/2027. "
     f"{VERIFIED}"),
    ("coop_ristorni_deduction", "art. 266 D.Lgs. 117/2026", TU_FROM, None, TUIR_117, True,
     f"TU imposte sui redditi, \"Somme attribuite ai soci\": la data di efficacia del TU va riscontrata. {VERIFIED}"),
)


def seed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, value, unit, valid_from, title, url, notes in THRESHOLDS:
        RegulatoryThreshold.objects.get_or_create(
            code=code, valid_from=valid_from,
            defaults={"value": Decimal(value), "unit": unit, "period": "operation", "source_title": title,
                      "source_url": url, "notes": notes},
        )
    TaxLegalReference = apps.get_model("oilmill", "TaxLegalReference")
    for concept, text, valid_from, valid_to, url, verified, notes in REFERENCES:
        TaxLegalReference.objects.get_or_create(concept=concept, valid_from=valid_from, defaults={
            "text": text, "valid_to": valid_to, "source_url": url, "verified": verified, "notes": notes})


def unseed(apps, schema_editor):
    RegulatoryThreshold = apps.get_model("oilmill", "RegulatoryThreshold")
    for code, _value, _unit, valid_from, *_rest in THRESHOLDS:
        RegulatoryThreshold.objects.filter(code=code, valid_from=valid_from).delete()
    TaxLegalReference = apps.get_model("oilmill", "TaxLegalReference")
    for concept, _text, valid_from, *_rest in REFERENCES:
        TaxLegalReference.objects.filter(concept=concept, valid_from=valid_from).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0111_h0_seed_own_account_codes")]

    operations = [migrations.RunPython(seed, unseed)]
