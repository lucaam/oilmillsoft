from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0029_customer_postal_code"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="archived_view_mode",
            field=models.CharField(choices=[("days", "Days"), ("count", "Count")], default="days", max_length=10),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="archived_view_limit",
            field=models.PositiveIntegerField(default=30),
        ),
    ]
