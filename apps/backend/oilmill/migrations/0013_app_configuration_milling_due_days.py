from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0012_queue_ticket_milling_due_date"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="milling_due_days",
            field=models.PositiveSmallIntegerField(default=4),
        ),
    ]
