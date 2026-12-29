"""The brand colours of the settings (``AppConfiguration.brand_color_*``, "#rrggbb" or empty: the UI's
default palette). Schema only: ``db_default`` gives the existing row empty colours; reversible (the
reverse drops the five columns)."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0133_hfd_reseed_codes_references'),
    ]

    operations = [
        migrations.AddField(
            model_name='appconfiguration',
            name='brand_color_background',
            field=models.CharField(blank=True, db_default='', default='', max_length=7),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='brand_color_highlight',
            field=models.CharField(blank=True, db_default='', default='', max_length=7),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='brand_color_primary',
            field=models.CharField(blank=True, db_default='', default='', max_length=7),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='brand_color_secondary',
            field=models.CharField(blank=True, db_default='', default='', max_length=7),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='brand_color_text',
            field=models.CharField(blank=True, db_default='', default='', max_length=7),
        ),
    ]
