"""``Customer.is_oil_operator``: an operator of the oil trade without a SIAN code, whose purchase of bulk
oil needs no confirmation. Reversible (the column goes)."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0134_app_brand_colors'),
    ]

    operations = [
        migrations.AddField(
            model_name='customer',
            name='is_oil_operator',
            field=models.BooleanField(db_default=False, default=False),
        ),
    ]
