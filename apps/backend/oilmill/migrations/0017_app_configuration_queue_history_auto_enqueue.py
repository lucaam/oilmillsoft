from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0016_customer_name_address_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="audit_history_days",
            field=models.PositiveSmallIntegerField(default=30),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="auto_enqueue_validated_weighings",
            field=models.BooleanField(default=False),
        ),
    ]
