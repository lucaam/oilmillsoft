"""Wave G, WG-S fix round (schema; the domain review of L. 574/1996 and the backend review):

- ``SpreadingOrdinance`` (S-5): the mayor's ordinance of art. 2 c. 2 that suspends the spreading
  or reduces the limit on the plots of a comune, from a day to a day (open: until revoked);
- ``SpreadingEvent.declared_no_vegetable_crops`` and ``declared_soil_suitable`` (S-4): the
  exclusions c) and e) of art. 5 are conditions of the day, declared at every spreading; null on
  the events recorded before (nothing was declared then);
- ``DeliveryNote.customer`` nullable, only for a DDT of the pomace (S-8: a G5 transfer to another
  site of the mill or a G9 reuse in its company goes to the mill's own site), with the CHECK
  ``delivery_note_customer_unless_pomace``.

Reverse: the ordinance table and the two columns are dropped; ``customer`` becomes NOT NULL again,
which is refused (with a message) while a DDT of the pomace to the mill's own site exists: void and
delete it first, its number is lost anyway.
"""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def refuse_own_site_notes(apps, schema_editor):
    DeliveryNote = apps.get_model("oilmill", "DeliveryNote")
    count = DeliveryNote.objects.filter(customer__isnull=True).count()
    if count:
        raise RuntimeError(f"{count} DDT della sansa alla sede propria senza cliente: il cliente torna obbligatorio solo "
                           "dopo averli eliminati.")


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0103_wgh_haccp_document_preferences'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='SpreadingOrdinance',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('comune_code', models.CharField(max_length=6)),
                ('reference', models.CharField(max_length=60)),
                ('issued_on', models.DateField()),
                ('valid_from', models.DateField()),
                ('valid_to', models.DateField(blank=True, null=True)),
                ('suspended', models.BooleanField(db_default=False, default=False)),
                ('av_limit_m3_ha', models.DecimalField(blank=True, decimal_places=3, max_digits=8, null=True)),
                ('wet_pomace_limit_m3_ha', models.DecimalField(blank=True, decimal_places=3, max_digits=8, null=True)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('revoked_at', models.DateTimeField(blank=True, null=True)),
                ('revoke_reason', models.CharField(blank=True, db_default='', default='', max_length=300)),
            ],
            options={
                'ordering': ['-valid_from', '-id'],
            },
        ),
        migrations.AddField(
            model_name='spreadingevent',
            name='declared_no_vegetable_crops',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='spreadingevent',
            name='declared_soil_suitable',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name='deliverynote',
            name='customer',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='delivery_notes', to='oilmill.customer'),
        ),
        migrations.AddConstraint(
            model_name='deliverynote',
            constraint=models.CheckConstraint(condition=models.Q(('customer__isnull', False), ('kind', 'pomace'), _connector='OR'), name='delivery_note_customer_unless_pomace'),
        ),
        # runs on the way back before ``customer`` turns NOT NULL again
        migrations.RunPython(migrations.RunPython.noop, refuse_own_site_notes),
        migrations.AddField(
            model_name='spreadingordinance',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='spreadingordinance',
            name='revoked_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddIndex(
            model_name='spreadingordinance',
            index=models.Index(fields=['comune_code', 'valid_from'], name='spreading_ordinance_comune'),
        ),
        migrations.AddConstraint(
            model_name='spreadingordinance',
            constraint=models.CheckConstraint(condition=models.Q(('valid_to__isnull', True), ('valid_to__gte', models.F('valid_from')), _connector='OR'), name='spreading_ordinance_valid_to_after_from'),
        ),
        migrations.AddConstraint(
            model_name='spreadingordinance',
            constraint=models.CheckConstraint(condition=models.Q(('suspended', True), ('av_limit_m3_ha__isnull', False), ('wet_pomace_limit_m3_ha__isnull', False), _connector='OR'), name='spreading_ordinance_effect'),
        ),
        migrations.AddConstraint(
            model_name='spreadingordinance',
            constraint=models.CheckConstraint(condition=models.Q(('av_limit_m3_ha__isnull', True), ('av_limit_m3_ha__gt', 0), _connector='OR'), name='spreading_ordinance_av_limit_positive'),
        ),
        migrations.AddConstraint(
            model_name='spreadingordinance',
            constraint=models.CheckConstraint(condition=models.Q(('wet_pomace_limit_m3_ha__isnull', True), ('wet_pomace_limit_m3_ha__gt', 0), _connector='OR'), name='spreading_ordinance_wet_pomace_limit_positive'),
        ),
        migrations.AddConstraint(
            model_name='spreadingordinance',
            constraint=models.CheckConstraint(condition=models.Q(('revoked_at__isnull', True), models.Q(('revoke_reason', ''), _negated=True), _connector='OR'), name='spreading_ordinance_revoke_reason'),
        ),
    ]
