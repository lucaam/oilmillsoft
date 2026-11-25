"""Wave F, fix round of the SIAN register (schema; docs/specs/amministrazione-parere-ondata-f.md
§2 and the domain review of the implementation):

- ``SianOperation``: the qualification and the origin at the end of an operation
  (``is_organic_end``, ``origin_code_end``, ``origin_specific_end``: the transfers and the changes,
  M9) and the fields of the DOP/IGP oil (guida v6 §11.2 pp. 105-106: harvest and milling day and
  time, vintage, collar series, package capacity, certificate date and number, A3), all nullable
  or with ``db_default``;
- ``OilClassification``: the classification and the change of category of the oil of an owner in
  a tank (T10/O0, T11/O1; A1), immutable and reversed like the other facts.

Reversible (the fields and the table are dropped). The seed of the code O0 is in 0085.
"""


import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0083_adm6_byproducts'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='sianoperation',
            name='certificate_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='certificate_number',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='collar_series_from',
            field=models.CharField(blank=True, db_default='', default='', max_length=30),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='collar_series_to',
            field=models.CharField(blank=True, db_default='', default='', max_length=30),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='harvest_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='harvest_time',
            field=models.TimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='is_organic_end',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='milling_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='milling_time',
            field=models.TimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='origin_code_end',
            field=models.CharField(blank=True, db_default='', default='', max_length=2),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='origin_specific_end',
            field=models.CharField(blank=True, db_default='', default='', max_length=60),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='package_capacity_liters',
            field=models.DecimalField(blank=True, decimal_places=3, max_digits=6, null=True),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='vintage',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name='OilClassification',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('classified_on', models.DateField()),
                ('category_from', models.CharField(max_length=16)),
                ('category_to', models.CharField(max_length=16)),
                ('kg', models.DecimalField(decimal_places=2, max_digits=10)),
                ('analysis_ref', models.CharField(blank=True, db_default='', default='', max_length=60)),
                ('reason', models.CharField(max_length=300)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('reversed_at', models.DateTimeField(blank=True, null=True)),
                ('reverse_reason', models.CharField(blank=True, db_default='', default='', max_length=300)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('owner', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_classifications', to='oilmill.customer')),
                ('reversed_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('tank', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='oil_classifications', to='oilmill.storagetank')),
            ],
            options={
                'ordering': ['-classified_on', '-id'],
                'indexes': [models.Index(fields=['tank', 'classified_on'], name='oil_classification_tank_day')],
                'constraints': [models.CheckConstraint(condition=models.Q(('kg__gt', 0)), name='oil_classification_kg_positive'), models.CheckConstraint(condition=models.Q(('category_from', models.F('category_to')), _negated=True), name='oil_classification_category_changes')],
            },
        ),
    ]
