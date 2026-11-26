"""Wave G, WG-F (schema; docs/specs/parere-ondata-g.md §3.3-§3.8): what the issue of the FatturaPA needs
beyond the foundations of 0092.

- ``EInvoiceTransmission``: every file sent to the SdI (the first and each correction after a
  rejection, with the same number and date), its unique name, progressive, versions and hash; the
  receipts name it (``EInvoiceReceipt.transmission``, null for the earlier rows);
- ``EInvoice``: the status ``discarded`` (a rejected invoice not sent again: ``discarded_at``,
  ``discarded_by``, ``discard_reason``; ``replaces`` on the new invoice), ``source``,
  ``prices_include_vat``, ``payment_method``/``payment_due_date`` (DatiPagamento),
  ``byproduct_sale``, ``rejected_at``, the courtesy copy given (``courtesy_copy_done_at``/``_by``),
  ``certification_override_reason``;
- ``EInvoiceLine.kind`` and ``amount_gross`` (the gross of the line: what the customer pays);
- ``AppConfiguration.seat_*``: the mill's seat in the FatturaPA's fields.

Every new column is nullable or has a ``db_default``; the reverse drops them (no data of its own).
"""

import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0095_g0_seed_haccp_registers'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='EInvoiceTransmission',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('file_name', models.CharField(max_length=60, unique=True)),
                ('progressive', models.CharField(max_length=10)),
                ('schema_version', models.CharField(max_length=8)),
                ('spec_version', models.CharField(blank=True, db_default='', default='', max_length=8)),
                ('sha256', models.CharField(max_length=64)),
                ('generated_at', models.DateTimeField()),
                ('sent_at', models.DateTimeField(blank=True, null=True)),
                ('sdi_id', models.CharField(blank=True, db_default='', default='', max_length=40)),
            ],
            options={
                'ordering': ['einvoice', 'generated_at', 'id'],
            },
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_address',
            field=models.CharField(blank=True, db_default='', default='', max_length=60),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_city',
            field=models.CharField(blank=True, db_default='', default='', max_length=60),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_country_code',
            field=models.CharField(db_default='IT', default='IT', max_length=2, validators=[django.core.validators.RegexValidator(message='Country code must contain 2 uppercase letters.', regex='^[A-Z]{2}$')]),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_postal_code',
            field=models.CharField(blank=True, db_default='', default='', max_length=5, validators=[django.core.validators.RegexValidator('^[0-9]{5}$', 'CAP: cinque cifre.')]),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_province',
            field=models.CharField(blank=True, db_default='', default='', max_length=2, validators=[django.core.validators.RegexValidator(message='Ufficio del registro delle imprese: la sigla della provincia, due lettere.', regex='^[A-Z]{2}$')]),
        ),
        migrations.AddField(
            model_name='appconfiguration',
            name='seat_street_number',
            field=models.CharField(blank=True, db_default='', default='', max_length=8),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='byproduct_sale',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='einvoices', to='oilmill.byproductsale'),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='certification_override_reason',
            field=models.CharField(blank=True, db_default='', default='', max_length=200),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='courtesy_copy_done_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='courtesy_copy_done_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='discard_reason',
            field=models.CharField(blank=True, db_default='', default='', max_length=200),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='discarded_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='discarded_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='payment_due_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='payment_method',
            field=models.CharField(blank=True, db_default='', default='', max_length=4),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='prices_include_vat',
            field=models.BooleanField(db_default=True, default=True),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='rejected_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='replaces',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='replaced_by', to='oilmill.einvoice'),
        ),
        migrations.AddField(
            model_name='einvoice',
            name='source',
            field=models.CharField(choices=[('partita', 'Partite (charges)'), ('byproduct_sale', 'By-product sale'), ('free', 'Free lines'), ('credit_note', 'Credit note of an invoice'), ('self_invoice', 'Self-invoice of the molenda (art. 34 c. 6)')], db_default='free', default='free', max_length=16),
        ),
        migrations.AddField(
            model_name='einvoiceline',
            name='amount_gross',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True),
        ),
        migrations.AddField(
            model_name='einvoiceline',
            name='kind',
            field=models.CharField(choices=[('charge', 'Charge of a partita'), ('byproduct', 'By-product sold'), ('molenda_oil', 'Oil of the molenda (self-invoice)'), ('stamp_duty', 'Stamp duty charged to the customer'), ('credit', 'Line of a credit note'), ('free', 'Free line')], db_default='free', default='free', max_length=16),
        ),
        migrations.AlterField(
            model_name='einvoice',
            name='status',
            field=models.CharField(choices=[('draft', 'Draft'), ('generated', 'Generated'), ('sent', 'Sent'), ('delivered', 'Delivered (RC)'), ('issued_not_delivered', 'Issued, not delivered (MC)'), ('rejected', 'Rejected (NS)'), ('discarded', 'Discarded after a rejection')], db_default='draft', default='draft', max_length=20),
        ),
        migrations.AddConstraint(
            model_name='einvoice',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('status', 'discarded'), _negated=True), ('discarded_at__isnull', False), _connector='OR'), name='einvoice_discarded_at'),
        ),
        migrations.AddField(
            model_name='einvoicetransmission',
            name='einvoice',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='transmissions', to='oilmill.einvoice'),
        ),
        migrations.AddField(
            model_name='einvoicetransmission',
            name='file',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='einvoice_transmissions', to='oilmill.protectedfile'),
        ),
        migrations.AddField(
            model_name='einvoicetransmission',
            name='generated_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='einvoicetransmission',
            name='sent_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='einvoicereceipt',
            name='transmission',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='receipts', to='oilmill.einvoicetransmission'),
        ),
        migrations.AddConstraint(
            model_name='einvoicetransmission',
            constraint=models.CheckConstraint(condition=models.Q(('sha256__regex', '^[0-9a-f]{64}$')), name='einvoice_transmission_sha256'),
        ),
    ]
