"""The analysis a draft of a milling's oil rests its category on: nullable, reversible."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0154_bottling_run_reclassified_by_data'),
    ]

    operations = [
        migrations.AddField(
            model_name='sianoperation',
            name='category_analysis',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='oilmill.oilanalysis'),
        ),
    ]
