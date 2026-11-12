"""Partita = N weighings of one customer: ``Weighing.queue_ticket`` (FK) replaces the
``QueueTicket.weighing`` one-to-one. The old field first drops its reverse accessor
(``related_name="+"``), which is the name the new field takes. Data: 0041; removal: 0042."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0039_scrub_personal_data_from_audit")]

    operations = [
        migrations.AlterField(
            model_name="queueticket",
            name="weighing",
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to="oilmill.weighing"),
        ),
        migrations.AddField(
            model_name="weighing",
            name="queue_ticket",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="weighings", to="oilmill.queueticket"),
        ),
    ]
