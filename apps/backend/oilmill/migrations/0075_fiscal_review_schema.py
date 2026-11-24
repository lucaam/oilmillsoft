"""Review of wave E, package D2 "fiscal and reminders" (schema; docs/specs/
amministrazione-revisione-ondata-e.md B2, C1-C7, D1, D2).

- AdminPolicy (section credits): ``price_list_vat_mode`` (C2, default ``included``: today's
  amounts do not change) and ``milling_certification_grace_days`` (C1);
- PriceListItem.vat_rate and the VAT snapshot of PartitaCharge (C2);
- FiscalDocument: subtype of an ``other`` document and its confirmation (C3), the kind of a void
  and its corrective document (C4); the same void fields on Payment;
- FiscalDocumentCredit.ticket (C1: a document links to the partita even without a credit), the
  credit nullable, a link always names a partita; backfilled by 0076;
- the severity ``high`` (C6), the VAT regime ``agri_special`` (C7), the unit ``PERCENT``;
- Customer.reminders_opt_out (D1).

Every new column is nullable or has a ``db_default``. Reverse: the columns are dropped; making
``FiscalDocumentCredit.credit`` NOT NULL again needs no link without a credit (0076's reverse
refuses while one exists).
"""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0074_threshold_crossed_preference'),  # after the domain round D1 (0071-0074)
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='adminpolicy',
            name='milling_certification_grace_days',
            field=models.PositiveSmallIntegerField(db_default=1, default=1),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='price_list_vat_mode',
            field=models.CharField(choices=[('included', 'Prices include VAT'), ('excluded', 'Prices exclude VAT')], db_default='included', default='included', max_length=8),
        ),
        migrations.AddField(
            model_name='customer',
            name='reminders_opt_out',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='customer',
            name='reminders_opt_out_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='confirmed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='confirmed_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='corrective_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='corrective_number',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='other_kind',
            field=models.CharField(blank=True, choices=[('self_invoice', 'Self-invoice'), ('exempt_operation', 'Exempt operation'), ('other', 'Other')], db_default='', default='', max_length=16),
        ),
        migrations.AddField(
            model_name='fiscaldocument',
            name='void_kind',
            field=models.CharField(blank=True, choices=[('entry_error', 'Data entry error'), ('fiscal_cancellation', 'Fiscal cancellation')], db_default='', default='', max_length=20),
        ),
        migrations.AddField(
            model_name='fiscaldocumentcredit',
            name='ticket',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='fiscal_document_links', to='oilmill.queueticket'),
        ),
        migrations.AddField(
            model_name='partitacharge',
            name='vat_included',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='partitacharge',
            name='vat_rate',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='payment',
            name='corrective_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='payment',
            name='corrective_number',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
        migrations.AddField(
            model_name='payment',
            name='void_kind',
            field=models.CharField(blank=True, choices=[('entry_error', 'Data entry error'), ('fiscal_cancellation', 'Fiscal cancellation')], db_default='', default='', max_length=20),
        ),
        migrations.AddField(
            model_name='pricelistitem',
            name='vat_rate',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AlterField(
            model_name='customer',
            name='vat_regime',
            field=models.CharField(choices=[('unknown', 'Unknown'), ('private', 'Private person'), ('ordinary', 'Ordinary regime'), ('agri_exempt', 'Agricultural producer, exempt'), ('agri_special', 'Agricultural producer, special regime'), ('flat_rate', 'Flat-rate regime')], db_default='unknown', default='unknown', max_length=16),
        ),
        migrations.AlterField(
            model_name='fiscaldocumentcredit',
            name='credit',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='document_links', to='oilmill.partitacredit'),
        ),
        migrations.AlterField(
            model_name='reconciliationitem',
            name='severity',
            field=models.CharField(choices=[('warning', 'Warning'), ('high', 'High'), ('block', 'Blocks the delivery')], db_default='warning', default='warning', max_length=8),
        ),
        migrations.AlterField(
            model_name='regulatorythreshold',
            name='unit',
            field=models.CharField(choices=[('EUR', 'EUR'), ('KG', 'kg'), ('DAYS', 'Days'), ('KG_L', 'kg/L'), ('RATIO', 'Ratio'), ('PERCENT', 'Percent')], max_length=8),
        ),
        migrations.AddConstraint(
            model_name='fiscaldocumentcredit',
            constraint=models.UniqueConstraint(condition=models.Q(('ticket__isnull', False)), fields=('document', 'ticket'), name='uq_fiscal_document_ticket'),
        ),
        migrations.AddConstraint(
            model_name='fiscaldocumentcredit',
            constraint=models.CheckConstraint(condition=models.Q(('credit__isnull', False), ('ticket__isnull', False), _connector='OR'), name='fiscal_document_link_has_partita'),
        ),
    ]
