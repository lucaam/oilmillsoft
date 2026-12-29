"""``Customer.is_oil_operator``: an operator of the oil trade without a SIAN code, whose purchase of bulk
oil needs no confirmation; ``AdminPolicy.self_invoice_deferred`` keeps ``off`` only (the data in 0142).
Reversible (the column goes, the choices are state only)."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0140_delivery_closed_the_charges'),
    ]

    operations = [
        migrations.AddField(
            model_name='customer',
            name='is_oil_operator',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AlterField(
            model_name='adminpolicy',
            name='self_invoice_deferred',
            field=models.CharField(choices=[('off', 'Off')], db_default='off', default='off', max_length=3),
        ),
    ]
