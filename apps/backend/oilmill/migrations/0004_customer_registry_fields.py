from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0003_customer_vat_number_queue_weighing"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="badge",
            field=models.CharField(blank=True, max_length=255),
        ),
        migrations.AddField(
            model_name="customer",
            name="birth_date",
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="city",
            field=models.CharField(blank=True, max_length=50),
        ),
        migrations.AddField(
            model_name="customer",
            name="comune_code",
            field=models.CharField(blank=True, max_length=3),
        ),
        migrations.AddField(
            model_name="customer",
            name="conferitore",
            field=models.CharField(blank=True, max_length=1),
        ),
        migrations.AddField(
            model_name="customer",
            name="country_code",
            field=models.CharField(default="IT", max_length=2),
        ),
        migrations.AddField(
            model_name="customer",
            name="customer_flag",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="customer_type",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="extra",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="customer",
            name="is_member",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="customer",
            name="legacy_code",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="legacy_id",
            field=models.PositiveIntegerField(blank=True, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="mobile",
            field=models.CharField(blank=True, max_length=30),
        ),
        migrations.AddField(
            model_name="customer",
            name="province",
            field=models.CharField(blank=True, max_length=3),
        ),
        migrations.AddField(
            model_name="customer",
            name="residence",
            field=models.CharField(blank=True, max_length=50),
        ),
        migrations.AlterField(
            model_name="customer",
            name="tax_code",
            field=models.CharField(blank=True, max_length=16),
        ),
        migrations.AlterField(
            model_name="customer",
            name="vat_number",
            field=models.CharField(blank=True, max_length=11),
        ),
    ]
