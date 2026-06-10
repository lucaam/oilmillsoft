from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0002_weighing"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="vat_number",
            field=models.CharField(blank=True, max_length=32),
        ),
        migrations.AddField(
            model_name="queueticket",
            name="weighing",
            field=models.OneToOneField(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="queue_ticket",
                to="oilmill.weighing",
            ),
        ),
    ]
