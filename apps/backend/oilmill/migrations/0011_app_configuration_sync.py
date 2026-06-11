from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0010_app_configuration'),
    ]

    operations = [
        migrations.AddField(
            model_name='appconfiguration',
            name='oidc_sync_endpoint',
            field=models.URLField(blank=True, default=''),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='oidc_sync_auth_token',
            field=models.CharField(blank=True, default='', max_length=512),
        ),
    ]
