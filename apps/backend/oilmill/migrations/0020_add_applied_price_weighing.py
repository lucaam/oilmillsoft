"""Add `applied_price_per_kg` to Weighing model.

This migration adds the DB column that matches the current model.
"""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0019_add_price_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="weighing",
            name="applied_price_per_kg",
            field=models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True),
        ),
    ]
