"""Fix round of wave G, quality and HACCP (schema; the data is 0105):

- AdminPolicy, section ``quality``: ``analysis_parameters_required`` (Q-2, a chemical parameter not
  given: ``confirm`` with a reason by default, or ``block``), ``analysis_representativeness`` (Q-3,
  a sample of a partita for a tank holding other loads: ``confirm`` by default, or ``block``),
  ``cold_temperature_points`` (Q-7, the points whose readings count for the "a freddo"; ``[]``:
  every reading, the behaviour before);
- ``ProcessingLine.plant_changed_at`` (Q-8: only a change of the extraction system or of the
  capacity outdates the cold declaration; null for the lines already there);
- ``TankMovement.opening_category`` (Q-4: the registered category of an opening balance; "" for
  every movement already there, i.e. "in attesa" as before);
- ``OilAnalysis.waxes_c40_c46`` and the parameter ``waxes_c40_c46`` of ``OilQualityLimit`` (Q-6:
  the lampante's waxes are C40+C42+C44+C46, the others' C42+C44+C46);
- ``ComplianceDocument.superseded_at``/``superseded_by`` (H-1: a document replaced is superseded,
  not voided);
- ``NonConformityVersion`` (H-2: the versions of the texts of a non-conformity).

New columns nullable or with a ``db_default``; reversible (the columns and the table dropped).
"""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0103_wgh_haccp_document_preferences'),
    ]

    operations = [
        migrations.CreateModel(
            name='NonConformityVersion',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('version', models.PositiveSmallIntegerField()),
                ('event', models.CharField(choices=[('baseline', 'Baseline'), ('opened', 'Opened'), ('updated', 'Updated'), ('closed', 'Closed')], max_length=8)),
                ('recorded_at', models.DateTimeField()),
                ('changed_fields', models.JSONField(blank=True, db_default=[], default=list)),
                ('description', models.TextField()),
                ('immediate_action', models.TextField(blank=True, db_default='', default='')),
                ('cause', models.TextField(blank=True, db_default='', default='')),
                ('corrective_action', models.TextField(blank=True, db_default='', default='')),
            ],
            options={
                'ordering': ['non_conformity', 'version'],
            },
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='analysis_parameters_required',
            field=models.CharField(choices=[('block', 'Block'), ('confirm', 'Confirm with a reason')], db_default='confirm', default='confirm', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='analysis_representativeness',
            field=models.CharField(choices=[('block', 'Block'), ('confirm', 'Confirm with a reason')], db_default='confirm', default='confirm', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='cold_temperature_points',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AddField(
            model_name='compliancedocument',
            name='superseded_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='compliancedocument',
            name='superseded_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='superseded_documents', to='oilmill.compliancedocument'),
        ),
        migrations.AddField(
            model_name='oilanalysis',
            name='waxes_c40_c46',
            field=models.DecimalField(blank=True, decimal_places=0, max_digits=6, null=True),
        ),
        migrations.AddField(
            model_name='processingline',
            name='plant_changed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='tankmovement',
            name='opening_category',
            field=models.CharField(blank=True, db_default='', default='', max_length=16),
        ),
        migrations.AlterField(
            model_name='oilqualitylimit',
            name='parameter',
            field=models.CharField(choices=[('free_acidity', 'Free acidity (% oleic acid)'), ('peroxide_value', 'Peroxide value (meq O2/kg)'), ('k232', 'K232'), ('k_ext', 'K268 or K270'), ('delta_k', 'Delta K'), ('median_defect', 'Median of the defect (Md)'), ('median_fruity', 'Median of the fruity attribute (Mf)'), ('ethyl_esters', 'Fatty acid ethyl esters (mg/kg)'), ('waxes', 'Waxes C42+C44+C46 (mg/kg)'), ('waxes_c40_c46', 'Waxes C40+C42+C44+C46 (mg/kg)')], max_length=20),
        ),
        migrations.AddConstraint(
            model_name='compliancedocument',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('superseded_at__isnull', True), ('superseded_by__isnull', True)), models.Q(('superseded_at__isnull', False), ('superseded_by__isnull', False)), _connector='OR'), name='compliance_document_superseded_by'),
        ),
        migrations.AddConstraint(
            model_name='compliancedocument',
            constraint=models.CheckConstraint(condition=models.Q(('superseded_by', models.F('id')), _negated=True), name='compliance_document_not_self_superseded'),
        ),
        migrations.AddConstraint(
            model_name='oilanalysis',
            constraint=models.CheckConstraint(condition=models.Q(('waxes_c40_c46__isnull', True), ('waxes_c40_c46__gte', 0), _connector='OR'), name='oil_analysis_waxes_c40_c46_not_negative'),
        ),
        migrations.AddField(
            model_name='nonconformityversion',
            name='non_conformity',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='versions', to='oilmill.nonconformity'),
        ),
        migrations.AddConstraint(
            model_name='nonconformityversion',
            constraint=models.UniqueConstraint(fields=('non_conformity', 'version'), name='uq_non_conformity_version'),
        ),
        migrations.AddConstraint(
            model_name='nonconformityversion',
            constraint=models.CheckConstraint(condition=models.Q(('version__gte', 1)), name='non_conformity_version_positive'),
        ),
    ]
