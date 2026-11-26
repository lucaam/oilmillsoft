"""Wave G, WG-F fix round (data; domain review F-4, F-6): the VAT natures.

- F-4: N3.5 (non imponibili a seguito di dichiarazione d'intento, the sales to a habitual exporter)
  pays the stamp duty to the expert's knowledge: ``stamp_duty`` True on the row of 0101,
  ``verified`` still False, the note "da riscontrare" in its source;
- F-6: the versions from 1/1/2027 of the natures (the VAT consolidated text, D.Lgs. 10/2026),
  their descriptions, printed as ``RiferimentoNormativo`` of the summary, as the documentation of
  ``NaturaType`` in Schema_VFPR12_v1.2.4.xsd (fatturapa.gov.it, read on 26/11/2026), within the
  100 characters of the field. The rows of 0101 stay for the invoices dated until 31/12/2026
  (``tables.nature`` takes the latest ``valid_from`` not after the date). The stamp duty flags as
  in 0101 and F-4, ``verified`` False.

A row already present (same code and ``valid_from``) is left alone. Reverse: the 2027 rows are
deleted, N3.5 goes back to no stamp duty with the source of 0101.
"""

from datetime import date

from django.db import migrations

XSD_123 = "https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.4/Schema_VFPR12_v1.2.3.xsd"
XSD_124 = "https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/Schema_VFPR12_v1.2.4.xsd"
NATURES_FROM = date(2021, 1, 1)
TU_FROM = date(2027, 1, 1)
NOTE_0101 = f"{XSD_123} (NaturaType); stamp_duty da verificare (parere §3.3)"
NOTE_N35 = f"{XSD_123} (NaturaType); bollo dovuto secondo la revisione F-4: da riscontrare"
NOTE_2027 = f"{XSD_124} (NaturaType, letto il 26/11/2026); stamp_duty da verificare"

# code, description, stamp_duty
NATURES_2027 = (
    ("N1", "Escluse ex art. 29 D.Lgs. 10/2026", True),
    ("N2.1", "Non soggette: art. 2 c. 1, art. 15, artt. 17-20 e art. 22 D.Lgs. 10/2026", True),
    ("N2.2", "Non soggette, altri casi", True),
    ("N3.1", "Non imponibili: esportazioni", False),
    ("N3.2", "Non imponibili: cessioni intraunionali", False),
    ("N3.3", "Non imponibili: cessioni verso San Marino (art. 50 D.Lgs. 10/2026)", False),
    ("N3.4", "Non imponibili: operazioni assimilate alle esportazioni", False),
    ("N3.5", "Non imponibili: dichiarazioni d'intento (artt. 45 c. 1 lett. d), 46 e 47 D.Lgs. 10/2026)", True),
    ("N3.6", "Non imponibili: fuori plafond (artt. 48, 49, 50 e 52 D.Lgs. 10/2026)", False),
    ("N4", "Esenti", True),
    ("N5", "Regime del margine, IVA non esposta (artt. 143-148 D.Lgs. 10/2026)", False),
    ("N6.1", "Inversione contabile: rottami e materiali di recupero", False),
    ("N6.2", "Inversione contabile: oro, argento e oreficeria usata (artt. 64 c. 5 e 67 c. 7 D.Lgs. 10/2026)", False),
    ("N6.3", "Inversione contabile: subappalto nel settore edile", False),
    ("N6.4", "Inversione contabile: cessione di fabbricati", False),
    ("N6.5", "Inversione contabile: telefoni cellulari", False),
    ("N6.6", "Inversione contabile: prodotti elettronici", False),
    ("N6.7", "Inversione contabile: comparto edile e settori connessi", False),
    ("N6.8", "Inversione contabile: settore energetico", False),
    ("N6.9", "Inversione contabile: altri casi", False),
    ("N7", "IVA assolta in altro Stato UE, OSS/IOSS (art. 23 e artt. 149-151 D.Lgs. 10/2026)", False),
)


def seed(apps, schema_editor):
    VatNatureCode = apps.get_model("oilmill", "VatNatureCode")
    VatNatureCode.objects.filter(code="N3.5", valid_from=NATURES_FROM).update(stamp_duty=True, verified=False,
                                                                              source=NOTE_N35[:200])
    for code, description, stamp_duty in NATURES_2027:
        VatNatureCode.objects.get_or_create(code=code, valid_from=TU_FROM, defaults={
            "description": description, "stamp_duty": stamp_duty, "verified": False, "source": NOTE_2027[:200]})


def unseed(apps, schema_editor):
    VatNatureCode = apps.get_model("oilmill", "VatNatureCode")
    VatNatureCode.objects.filter(code__in=[row[0] for row in NATURES_2027], valid_from=TU_FROM).delete()
    VatNatureCode.objects.filter(code="N3.5", valid_from=NATURES_FROM).update(stamp_duty=False, source=NOTE_0101[:200])


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0108_wgf_fix_seed_deferred_series")]

    operations = [migrations.RunPython(seed, unseed)]
