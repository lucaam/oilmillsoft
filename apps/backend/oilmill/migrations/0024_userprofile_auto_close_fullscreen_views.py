from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0023_userprofile_roles_superuser_forklift"),
    ]

    operations = [
        migrations.AddField(
            model_name="userprofile",
            name="auto_close_fullscreen_views",
            field=models.BooleanField(blank=True, default=None, null=True),
        ),
    ]
