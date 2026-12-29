"""The retention class of the audit events (``AuditEvent.retention_class``: ``db_default`` makes every
existing event regulatory, never purged) and its index for the nightly purge; the technical events'
retention defaults to 400 days. Schema only (the data in 0138); reversible."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0136_coop_withholding_qualified_notes'),
    ]

    operations = [
        migrations.AddField(
            model_name='auditevent',
            name='retention_class',
            field=models.CharField(choices=[('technical', 'Technical'), ('regulatory', 'Regulatory')], db_default='regulatory', max_length=16),
        ),
        migrations.AlterField(
            model_name='appconfiguration',
            name='audit_history_days',
            field=models.PositiveSmallIntegerField(default=400),
        ),
        migrations.AddIndex(
            model_name='auditevent',
            index=models.Index(fields=['retention_class', 'created_at'], name='audit_retention_created'),
        ),
    ]
