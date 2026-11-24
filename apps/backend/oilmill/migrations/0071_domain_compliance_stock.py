"""Domain review of wave E (docs/specs/amministrazione-revisione-ondata-e.md), schema only:

- AdminPolicy: ``oil_edit_lock`` defaults to ``completion`` (A4) and ``molenda_tank_required`` to
  True (B1) for the rows created from now on (0073 moves the existing row when nobody chose them);
  ``self_use_previous_weighings_days`` (A9, 30) and ``sian_no_broadband`` (B3, False);
- CustomerCampaignProfile.fascicolo_status: the state ``to_reconfirm`` (A8);
- OilCorrection: ``baseline_kg``, ``cumulative_deviation_percent`` (A2, null for the older rows)
  and ``crosses_fascicolo_threshold`` (A3);
- TankMovement.qualification_after (B5); OilSettlement.late_reason (B4);
- PriceList: the molenda mode ``quintal`` and ``molenda_kg_per_quintal`` (B7).

Every new column is nullable or has a db_default; the reverse drops them and restores the old
defaults and choices.
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0070_portal_locked_preference'),
    ]

    operations = [
        migrations.AddField(
            model_name='adminpolicy',
            name='self_use_previous_weighings_days',
            field=models.PositiveSmallIntegerField(db_default=30, default=30),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='sian_no_broadband',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='oilcorrection',
            name='baseline_kg',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name='oilcorrection',
            name='crosses_fascicolo_threshold',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='oilcorrection',
            name='cumulative_deviation_percent',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=7, null=True),
        ),
        migrations.AddField(
            model_name='oilsettlement',
            name='late_reason',
            field=models.CharField(blank=True, db_default='', default='', max_length=200),
        ),
        migrations.AddField(
            model_name='pricelist',
            name='molenda_kg_per_quintal',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='tankmovement',
            name='qualification_after',
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name='adminpolicy',
            name='molenda_tank_required',
            field=models.BooleanField(db_default=True, default=True),
        ),
        migrations.AlterField(
            model_name='adminpolicy',
            name='oil_edit_lock',
            field=models.CharField(choices=[('delivery', 'At the delivery'), ('completion', 'At the completion')], db_default='completion', default='completion', max_length=10),
        ),
        migrations.AlterField(
            model_name='customercampaignprofile',
            name='fascicolo_status',
            field=models.CharField(choices=[('unknown', 'Unknown'), ('absent', 'Absent'), ('present', 'Present'), ('verified', 'Verified'), ('exempt_declared', 'Self-use declared'), ('to_reconfirm', 'To be confirmed again')], db_default='unknown', default='unknown', max_length=16),
        ),
        migrations.AlterField(
            model_name='oilsettlement',
            name='molenda_mode',
            field=models.CharField(blank=True, choices=[('percent', 'Percentage of the oil'), ('value', 'Value of the oil'), ('quintal', 'Kg of oil per quintal of olives')], db_default='', default='', max_length=8),
        ),
        migrations.AlterField(
            model_name='pricelist',
            name='molenda_mode',
            field=models.CharField(blank=True, choices=[('percent', 'Percentage of the oil'), ('value', 'Value of the oil'), ('quintal', 'Kg of oil per quintal of olives')], db_default='', default='', max_length=8),
        ),
    ]
