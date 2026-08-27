from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0026_sso_session_policy_fields"),
    ]

    operations = [
        migrations.AddField(model_name="appconfiguration", name="notification_email_enabled", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="appconfiguration", name="notification_smtp_host", field=models.CharField(blank=True, default="", max_length=255)),
        migrations.AddField(model_name="appconfiguration", name="notification_smtp_port", field=models.PositiveIntegerField(default=587)),
        migrations.AddField(model_name="appconfiguration", name="notification_smtp_username", field=models.CharField(blank=True, default="", max_length=255)),
        migrations.AddField(model_name="appconfiguration", name="notification_smtp_password", field=models.CharField(blank=True, default="", max_length=255)),
        migrations.AddField(model_name="appconfiguration", name="notification_smtp_use_tls", field=models.BooleanField(default=True)),
        migrations.AddField(model_name="appconfiguration", name="notification_from_email", field=models.EmailField(blank=True, default="", max_length=254)),
        migrations.AddField(model_name="appconfiguration", name="notification_sms_enabled", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="appconfiguration", name="notification_sms_webhook_url", field=models.URLField(blank=True, default="")),
        migrations.AddField(model_name="appconfiguration", name="notification_sms_auth_token", field=models.CharField(blank=True, default="", max_length=512)),
        migrations.AddField(model_name="appconfiguration", name="notification_sms_sender", field=models.CharField(blank=True, default="", max_length=64)),
        migrations.CreateModel(
            name="PushSubscription",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("endpoint", models.URLField(max_length=2048, unique=True)),
                ("p256dh", models.CharField(max_length=255)),
                ("auth", models.CharField(max_length=255)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="push_subscriptions", to="auth.user")),
            ],
            options={"ordering": ["-updated_at"]},
        ),
    ]