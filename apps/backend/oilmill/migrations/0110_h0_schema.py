"""Wave H, H0 (schema; docs/specs/parere-ondata-h.md §0 H0-1…H0-4, H0-7, H0-9…H0-12):

- H0-1: ``QueueTicket.account`` (``third_party`` by default, ``own``) and ``customer`` nullable, with
  the CHECK ``queue_ticket_account_customer`` (a third-party partita has its customer, an own one
  none);
- H0-2: ``Weighing.account`` and ``Weighing.trader_acquired_at``; ``Customer.is_olive_trader``;
- H0-3: ``OliveIntake``; H0-12: ``SupplierPayment`` and ``SupplierPaymentAllocation`` (the schema
  only: their services are WH-P's);
- H0-4: ``MillingBatch.sian_mode`` ``own`` with its tank (``milling_batch_own_tank``), the new
  ``TankMovement`` kinds (``kind`` widened to 24 characters), ``StorageTank.reserved_for``;
- H0-5 (schema part): ``SianOperation.principal_customer`` and the document type ``receipt``;
- H0-6 (schema part): the threshold units ``HOURS``, ``MONTHS``, ``MM``;
- H0-7: the AdminPolicy sections ``own_account``, ``cooperative``, ``booking``, ``labels``,
  ``retail``, ``plant`` (every column with its ``db_default``), the role fields
  ``supplier_payment_void_roles`` and ``retail_void_roles``;
- H0-9: the ``ProtectedFile`` kinds ``contract``, ``member_document``, ``purchase_document``;
- H0-10: ``ProductArticle`` and the price list items ``finished_product`` (``product_article``);
- H0-11: ``BottlingRun.order`` and ``owner`` nullable, with ``bottling_run_owner_order`` (owner null
  ⇔ a lot of the mill, without a request), and ``FinishedGoodsMovement``.

Every new column is nullable or has a ``db_default``: the existing rows are third-party partite and
weighings, tanks for any oil, and the policy row takes the defaults of the opinion.

Reverse: refused (``refuse_own_account_data``, with a message) while an own partita or a lot of the
mill exists, since ``QueueTicket.customer`` and ``BottlingRun.owner``/``order`` become NOT NULL again
and those rows have none; otherwise the tables and the columns of wave H are dropped.
"""

import django.core.validators
import django.db.models.deletion
import django.db.models.functions.datetime
import django.utils.timezone
from decimal import Decimal
from django.conf import settings
from django.db import migrations, models


