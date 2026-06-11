from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0008_customer_email_weighing_validation'),
    ]

    operations = [
        migrations.CreateModel(
            name='WeighingConfiguration',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('box_tare_kg', models.DecimalField(decimal_places=3, default='5.500', max_digits=10)),
                ('single_box_weight_limit_kg', models.DecimalField(decimal_places=3, default='150.000', max_digits=10)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'Weighing Configuration',
                'verbose_name_plural': 'Weighing Configurations',
            },
        ),
    ]
