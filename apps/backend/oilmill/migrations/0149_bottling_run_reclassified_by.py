"""The classification that took a lot out of "in attesa" (its reversal puts the lot back): nullable, reversible."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0148_einvoice_live_replacement'),
    ]

    operations = [
        migrations.AddField(
            model_name='bottlingrun',
            name='reclassified_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='reclassified_lots', to='oilmill.oilclassification'),
        ),
    ]
