from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0030_appconfiguration_archived_view"),
    ]

    operations = [
        migrations.AlterField(
            model_name="customer",
            name="comune_code",
            field=models.CharField(blank=True, max_length=6),
        ),
    ]
