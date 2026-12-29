"""A wet pomace exit in one live spreading event at a time: the void of an event frees its exit.

Backwards the column is one-to-one again: it fails while an exit has a voided and a live event (void
one of them, or clear the exit of the voided one, first)."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0146_push_prefs_existing_accounts'),
    ]

    operations = [
        migrations.AlterField(
            model_name='spreadingevent',
            name='pomace_movement',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='spreading_events', to='oilmill.pomacemovement'),
        ),
        migrations.AddConstraint(
            model_name='spreadingevent',
            constraint=models.UniqueConstraint(condition=models.Q(('pomace_movement__isnull', False), ('voided_at__isnull', True)), fields=('pomace_movement',), name='uq_spreading_event_live_pomace_movement'),
        ),
    ]
