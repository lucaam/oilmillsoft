from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0011_app_configuration_sync"),
    ]

    operations = [
        migrations.AddField(
            model_name="queueticket",
            name="milling_due_date",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
