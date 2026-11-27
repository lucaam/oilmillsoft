"""WH-C fix round (data; docs/specs/revisione-dominio-ondata-h.md, "Cooperativa (WH-C)", A-3 and B-2):

- the threshold ``COOP_RISTORNO_WITHHOLDING_PERCENT`` 12.50 ``PERCENT`` from 2021-01-01 to 2026-12-31: the
  optional withholding on the ristorni assigned to the capital of the members who are natural persons
  already exists before the TU imposte sui redditi (DL 63/2002 art. 6 c. 2, read by the domain review on
  27/11/2026: facultative, on the meeting's resolution, the entrepreneurs of art. 65 c. 1 TUIR excluded).
  0122 seeded the row from 2027 (art. 266 c. 2 D.Lgs. 117/2026), whose notes said the earlier rule was
  not read: they are brought up to date. A row already there (same key) is left alone;
- the member's own invoice linked to a settlement (``MemberSettlement.member_document``, the only link
  before 0123) is linked to every live payment of that settlement
  (``SupplierPaymentAllocation.member_document``), which is where it is checked now.

Reverse: the 2021 row is deleted and the notes of the 2027 row restored; the links to the payments are
cleared (the settlement keeps its own).
"""

from datetime import date
from decimal import Decimal

from django.db import migrations

CODE = "COOP_RISTORNO_WITHHOLDING_PERCENT"
DL_63 = "https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2002-04-15;63~art6"
ROW = {
    "value": Decimal("12.50"), "unit": "PERCENT", "period": "operation", "valid_to": date(2026, 12, 31),
    "source_title": "DL 63/2002 art. 6 c. 2 (verificato)", "source_url": DL_63,
    "notes": "Ritenuta facoltativa del 12,50 % a titolo d'imposta sui ristorni imputati ad aumento del capitale dei soci "
             "persone fisiche, su delibera assembleare; esclusi gli imprenditori dell'art. 65 c. 1 TUIR. L'olivicoltore con "
             "reddito agrario sembra incluso (da verificare con il commercialista). Letto il 27/11/2026 (revisione di "
             "dominio WH-C, A-3). Dal 1/1/2027 la regola è l'art. 266 c. 2 D.Lgs. 117/2026.",
}
OLD_2027_NOTES = (
    "Ritenuta facoltativa del 12,50 % a titolo d'imposta sui ristorni imputati a capitale dei soci persone fisiche, "
    "su delibera assembleare; esclusi gli imprenditori e i titolari di partecipazioni qualificate; versamento entro "
    "il 16 del mese successivo al trimestre della delibera. La regola fino al 31/12/2026 (art. 6 c. 2 DL 63/2002) non "
    "è stata riletta: nessun valore prima del 2027. Letto il 26/11/2026 (parere ondata H)."
)
NEW_2027_NOTES = (
    "Ritenuta facoltativa del 12,50 % a titolo d'imposta sui ristorni imputati a capitale dei soci persone fisiche, "
    "su delibera assembleare; esclusi gli imprenditori e i titolari di partecipazioni qualificate; versamento entro "
    "il 16 del mese successivo al trimestre della delibera. Fino al 31/12/2026 vale l'art. 6 c. 2 DL 63/2002 (riga "
    "dal 2021, migrazione 0124). Letto il 26/11/2026 (parere ondata H)."
)


def seed(apps, schema_editor):
    Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
    Threshold.objects.get_or_create(code=CODE, valid_from=date(2021, 1, 1), defaults=ROW)
    Threshold.objects.filter(code=CODE, valid_from=date(2027, 1, 1), notes=OLD_2027_NOTES).update(notes=NEW_2027_NOTES)
    Allocation = apps.get_model("oilmill", "SupplierPaymentAllocation")
    for settlement_id, document_id in (apps.get_model("oilmill", "MemberSettlement").objects
                                       .filter(member_document__isnull=False).values_list("id", "member_document_id")):
        Allocation.objects.filter(member_settlement_id=settlement_id, member_document__isnull=True,
                                  payment__voided_at__isnull=True).update(member_document_id=document_id)


def unseed(apps, schema_editor):
    Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
    Threshold.objects.filter(code=CODE, valid_from=date(2021, 1, 1), source_title=ROW["source_title"]).delete()
    Threshold.objects.filter(code=CODE, valid_from=date(2027, 1, 1), notes=NEW_2027_NOTES).update(notes=OLD_2027_NOTES)
    apps.get_model("oilmill", "SupplierPaymentAllocation").objects.filter(member_document__isnull=False).update(
        member_document=None)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0123_whc_fix_schema")]

    operations = [migrations.RunPython(seed, unseed)]
