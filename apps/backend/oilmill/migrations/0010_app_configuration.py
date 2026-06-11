from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0009_weighing_configuration'),
    ]

    operations = [
        migrations.CreateModel(
            name='AppConfiguration',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('oidc_enabled', models.BooleanField(default=False)),
                ('oidc_provider_url', models.URLField(blank=True, default='')),
                ('oidc_client_id', models.CharField(blank=True, default='', max_length=255)),
                ('oidc_client_secret', models.CharField(blank=True, default='', max_length=255)),
                ('oidc_callback_url', models.URLField(blank=True, default='')),
                ('oidc_login_redirect_url', models.CharField(blank=True, default='/', max_length=255)),
                ('oidc_group_attribute', models.CharField(default='groups', max_length=64)),
                ('oidc_scopes', models.CharField(default='openid email profile groups', max_length=255)),
                ('oidc_role_map', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'App Configuration',
                'verbose_name_plural': 'App Configurations',
            },
        ),
    ]
