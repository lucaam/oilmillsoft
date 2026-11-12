"""F2, provenance (data): the initial list of cultivars (to be validated with the domain expert,
fase-2-funzioni-competitor.md D12). Existing names are left alone. Reverse: the seeded
cultivars no delivery uses are deleted (a used one is kept: Weighing.cultivar is PROTECT).
"""

from django.db import migrations

CULTIVARS = (
    "Coratina",
    "Ogliarola barese",
    "Cellina di Nardò",
    "Peranzana",
    "Leccino",
    "Frantoio",
    "Moraiolo",
    "Pendolino",
    "Carolea",
    "Ottobratica",
    "Nocellara del Belice",
    "Biancolilla",
    "Cerasuola",
    "Tonda Iblea",
    "Itrana",
    "Ravece",
    "Taggiasca",
    "Bosana",
    "Canino",
    "Casaliva",
    "Dritta",
    "Miscela / varie",
)


def seed_cultivars(apps, schema_editor):
    Cultivar = apps.get_model("oilmill", "Cultivar")
    for name in CULTIVARS:
        Cultivar.objects.get_or_create(name=name)


def remove_unused_cultivars(apps, schema_editor):
    Cultivar = apps.get_model("oilmill", "Cultivar")
    Cultivar.objects.filter(name__in=CULTIVARS, weighings__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0050_provenance")]

    operations = [migrations.RunPython(seed_cultivars, remove_unused_cultivars)]
