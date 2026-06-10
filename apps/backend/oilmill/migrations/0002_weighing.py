from django.db import migrations, models
import django.db.models.deletion
from django.db.models import Q


class Migration(migrations.Migration):
    dependencies = [
        ("oilmill", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="Weighing",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("source", models.CharField(max_length=40)),
                ("source_ref", models.CharField(blank=True, default="", max_length=120)),
                ("occurred_at", models.DateTimeField()),
                ("net_kg", models.DecimalField(decimal_places=3, max_digits=10)),
                ("tare_kg", models.DecimalField(blank=True, decimal_places=3, max_digits=10, null=True)),
                ("movement_type", models.PositiveSmallIntegerField(default=1)),
                ("raw", models.JSONField(default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "customer",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="weighings",
                        to="oilmill.customer",
                    ),
                ),
            ],
            options={
                "ordering": ["-occurred_at"],
                "constraints": [
                    models.UniqueConstraint(
                        condition=~Q(source_ref=""),
                        fields=("source", "source_ref"),
                        name="uq_weighing_source_ref_nonempty",
                    )
                ],
            },
        ),
    ]