def refuse_own_account_data(apps, schema_editor):
    """The way back of 0110: refused while rows exist that the schema of 0109 cannot hold."""
    own = apps.get_model("oilmill", "QueueTicket").objects.filter(account="own").count()
    mill_lots = apps.get_model("oilmill", "BottlingRun").objects.filter(owner__isnull=True).count()
    problems = []
    if own:
        problems.append(f"{own} partite conto proprio (account='own', senza cliente)")
    if mill_lots:
        problems.append(f"{mill_lots} lotti del frantoio (senza proprietario)")
    if problems:
        raise RuntimeError(
            "La migrazione 0110 non si annulla: esistono " + " e ".join(problems)
            + ". Lo schema precedente richiede il cliente della partita e il proprietario del lotto: "
            "eliminali o assegnali prima di tornare indietro."
        )


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0109_wgf_fix_nature_references'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='FinishedGoodsMovement',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('units', models.PositiveIntegerField()),
                ('liters', models.DecimalField(decimal_places=2, max_digits=10)),
                ('kind', models.CharField(choices=[('production', 'Production of a lot'), ('wholesale', 'Wholesale'), ('gift', 'Gift'), ('shop_transfer', 'Transfer to a shop of the company'), ('retail_sale', 'Counter sale'), ('return', 'Return'), ('emptying', 'Emptying back to bulk'), ('breakage', 'Breakage'), ('reversal', 'Reversal')], max_length=16)),
                ('direction', models.SmallIntegerField(choices=[(1, 'In'), (-1, 'Out')])),
                ('occurred_at', models.DateTimeField()),
                ('quarantine', models.BooleanField(db_default=False, default=False)),
                ('reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['-occurred_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='OliveIntake',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('kind', models.CharField(choices=[('purchase', 'Purchase'), ('contribution', "Member's contribution"), ('own_harvest', 'Own harvest')], max_length=16)),
                ('kg', models.DecimalField(decimal_places=3, max_digits=10)),
                ('received_at', models.DateTimeField()),
                ('price_status', models.CharField(choices=[('open', 'Open'), ('priced', 'Priced'), ('approved', 'Approved')], db_default='open', default='open', max_length=10)),
                ('yield_percent', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('yield_basis', models.CharField(blank=True, choices=[('', 'Not used'), ('industrial', "Industrial (the partita's)"), ('lab', 'Laboratory'), ('conventional', 'Agreed by contract')], db_default='', default='', max_length=12)),
                ('category', models.CharField(blank=True, db_default='', default='', max_length=16)),
                ('unit_price', models.DecimalField(blank=True, decimal_places=4, max_digits=10, null=True)),
                ('amount', models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True)),
                ('priced_at', models.DateTimeField(blank=True, null=True)),
                ('approved_at', models.DateTimeField(blank=True, null=True)),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['-received_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='ProductArticle',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.CharField(max_length=32, unique=True)),
                ('name', models.CharField(max_length=120)),
                ('category', models.CharField(choices=[('evo', 'Olio extra vergine di oliva'), ('virgin', 'Olio di oliva vergine')], max_length=16)),
                ('is_active', models.BooleanField(db_default=True, default=True)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['code'],
            },
        ),
        migrations.CreateModel(
            name='SupplierPayment',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('paid_on', models.DateField()),
                ('amount', models.DecimalField(decimal_places=2, max_digits=10)),
                ('method', models.CharField(choices=[('cash', 'Cash'), ('pos', 'Card (POS)'), ('bank_transfer', 'Bank transfer'), ('cheque', 'Cheque'), ('other', 'Other')], max_length=16)),
                ('reference', models.CharField(blank=True, db_default='', default='', max_length=64)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('recorded_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('void_kind', models.CharField(blank=True, choices=[('entry_error', 'Data entry error'), ('fiscal_cancellation', 'Fiscal cancellation')], db_default='', default='', max_length=20)),
            ],
            options={
                'ordering': ['-paid_on', '-id'],
            },
        ),
        migrations.CreateModel(
            name='SupplierPaymentAllocation',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('amount', models.DecimalField(decimal_places=2, max_digits=10)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['id'],
            },
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='a1_aggregation',
            field=models.CharField(choices=[('per_weighing', 'One A1 per weighing'), ('daily_per_supplier', 'One A1 per supplier and day')], db_default='per_weighing', default='per_weighing', max_length=20),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='advance_max_ratio',
            field=models.DecimalField(db_default=Decimal('0.80'), decimal_places=2, default=Decimal('0.80'), max_digits=3, validators=[django.core.validators.MinValueValidator(Decimal('0.01')), django.core.validators.MaxValueValidator(Decimal('1.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_cancel_cutoff_hours',
            field=models.PositiveSmallIntegerField(db_default=6, default=6, validators=[django.core.validators.MinValueValidator(0), django.core.validators.MaxValueValidator(720)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_capacity_ratio',
            field=models.DecimalField(db_default=Decimal('0.80'), decimal_places=2, default=Decimal('0.80'), max_digits=3, validators=[django.core.validators.MinValueValidator(Decimal('0.01')), django.core.validators.MaxValueValidator(Decimal('1.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_confirmation',
            field=models.CharField(choices=[('verify_contact', 'Code sent to the contact'), ('manual', 'Confirmed by the office'), ('auto', 'Automatic')], db_default='verify_contact', default='verify_contact', max_length=16),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_cutoff_hours',
            field=models.PositiveSmallIntegerField(db_default=12, default=12, validators=[django.core.validators.MinValueValidator(0), django.core.validators.MaxValueValidator(720)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_enabled',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_no_show_limit',
            field=models.PositiveSmallIntegerField(db_default=2, default=2, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(50)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_overbooking_ratio',
            field=models.DecimalField(db_default=Decimal('1.00'), decimal_places=2, default=Decimal('1.00'), max_digits=3, validators=[django.core.validators.MinValueValidator(Decimal('1.00')), django.core.validators.MaxValueValidator(Decimal('2.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_queue_priority',
            field=models.CharField(choices=[('none', 'Arrival order'), ('slot_order', 'Slot order')], db_default='none', default='none', max_length=12),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_retention_days',
            field=models.PositiveSmallIntegerField(db_default=90, default=90, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(3650)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='booking_window_days',
            field=models.PositiveSmallIntegerField(db_default=14, default=14, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(365)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='bulk_sale_invoice_mode',
            field=models.CharField(choices=[('ask', 'Ask'), ('td01', 'Immediate invoice (TD01)'), ('td24', 'Deferred invoice (TD24)')], db_default='ask', default='ask', max_length=4),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='bulk_sale_unclassified',
            field=models.CharField(choices=[('block', 'Block'), ('confirm', 'Confirm with a reason')], db_default='block', default='block', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='cooperative_mode',
            field=models.CharField(choices=[('off', 'Off'), ('on', 'On')], db_default='off', default='off', max_length=3),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='einvoice_ali_comp',
            field=models.CharField(choices=[('off', 'Off'), ('on', 'On')], db_default='off', default='off', max_length=3),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='member_delivery_default',
            field=models.CharField(choices=[('contribution', 'Contribution (the cooperative acquires the olives)'), ('service', 'Service (milled for the member, conto terzi)')], db_default='contribution', default='contribution', max_length=12),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='member_invoice_mode',
            field=models.CharField(choices=[('cooperative_issues', 'The cooperative invoices on behalf of the member'), ('member_issues', 'The member invoices')], db_default='cooperative_issues', default='cooperative_issues', max_length=20),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='own_milling_codes',
            field=models.CharField(choices=[('b3', 'B3 (olives and oil together)'), ('b0_b1_b2', 'B0 then B1 or B2')], db_default='b3', default='b3', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='own_milling_pooling',
            field=models.CharField(choices=[('per_supplier', 'One supplier per partita'), ('pooled', 'Pooled suppliers')], db_default='per_supplier', default='per_supplier', max_length=12),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='perishable_olives',
            field=models.BooleanField(db_default=True, default=True),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='plant_ingest_enabled',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='plant_oil_mismatch_percent',
            field=models.DecimalField(db_default=Decimal('5.00'), decimal_places=2, default=Decimal('5.00'), max_digits=5, validators=[django.core.validators.MinValueValidator(Decimal('0.01')), django.core.validators.MaxValueValidator(Decimal('100.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='plant_sample_retention_days',
            field=models.PositiveSmallIntegerField(db_default=30, default=30, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(365)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='plant_temperature_interval_seconds',
            field=models.PositiveSmallIntegerField(db_default=60, default=60, validators=[django.core.validators.MinValueValidator(10), django.core.validators.MaxValueValidator(3600)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='prevalence_warning_ratio',
            field=models.DecimalField(db_default=Decimal('0.50'), decimal_places=2, default=Decimal('0.50'), max_digits=3, validators=[django.core.validators.MinValueValidator(Decimal('0.01')), django.core.validators.MaxValueValidator(Decimal('1.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='purchase_contract_required',
            field=models.CharField(choices=[('warn', 'Warn'), ('confirm', 'Confirm with a reason'), ('block', 'Block')], db_default='confirm', default='confirm', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='retail_bulk_sale',
            field=models.CharField(choices=[('warn', 'Warn'), ('confirm', 'Confirm')], db_default='confirm', default='confirm', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='retail_require_rt_document',
            field=models.CharField(choices=[('require', 'Required'), ('warn', 'Warn')], db_default='require', default='require', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='retail_return_restock',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='retail_s0_period',
            field=models.CharField(choices=[('weekly', 'Weekly per lot'), ('daily', 'Daily per lot'), ('per_sale', 'Per sale')], db_default='weekly', default='weekly', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='retail_void_roles',
            field=models.CharField(choices=[('admins', 'Administrators'), ('staff', 'Office staff')], db_default='admins', default='admins', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='ristorno_withholding',
            field=models.CharField(choices=[('off', 'Off'), ('on', 'On')], db_default='off', default='off', max_length=3),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='self_invoice_deferred',
            field=models.CharField(choices=[('off', 'Off'), ('on', 'On')], db_default='off', default='off', max_length=3),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='share_nominal_value',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True, validators=[django.core.validators.MinValueValidator(Decimal('0.01'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='share_value_max',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True, validators=[django.core.validators.MinValueValidator(Decimal('0.01'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='share_value_min',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True, validators=[django.core.validators.MinValueValidator(Decimal('0.00'))]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='supplier_payment_due_warning_days',
            field=models.PositiveSmallIntegerField(db_default=5, default=5, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(60)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='supplier_payment_void_roles',
            field=models.CharField(choices=[('admins', 'Administrators'), ('staff', 'Office staff')], db_default='admins', default='admins', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='third_party_label_mode',
            field=models.CharField(choices=[('lot_only', 'Lot, TMC and campaign only'), ('full', 'Full label')], db_default='lot_only', default='lot_only', max_length=8),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='tmc_default_months',
            field=models.PositiveSmallIntegerField(db_default=18, default=18, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(120)]),
        ),
        migrations.AddField(
            model_name='adminpolicy',
            name='tmc_warning_months',
            field=models.PositiveSmallIntegerField(db_default=24, default=24, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(120)]),
        ),
        migrations.AddField(
            model_name='customer',
            name='is_olive_trader',
            field=models.BooleanField(db_default=False, default=False),
        ),
        migrations.AddField(
            model_name='queueticket',
            name='account',
            field=models.CharField(choices=[('third_party', 'Third party (conto terzi)'), ('own', 'Own account (conto proprio)')], db_default='third_party', default='third_party', max_length=12),
        ),
        migrations.AddField(
            model_name='sianoperation',
            name='principal_customer',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='principal_sian_operations', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='storagetank',
            name='reserved_for',
            field=models.CharField(choices=[('any', 'Any oil'), ('own', "The mill's oil"), ('third_party', "Customers' oil")], db_default='any', default='any', max_length=12),
        ),
        migrations.AddField(
            model_name='weighing',
            name='account',
            field=models.CharField(choices=[('third_party', 'Third party (conto terzi)'), ('own', 'Own account (conto proprio)')], db_default='third_party', default='third_party', max_length=12),
        ),
        migrations.AddField(
            model_name='weighing',
            name='trader_acquired_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name='bottlingrun',
            name='order',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='runs', to='oilmill.bottlingorder'),
        ),
        migrations.AlterField(
            model_name='bottlingrun',
            name='owner',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bottling_runs', to='oilmill.customer'),
        ),
        migrations.AlterField(
            model_name='millingbatch',
            name='sian_mode',
            field=models.CharField(blank=True, choices=[('', 'Not recorded'), ('t0a', 'T0A'), ('t0b', 'T0B'), ('own', 'Own account')], db_default='', default='', max_length=3),
        ),
        migrations.AlterField(
            model_name='pricelistitem',
            name='kind',
            field=models.CharField(choices=[('milling', 'Milling'), ('washing', 'Washing'), ('defoliation', 'Defoliation'), ('storage', 'Storage'), ('container', 'Container'), ('other', 'Other'), ('by_product', 'By-product'), ('finished_product', 'Finished product')], max_length=16),
        ),
        migrations.AlterField(
            model_name='protectedfile',
            name='kind',
            field=models.CharField(choices=[('quality_certificate', 'Quality certificate'), ('einvoice_xml', 'E-invoice XML'), ('sdi_receipt', 'SdI receipt'), ('technical_report', 'Technical report'), ('fir', 'Waste identification form'), ('inventory_report', 'Inventory report'), ('haccp_attachment', 'HACCP attachment'), ('compliance_document', 'Compliance document'), ('contract', 'Signed contract'), ('member_document', 'Member document'), ('purchase_document', 'Purchase document'), ('other', 'Other')], max_length=24),
        ),
        migrations.AlterField(
            model_name='queueticket',
            name='customer',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='queue_tickets', to='oilmill.customer'),
        ),
        migrations.AlterField(
            model_name='regulatorythreshold',
            name='unit',
            field=models.CharField(choices=[('EUR', 'EUR'), ('KG', 'kg'), ('DAYS', 'Days'), ('KG_L', 'kg/L'), ('RATIO', 'Ratio'), ('PERCENT', 'Percent'), ('CELSIUS', '°C'), ('M3_HA', 'm³/ha'), ('HOURS', 'Hours'), ('MONTHS', 'Months'), ('MM', 'mm')], max_length=8),
        ),
        migrations.AlterField(
            model_name='sianoperation',
            name='document_type',
            field=models.CharField(blank=True, choices=[('', 'Not set'), ('ddt', 'Delivery note of the mill'), ('customer_ddt', 'Delivery note of the customer'), ('invoice', 'Invoice'), ('commercial', 'Commercial document'), ('none', 'None'), ('see_notes', 'See the notes'), ('lab_report', 'Laboratory test report'), ('fir', 'Waste identification form (FIR)'), ('receipt', 'Weighing or purchase receipt of the mill')], db_default='', default='', max_length=12),
        ),
        migrations.AlterField(
            model_name='tankmovement',
            name='kind',
            field=models.CharField(choices=[('legacy', 'Legacy'), ('milling_load', 'Milling load (T0B)'), ('molenda_unload', 'Molenda unload'), ('molenda_load', 'Molenda load'), ('return_bulk', 'Bulk return'), ('transfer_out', 'Transfer out'), ('transfer_in', 'Transfer in'), ('loss', 'Loss'), ('opening_balance', 'Opening balance'), ('correction', 'Oil correction'), ('reversal', 'Reversal'), ('bottling_unload', 'Bottling unload'), ('own_milling_load', 'Own milling load'), ('purchase_load', 'Purchase load'), ('sold_to_mill_unload', "Customer's oil bought by the mill"), ('sale_unload', 'Bulk sale unload'), ('site_transfer_out', 'Transfer to another establishment'), ('self_use_unload', 'Self-consumption'), ('other_use_unload', 'Other internal use'), ('customer_return_load', 'Bulk oil returned by a buyer'), ('supplier_return_unload', 'Bulk oil returned to the supplier'), ('surplus', 'Inventory surplus')], db_default='legacy', default='legacy', max_length=24),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('supplier_payment_void_roles__in', ['admins', 'staff'])), name='admin_policy_supplier_payment_void_roles'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('retail_void_roles__in', ['admins', 'staff'])), name='admin_policy_retail_void_roles'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('supplier_payment_due_warning_days__gte', 1)), name='admin_policy_supplier_payment_warning_days'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('advance_max_ratio__gt', 0), ('advance_max_ratio__lte', 1), ('prevalence_warning_ratio__gt', 0), ('prevalence_warning_ratio__lte', 1)), name='admin_policy_cooperative_ratios'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('share_value_min__isnull', True), ('share_value_max__isnull', True), ('share_value_min__lte', models.F('share_value_max')), _connector='OR'), name='admin_policy_share_value_range'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('booking_capacity_ratio__gt', 0), ('booking_capacity_ratio__lte', 1), ('booking_no_show_limit__gte', 1), ('booking_overbooking_ratio__gte', 1), ('booking_retention_days__gte', 1), ('booking_window_days__gte', 1)), name='admin_policy_booking_limits'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('tmc_default_months__gte', 1), ('tmc_warning_months__gte', models.F('tmc_default_months'))), name='admin_policy_tmc_months'),
        ),
        migrations.AddConstraint(
            model_name='adminpolicy',
            constraint=models.CheckConstraint(condition=models.Q(('plant_oil_mismatch_percent__gt', 0), ('plant_sample_retention_days__gte', 1), ('plant_temperature_interval_seconds__gte', 1)), name='admin_policy_plant_limits'),
        ),
        migrations.AddConstraint(
            model_name='bottlingrun',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('order__isnull', True), ('owner__isnull', True)), models.Q(('order__isnull', False), ('owner__isnull', False)), _connector='OR'), name='bottling_run_owner_order'),
        ),
        migrations.AddConstraint(
            model_name='millingbatch',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('sian_mode', 'own'), _negated=True), ('storage_tank__isnull', False), _connector='OR'), name='milling_batch_own_tank'),
        ),
        migrations.AddConstraint(
            model_name='queueticket',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('account', 'third_party'), ('customer__isnull', False)), models.Q(('account', 'own'), ('customer__isnull', True)), _connector='OR'), name='queue_ticket_account_customer'),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='delivery_note',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='finished_goods_movements', to='oilmill.deliverynote'),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='format',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='finished_goods_movements', to='oilmill.packagingformat'),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='reverses',
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='reversed_by', to='oilmill.finishedgoodsmovement'),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='run',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='finished_goods_movements', to='oilmill.bottlingrun'),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='approved_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='campaign',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='olive_intakes', to='oilmill.campaign'),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='supplier',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='olive_intakes', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='weighing',
            field=models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='olive_intake', to='oilmill.weighing'),
        ),
        migrations.AddField(
            model_name='productarticle',
            name='format',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='articles', to='oilmill.packagingformat'),
        ),
        migrations.AddField(
            model_name='pricelistitem',
            name='product_article',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='price_list_items', to='oilmill.productarticle'),
        ),
        migrations.AddField(
            model_name='supplierpayment',
            name='campaign',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='supplier_payments', to='oilmill.campaign'),
        ),
        migrations.AddField(
            model_name='supplierpayment',
            name='recorded_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='supplierpayment',
            name='supplier',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='supplier_payments', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='supplierpayment',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='supplierpaymentallocation',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='supplierpaymentallocation',
            name='intake',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='allocations', to='oilmill.oliveintake'),
        ),
        migrations.AddField(
            model_name='supplierpaymentallocation',
            name='payment',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='allocations', to='oilmill.supplierpayment'),
        ),
        migrations.AddIndex(
            model_name='finishedgoodsmovement',
            index=models.Index(fields=['run', 'format'], name='finished_goods_run_format'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(('units__gt', 0)), name='finished_goods_movement_units_positive'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(('liters__gt', 0)), name='finished_goods_movement_liters_positive'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(('direction__in', [1, -1])), name='finished_goods_movement_direction'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('kind', 'reversal'), ('reverses__isnull', False)), models.Q(models.Q(('kind', 'reversal'), _negated=True), ('reverses__isnull', True)), _connector='OR'), name='finished_goods_movement_reversal_target'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(('kind', 'reversal'), models.Q(('direction', 1), ('kind__in', ['production', 'return'])), models.Q(('direction', -1), ('kind__in', ['wholesale', 'gift', 'shop_transfer', 'retail_sale', 'emptying', 'breakage'])), _connector='OR'), name='finished_goods_movement_kind_direction'),
        ),
        migrations.AddConstraint(
            model_name='finishedgoodsmovement',
            constraint=models.CheckConstraint(condition=models.Q(('quarantine', False), ('kind__in', ['return', 'reversal']), _connector='OR'), name='finished_goods_movement_quarantine_return'),
        ),
        migrations.AddIndex(
            model_name='oliveintake',
            index=models.Index(fields=['supplier', 'received_at'], name='olive_intake_supplier_received'),
        ),
        migrations.AddConstraint(
            model_name='oliveintake',
            constraint=models.CheckConstraint(condition=models.Q(('kg__gt', 0)), name='olive_intake_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='oliveintake',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('kind', 'own_harvest'), ('supplier__isnull', True)), models.Q(models.Q(('kind', 'own_harvest'), _negated=True), ('supplier__isnull', False)), _connector='OR'), name='olive_intake_supplier'),
        ),
        migrations.AddConstraint(
            model_name='oliveintake',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('price_status', 'approved'), _negated=True), models.Q(('amount__isnull', False), ('approved_at__isnull', False)), _connector='OR'), name='olive_intake_approved_has_amount'),
        ),
        migrations.AddConstraint(
            model_name='oliveintake',
            constraint=models.CheckConstraint(condition=models.Q(('amount__isnull', True), ('amount__gte', 0), _connector='OR'), name='olive_intake_amount_not_negative'),
        ),
        migrations.AddConstraint(
            model_name='oliveintake',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='olive_intake_void_reason'),
        ),
        migrations.AddConstraint(
            model_name='productarticle',
            constraint=models.CheckConstraint(condition=models.Q(('category__in', ['evo', 'virgin'])), name='product_article_category'),
        ),
        migrations.AddConstraint(
            model_name='productarticle',
            constraint=models.CheckConstraint(condition=models.Q(('code', ''), _negated=True), name='product_article_code'),
        ),
        migrations.AddIndex(
            model_name='supplierpayment',
            index=models.Index(fields=['supplier', 'paid_on'], name='supplier_payment_supplier_paid'),
        ),
        migrations.AddConstraint(
            model_name='supplierpayment',
            constraint=models.CheckConstraint(condition=models.Q(('amount__gt', 0)), name='supplier_payment_amount_positive'),
        ),
        migrations.AddConstraint(
            model_name='supplierpayment',
            constraint=models.CheckConstraint(condition=models.Q(('method', 'oil'), _negated=True), name='supplier_payment_method_not_oil'),
        ),
        migrations.AddConstraint(
            model_name='supplierpayment',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(models.Q(('void_reason', ''), _negated=True), models.Q(('void_kind', ''), _negated=True)), _connector='OR'), name='supplier_payment_void_reason'),
        ),
        migrations.AddConstraint(
            model_name='supplierpaymentallocation',
            constraint=models.CheckConstraint(condition=models.Q(('amount__gt', 0)), name='supplier_payment_allocation_amount_positive'),
        ),
        migrations.AddConstraint(
            model_name='supplierpaymentallocation',
            constraint=models.CheckConstraint(condition=models.Q(('intake__isnull', False)), name='supplier_payment_allocation_target'),
        ),
        migrations.AddConstraint(
            model_name='supplierpaymentallocation',
            constraint=models.UniqueConstraint(condition=models.Q(('intake__isnull', False)), fields=('payment', 'intake'), name='uq_supplier_payment_allocation_intake'),
        ),
        # the last operation, so the first on the way back: before ``customer``, ``owner`` and ``order``
        # turn NOT NULL again
        migrations.RunPython(migrations.RunPython.noop, refuse_own_account_data),
    ]
