from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0024_userprofile_auto_close_fullscreen_views"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="public_queue_carousel_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="public_queue_max_cards_per_page",
            field=models.PositiveSmallIntegerField(default=12),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="public_queue_carousel_seconds",
            field=models.PositiveSmallIntegerField(default=15),
        ),
    ]
