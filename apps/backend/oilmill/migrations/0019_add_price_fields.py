"""Add member and non-member price fields to AppConfiguration.

Renumbered migration to avoid conflict with existing migration files.
"""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0018_userprofile_notification_preferences"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="member_price_per_kg",
            field=models.DecimalField(default=0, max_digits=8, decimal_places=2),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="non_member_price_per_kg",
            field=models.DecimalField(default=0, max_digits=8, decimal_places=2),
        ),
    ]
