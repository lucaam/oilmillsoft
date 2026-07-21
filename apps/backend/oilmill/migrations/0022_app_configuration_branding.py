from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0021_scaleconfiguration"),
    ]

    operations = [
        migrations.AddField(
            model_name="appconfiguration",
            name="mill_logo",
            field=models.FileField(blank=True, null=True, upload_to="branding/"),
        ),
        migrations.AddField(
            model_name="appconfiguration",
            name="mill_name",
            field=models.CharField(default="OilMill", max_length=120),
        ),
    ]
