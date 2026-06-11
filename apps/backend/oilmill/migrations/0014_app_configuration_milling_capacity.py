from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0013_app_configuration_milling_due_days"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="milling_capacity",
            field=models.PositiveSmallIntegerField(default=1),
        ),
    ]
