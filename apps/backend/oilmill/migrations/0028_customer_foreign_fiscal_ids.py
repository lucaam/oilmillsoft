from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0027_notifications_and_push"),
    ]

    operations = [
        migrations.AlterField(
            model_name="customer",
            name="tax_code",
            field=models.CharField(blank=True, max_length=20),
        ),
        migrations.AlterField(
            model_name="customer",
            name="vat_number",
            field=models.CharField(blank=True, max_length=20),
        ),
    ]
