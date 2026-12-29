"""The general switch of the web push (``AdminPolicy.push_enabled``): on by default, so the existing
row keeps pushing as before. Schema only; the reverse drops the column."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0151_seeded_notes_user_language'),
    ]

    operations = [
        migrations.AddField(
            model_name='adminpolicy',
            name='push_enabled',
            field=models.BooleanField(db_default=True, default=True),
        ),
    ]
