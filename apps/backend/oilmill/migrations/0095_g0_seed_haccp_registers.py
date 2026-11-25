"""Wave G, G0 (data, written by G0; docs/specs/parere-ondata-g.md §4.2-§4.3): the HACCP register
types of the opinion's table, in its order. The obligations (the self-control plan, the training,
the drinking water, the pest control, the non-conformities: Reg. CE 852/2004 art. 5 and annex II)
start active; the good practices (recall simulations, cleaning, temperatures, food contact
materials and suppliers, calibration) start inactive, for the mill's plan to switch on. No
frequency (``expected_frequency_days`` null: no "register without entries" warning) until the plan
gives one. All ``verified=False``: the opinion could not re-read the regulations (§4.1), the
registers and frequencies are questions for the HACCP consultant or the ASL (§4.3).

A type already present (same code) is left alone (``seed`` is idempotent). Reverse: the seeded
types without entries or documents are deleted.
"""

from django.db import migrations

# code, name, obligation, minimum data, legal reference, active
REGISTERS = (
    ("self_control_plan", "Piano di autocontrollo e revisioni", "obligation", "Versione, data, responsabile, file.",
     "Reg. CE 852/2004 art. 5", True),
    ("training", "Formazione del personale", "obligation",
     "Persona, corso, data, ore, scadenza, attestato (dato personale: solo amministratori).",
     "Reg. CE 852/2004 all. II cap. XII; forma e durata regionali da verificare", True),
    ("drinking_water", "Acqua: potabilità (pozzo o acquedotto)", "obligation", "Data del prelievo, laboratorio, esito, file.",
     "Reg. CE 852/2004 all. II cap. VII; frequenza dal piano", True),
    ("pest_control", "Lotta agli infestanti", "obligation", "Contratto, mappa delle postazioni, controlli, interventi.",
     "Reg. CE 852/2004 all. II cap. IX par. 4; registro e frequenza dal piano", True),
    ("non_conformity", "Non conformità e azioni correttive", "obligation",
     "Apertura, descrizione, botti, lotti o partite coinvolti, azione immediata, causa, azione correttiva, chiusura, "
     "verifica.", "Principi HACCP (Reg. CE 852/2004 art. 5)", True),
    ("recall_simulation", "Ritiro e richiamo (simulazioni)", "good_practice",
     "Lotto, quantità, destinatari (dai DDT), esito.", "Reg. CE 178/2002 art. 19: procedura obbligatoria, simulazione "
     "di buona prassi", False),
    ("cleaning", "Pulizia e sanificazione", "good_practice", "Data, area o attrezzatura, prodotto, operatore, esito.",
     "Buona prassi o piano di autocontrollo", False),
    ("temperature", "Temperature: pasta in gramola, sala di stoccaggio", "good_practice",
     "Gramola: le letture della molitura; sala: letture con soglie configurabili, senza valori di legge.",
     "Buona prassi; per la gramola anche prova del «a freddo» (Reg. UE 2022/2105 art. 5 par. 2)", False),
    ("moca_suppliers", "MOCA e fornitori", "good_practice", "Fornitore, materiale, dichiarazione, scadenza.",
     "Reg. CE 1935/2004 e 2023/2006: le dichiarazioni sono obbligo del fornitore", False),
    ("calibration", "Taratura degli strumenti (termometri, sonde)", "good_practice", "Strumento, data, certificato, scadenza.",
     "Buona prassi; la bilancia ha la propria verificazione (DM 93/2017)", False),
)


def seed(apps, schema_editor):
    HaccpRegisterType = apps.get_model("oilmill", "HaccpRegisterType")
    for position, (code, name, obligation, minimum_data, reference, active) in enumerate(REGISTERS):
        HaccpRegisterType.objects.get_or_create(
            code=code,
            defaults={"name": name, "obligation": obligation, "minimum_data": minimum_data, "legal_reference": reference,
                      "verified": False, "is_active": active, "position": position},
        )


def unseed(apps, schema_editor):
    HaccpRegisterType = apps.get_model("oilmill", "HaccpRegisterType")
    used = set(apps.get_model("oilmill", "HaccpEntry").objects.values_list("register_type_id", flat=True))
    used |= set(apps.get_model("oilmill", "ComplianceDocument").objects.filter(register_type__isnull=False).values_list(
        "register_type_id", flat=True))
    HaccpRegisterType.objects.filter(code__in=[row[0] for row in REGISTERS]).exclude(pk__in=used).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0094_g0_haccp")]

    operations = [migrations.RunPython(seed, unseed)]
