from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0028_customer_foreign_fiscal_ids"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="postal_code",
            field=models.CharField(blank=True, max_length=10),
        ),
    ]
