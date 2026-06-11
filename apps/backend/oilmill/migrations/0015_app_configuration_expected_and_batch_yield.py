from decimal import Decimal
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0014_app_configuration_milling_capacity'),
    ]

    operations = [
        migrations.AddField(
            model_name='appconfiguration',
            name='expected_weighing_to_queue_minutes',
            field=models.DecimalField(decimal_places=1, default=Decimal('15.0'), max_digits=6),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='expected_queue_to_milling_minutes',
            field=models.DecimalField(decimal_places=1, default=Decimal('25.0'), max_digits=6),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='expected_milling_minutes',
            field=models.DecimalField(decimal_places=1, default=Decimal('50.0'), max_digits=6),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='expected_kg_per_hour',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=10),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='expected_kg_per_day',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=10),
        ),
        migrations.AddField(
            model_name='millingbatch',
            name='oil_yield_l_per_kg',
            field=models.DecimalField(blank=True, decimal_places=3, max_digits=6, null=True),
        ),
    ]
