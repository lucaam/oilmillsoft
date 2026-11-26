"""Wave H, WH-P (schema; docs/specs/parere-ondata-h.md §1.2-§1.3): the own account's contracts and
their prices (``PurchaseContract``, ``PurchaseContractPrice``), the bulk oil bought (``OilPurchase``) and
sold (``BulkOilSale``, ``BulkOilSaleLine``), the suppliers' documents (``PurchaseDocument``,
``PurchaseDocumentLink``); ``OliveIntake.contract`` with its valuation, warnings and SIAN key;
``SupplierPaymentAllocation.oil_purchase`` with ``supplier_payment_allocation_target`` widened to "exactly
one target"; ``MillingBatch.own_codes``; the DDT kind ``oil_sale`` (no customer for a transfer to another
site, ``delivery_note_customer_unless_pomace``); the e-invoice sources ``bulk_sale`` and ``purchase``
with their line kinds and links. Every new column is nullable or has a ``db_default``.

Reverse: refused while data of the own account written by WH-P exists (``refuse_whp_data``: the
narrower constraints of before would not hold), then the schema goes back as it was.
"""

import django.db.models.deletion
import django.db.models.functions.datetime
import django.utils.timezone
from decimal import Decimal
from django.conf import settings
from django.db import migrations, models


def refuse_whp_data(apps, schema_editor):
    """The way back only without the data the narrower schema of 0112 cannot hold."""
    counts = {
        "contratti di acquisto": apps.get_model("oilmill", "PurchaseContract").objects.count(),
        "acquisti di olio": apps.get_model("oilmill", "OilPurchase").objects.count(),
        "vendite di olio sfuso": apps.get_model("oilmill", "BulkOilSale").objects.count(),
        "documenti dei fornitori": apps.get_model("oilmill", "PurchaseDocument").objects.count(),
        "DDT di vendita di olio": apps.get_model("oilmill", "DeliveryNote").objects.filter(kind="oil_sale").count(),
    }
    present = [f"{count} {label}" for label, count in counts.items() if count]
    if present:
        raise RuntimeError("Migrazione 0114 non annullabile: esistono " + ", ".join(present) + ".")


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0112_h0_seed_thresholds_references'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='BulkOilSale',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('destination', models.CharField(choices=[('sale', 'Sale (S1/S2/S3)'), ('third_party_deposit', "To a third party's deposit (S5)"), ('own_site', 'To another establishment of the company (S4)')], db_default='sale', default='sale', max_length=20)),
                ('delivered_at', models.DateTimeField()),
                ('taxable_amount', models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True)),
                ('vat_amount', models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True)),
                ('total_amount', models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True)),
                ('warnings', models.JSONField(blank=True, db_default=[], default=list)),
                ('acknowledged', models.JSONField(blank=True, db_default=[], default=list)),
                ('confirmation_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['-delivered_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='BulkOilSaleLine',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('kg', models.DecimalField(decimal_places=2, max_digits=10)),
                ('category', models.CharField(blank=True, db_default='', default='', max_length=16)),
                ('origin_code', models.CharField(blank=True, db_default='', default='', max_length=2)),
                ('origin_specific', models.CharField(blank=True, db_default='', default='', max_length=60)),
                ('is_organic', models.BooleanField(db_default=False, default=False)),
                ('certification', models.CharField(blank=True, db_default='', default='', max_length=3)),
                ('certification_name', models.CharField(blank=True, db_default='', default='', max_length=120)),
                ('unit_price', models.DecimalField(blank=True, decimal_places=4, max_digits=10, null=True)),
                ('amount', models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True)),
                ('vat_rate', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('vat_nature', models.CharField(blank=True, db_default='', default='', max_length=6)),
            ],
            options={
                'ordering': ['sale', 'id'],
            },
        ),
        migrations.CreateModel(
            name='OilPurchase',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source', models.CharField(choices=[('supplier', 'Bought from a supplier'), ('customer_tank', "A customer's oil in deposit bought by the mill"), ('customer_milling', "A customer's oil bought at the milling (T0A)")], max_length=16)),
                ('purchased_at', models.DateTimeField()),
                ('kg', models.DecimalField(decimal_places=2, max_digits=10)),
                ('category', models.CharField(max_length=16)),
                ('declared_origin_code', models.CharField(blank=True, db_default='', default='', max_length=2)),
                ('declared_origin_specific', models.CharField(blank=True, db_default='', default='', max_length=60)),
                ('origin_code', models.CharField(blank=True, db_default='', default='', max_length=2)),
                ('origin_specific', models.CharField(blank=True, db_default='', default='', max_length=60)),
                ('is_organic', models.BooleanField(db_default=False, default=False)),
                ('certification', models.CharField(blank=True, db_default='', default='', max_length=3)),
                ('certification_name', models.CharField(blank=True, db_default='', default='', max_length=120)),
                ('ddt_number', models.CharField(blank=True, db_default='', default='', max_length=40)),
                ('ddt_date', models.DateField(blank=True, null=True)),
                ('unit_price', models.DecimalField(blank=True, decimal_places=4, max_digits=10, null=True)),
                ('amount', models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True)),
                ('amount_fixed_on', models.DateField(blank=True, null=True)),
                ('warnings', models.JSONField(blank=True, db_default=[], default=list)),
                ('acknowledged', models.JSONField(blank=True, db_default=[], default=list)),
                ('confirmation_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['-purchased_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='PurchaseContract',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('year', models.PositiveSmallIntegerField()),
                ('number', models.PositiveIntegerField()),
                ('subject', models.CharField(choices=[('olives', 'Olives bought'), ('bulk_oil', 'Bulk oil bought'), ('bulk_oil_sale', 'Bulk oil sold')], max_length=16)),
                ('start_date', models.DateField()),
                ('end_date', models.DateField()),
                ('expected_kg', models.DecimalField(blank=True, decimal_places=3, max_digits=12, null=True)),
                ('max_kg', models.DecimalField(blank=True, decimal_places=3, max_digits=12, null=True)),
                ('is_organic', models.BooleanField(db_default=False, default=False)),
                ('certification', models.CharField(blank=True, db_default='', default='', max_length=3)),
                ('certification_name', models.CharField(blank=True, db_default='', default='', max_length=120)),
                ('harvest_method', models.CharField(blank=True, db_default='', default='', max_length=12)),
                ('max_days_harvest_to_delivery', models.PositiveSmallIntegerField(blank=True, null=True)),
                ('price_mode', models.CharField(choices=[('per_kg_olives', 'EUR per kg of olives'), ('per_yield', 'EUR per kg of olives per point of yield'), ('per_kg_oil', 'EUR per kg of oil obtained'), ('per_quality', 'EUR per kg of oil by category'), ('to_be_fixed', 'Determinable price, fixed later')], max_length=16)),
                ('price_criterion', models.TextField(blank=True, db_default='', default='')),
                ('price_fixing_date', models.DateField(blank=True, null=True)),
                ('yield_basis', models.CharField(choices=[('industrial', 'Industrial yield of the partita'), ('lab', 'Laboratory yield')], db_default='industrial', default='industrial', max_length=12)),
                ('conventional_yield_percent', models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
                ('payment_terms_days', models.PositiveSmallIntegerField(blank=True, null=True)),
                ('payment_terms', models.TextField(blank=True, db_default='', default='')),
                ('delivery_terms', models.TextField(blank=True, db_default='', default='')),
                ('signed_on', models.DateField(blank=True, null=True)),
                ('derogation_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'ordering': ['-start_date', '-id'],
            },
        ),
        migrations.CreateModel(
            name='PurchaseContractPrice',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('valid_from', models.DateField()),
                ('kind', models.CharField(choices=[('base', 'Base price'), ('premium', 'Contractual premium')], db_default='base', default='base', max_length=8)),
                ('category', models.CharField(blank=True, db_default='', default='', max_length=16)),
                ('premium', models.CharField(blank=True, choices=[('', 'Not a premium'), ('organic', 'Organic'), ('certified', 'DOP/IGP'), ('cultivar', 'Cultivar')], db_default='', default='', max_length=12)),
                ('unit_price', models.DecimalField(decimal_places=4, max_digits=10)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['contract', '-valid_from', 'kind', 'category', 'premium', 'id'],
            },
        ),
        migrations.CreateModel(
            name='PurchaseDocument',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('document_type', models.CharField(choices=[('TD01', 'TD01 invoice'), ('TD24', 'TD24 deferred invoice'), ('TD02', 'TD02 advance invoice'), ('TD04', 'TD04 credit note'), ('other', 'Other document')], db_default='TD01', default='TD01', max_length=5)),
                ('number', models.CharField(max_length=40)),
                ('issued_on', models.DateField()),
                ('received_on', models.DateField(blank=True, null=True)),
                ('taxable_amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('vat_amount', models.DecimalField(db_default=Decimal('0'), decimal_places=2, default=Decimal('0'), max_digits=12)),
                ('total_amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('notes', models.TextField(blank=True, db_default='', default='')),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['-issued_on', '-id'],
            },
        ),
        migrations.CreateModel(
            name='PurchaseDocumentLink',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['id'],
            },
        ),
        migrations.RemoveConstraint(
            model_name='deliverynote',
            name='delivery_note_customer_unless_pomace',
        ),
        migrations.RemoveConstraint(
            model_name='supplierpaymentallocation',
            name='supplier_payment_allocation_target',
        ),
        migrations.AddField(
            model_name='einvoiceline',
            name='olive_intake',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='einvoice_lines', to='oilmill.oliveintake'),
        ),
        migrations.AddField(
            model_name='millingbatch',
            name='own_codes',
            field=models.CharField(blank=True, choices=[('', 'Not an own milling'), ('b3', 'B3'), ('b0_b2', 'B0 and B2')], db_default='', default='', max_length=6),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='acknowledged',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='amount_fixed_on',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='analysis',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='olive_intakes', to='oilmill.oilanalysis'),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='confirmation_reason',
            field=models.CharField(blank=True, db_default='', default='', max_length=200),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='oil_kg',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='price_lines',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='price_mode',
            field=models.CharField(blank=True, db_default='', default='', max_length=16),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='sian_key',
            field=models.CharField(blank=True, db_default='', default='', max_length=64),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='warnings',
            field=models.JSONField(blank=True, db_default=[], default=list),
        ),
        migrations.AlterField(
            model_name='deliverynote',
            name='kind',
            field=models.CharField(choices=[('oil_return', 'Oil given back'), ('pomace', 'Pomace'), ('oil_sale', 'Bulk oil sold')], db_default='oil_return', default='oil_return', max_length=12),
        ),
        migrations.AlterField(
            model_name='einvoice',
            name='source',
            field=models.CharField(choices=[('partita', 'Partite (charges)'), ('byproduct_sale', 'By-product sale'), ('free', 'Free lines'), ('credit_note', 'Credit note of an invoice'), ('self_invoice', 'Self-invoice of the molenda (art. 34 c. 6)'), ('bulk_sale', 'Bulk oil sale'), ('purchase', 'Self-invoice of a purchase (art. 34 c. 6)')], db_default='free', default='free', max_length=16),
        ),
        migrations.AlterField(
            model_name='einvoiceline',
            name='kind',
            field=models.CharField(choices=[('charge', 'Charge of a partita'), ('byproduct', 'By-product sold'), ('molenda_oil', 'Oil of the molenda (self-invoice)'), ('stamp_duty', 'Stamp duty charged to the customer'), ('credit', 'Line of a credit note'), ('free', 'Free line'), ('oil_sale', 'Bulk oil sold'), ('olives_purchase', 'Olives bought (self-invoice)'), ('oil_purchase', 'Bulk oil bought (self-invoice)')], db_default='free', default='free', max_length=16),
        ),
        migrations.AddConstraint(
            model_name='deliverynote',
            constraint=models.CheckConstraint(condition=models.Q(('customer__isnull', False), ('kind__in', ['pomace', 'oil_sale']), _connector='OR'), name='delivery_note_customer_unless_pomace'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='buyer',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_oil_purchases', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='campaign',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='bulk_oil_sales', to='oilmill.campaign'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='delivery_note',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_sales', to='oilmill.deliverynote'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='recipient',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_oil_receptions', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='bulkoilsaleline',
            name='analysis',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_sale_lines', to='oilmill.oilanalysis'),
        ),
        migrations.AddField(
            model_name='bulkoilsaleline',
            name='sale',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='lines', to='oilmill.bulkoilsale'),
        ),
        migrations.AddField(
            model_name='bulkoilsaleline',
            name='tank',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='bulk_sale_lines', to='oilmill.storagetank'),
        ),
        migrations.AddField(
            model_name='bulkoilsaleline',
            name='tank_movement',
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_sale_line', to='oilmill.tankmovement'),
        ),
        migrations.AddField(
            model_name='einvoiceline',
            name='bulk_sale_line',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='einvoice_lines', to='oilmill.bulkoilsaleline'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='analysis_file',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchases', to='oilmill.protectedfile'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='campaign',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchases', to='oilmill.campaign'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='from_tank',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='oilmill.storagetank'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='load_movement',
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchase_load', to='oilmill.tankmovement'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='supplier',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='oil_sales_to_mill', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='tank',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchases', to='oilmill.storagetank'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='ticket',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchases', to='oilmill.queueticket'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='unload_movement',
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchase_unload', to='oilmill.tankmovement'),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='einvoiceline',
            name='oil_purchase',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='einvoice_lines', to='oilmill.oilpurchase'),
        ),
        migrations.AddField(
            model_name='supplierpaymentallocation',
            name='oil_purchase',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='allocations', to='oilmill.oilpurchase'),
        ),
        migrations.AddConstraint(
            model_name='supplierpaymentallocation',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('intake__isnull', False), ('oil_purchase__isnull', True)), models.Q(('intake__isnull', True), ('oil_purchase__isnull', False)), _connector='OR'), name='supplier_payment_allocation_target'),
        ),
        migrations.AddConstraint(
            model_name='supplierpaymentallocation',
            constraint=models.UniqueConstraint(condition=models.Q(('oil_purchase__isnull', False)), fields=('payment', 'oil_purchase'), name='uq_supplier_payment_allocation_oil_purchase'),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='campaign',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='purchase_contracts', to='oilmill.campaign'),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='counterparty',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='purchase_contracts', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='cultivar',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='purchase_contracts', to='oilmill.cultivar'),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='signed_file',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='purchase_contracts', to='oilmill.protectedfile'),
        ),
        migrations.AddField(
            model_name='purchasecontract',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='oilpurchase',
            name='contract',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='oil_purchases', to='oilmill.purchasecontract'),
        ),
        migrations.AddField(
            model_name='bulkoilsale',
            name='contract',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bulk_sales', to='oilmill.purchasecontract'),
        ),
        migrations.AddField(
            model_name='oliveintake',
            name='contract',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='intakes', to='oilmill.purchasecontract'),
        ),
        migrations.AddIndex(
            model_name='oliveintake',
            index=models.Index(fields=['sian_key'], name='olive_intake_sian_key'),
        ),
        migrations.AddField(
            model_name='purchasecontractprice',
            name='contract',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='prices', to='oilmill.purchasecontract'),
        ),
        migrations.AddField(
            model_name='purchasecontractprice',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='purchasecontractprice',
            name='cultivar',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='oilmill.cultivar'),
        ),
        migrations.AddField(
            model_name='purchasedocument',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='purchasedocument',
            name='file',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='purchase_documents', to='oilmill.protectedfile'),
        ),
        migrations.AddField(
            model_name='purchasedocument',
            name='supplier',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='purchase_documents', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='purchasedocument',
            name='voided_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='purchasedocumentlink',
            name='document',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='links', to='oilmill.purchasedocument'),
        ),
        migrations.AddField(
            model_name='purchasedocumentlink',
            name='intake',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='document_links', to='oilmill.oliveintake'),
        ),
        migrations.AddField(
            model_name='purchasedocumentlink',
            name='oil_purchase',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='document_links', to='oilmill.oilpurchase'),
        ),
        migrations.AddConstraint(
            model_name='bulkoilsaleline',
            constraint=models.CheckConstraint(condition=models.Q(('kg__gt', 0)), name='bulk_oil_sale_line_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='bulkoilsaleline',
            constraint=models.CheckConstraint(condition=models.Q(('amount__isnull', True), ('amount__gte', 0), _connector='OR'), name='bulk_oil_sale_line_amount_not_negative'),
        ),
        migrations.AddConstraint(
            model_name='bulkoilsaleline',
            constraint=models.CheckConstraint(condition=models.Q(('vat_rate__isnull', True), models.Q(('vat_rate__gte', 0), ('vat_rate__lte', 100)), _connector='OR'), name='bulk_oil_sale_line_vat_rate_range'),
        ),
        migrations.AddIndex(
            model_name='purchasecontract',
            index=models.Index(fields=['counterparty', 'start_date'], name='purchase_contract_party_start'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontract',
            constraint=models.UniqueConstraint(fields=('year', 'number'), name='uq_purchase_contract_number_per_year'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontract',
            constraint=models.CheckConstraint(condition=models.Q(('end_date__gte', models.F('start_date'))), name='purchase_contract_dates'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontract',
            constraint=models.CheckConstraint(condition=models.Q(('max_kg__isnull', True), ('max_kg__gt', 0), _connector='OR'), name='purchase_contract_max_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontract',
            constraint=models.CheckConstraint(condition=models.Q(('expected_kg__isnull', True), ('expected_kg__gt', 0), _connector='OR'), name='purchase_contract_expected_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontract',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='purchase_contract_void_reason'),
        ),
        migrations.AddIndex(
            model_name='oilpurchase',
            index=models.Index(fields=['supplier', 'purchased_at'], name='oil_purchase_supplier_at'),
        ),
        migrations.AddConstraint(
            model_name='oilpurchase',
            constraint=models.CheckConstraint(condition=models.Q(('kg__gt', 0)), name='oil_purchase_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='oilpurchase',
            constraint=models.CheckConstraint(condition=models.Q(('amount__isnull', True), ('amount__gte', 0), _connector='OR'), name='oil_purchase_amount_not_negative'),
        ),
        migrations.AddConstraint(
            model_name='oilpurchase',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('source', 'customer_tank'), _negated=True), ('from_tank__isnull', False), _connector='OR'), name='oil_purchase_customer_tank_source'),
        ),
        migrations.AddConstraint(
            model_name='oilpurchase',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('source', 'customer_milling'), _negated=True), ('ticket__isnull', False), _connector='OR'), name='oil_purchase_customer_milling_ticket'),
        ),
        migrations.AddConstraint(
            model_name='oilpurchase',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='oil_purchase_void_reason'),
        ),
        migrations.AddIndex(
            model_name='bulkoilsale',
            index=models.Index(fields=['buyer', 'delivered_at'], name='bulk_oil_sale_buyer_at'),
        ),
        migrations.AddConstraint(
            model_name='bulkoilsale',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('buyer__isnull', True), ('destination', 'own_site'), ('recipient__isnull', True)), models.Q(models.Q(('destination', 'own_site'), _negated=True), ('buyer__isnull', False)), _connector='OR'), name='bulk_oil_sale_parties'),
        ),
        migrations.AddConstraint(
            model_name='bulkoilsale',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='bulk_oil_sale_void_reason'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontractprice',
            constraint=models.CheckConstraint(condition=models.Q(('unit_price__gte', 0)), name='purchase_contract_price_not_negative'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontractprice',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('kind', 'base'), ('premium', '')), models.Q(('kind', 'premium'), models.Q(('premium', ''), _negated=True), ('category', '')), _connector='OR'), name='purchase_contract_price_kind'),
        ),
        migrations.AddConstraint(
            model_name='purchasecontractprice',
            constraint=models.CheckConstraint(condition=models.Q(('cultivar__isnull', True), ('premium', 'cultivar'), _connector='OR'), name='purchase_contract_price_cultivar'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocument',
            constraint=models.UniqueConstraint(condition=models.Q(('voided_at__isnull', True)), fields=('supplier', 'number', 'issued_on'), name='uq_purchase_document_active'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocument',
            constraint=models.CheckConstraint(condition=models.Q(('taxable_amount__gte', 0), ('total_amount__gt', 0), ('vat_amount__gte', 0)), name='purchase_document_amounts'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocument',
            constraint=models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='purchase_document_void_reason'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocumentlink',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('intake__isnull', False), ('oil_purchase__isnull', True)), models.Q(('intake__isnull', True), ('oil_purchase__isnull', False)), _connector='OR'), name='purchase_document_link_target'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocumentlink',
            constraint=models.UniqueConstraint(condition=models.Q(('intake__isnull', False)), fields=('document', 'intake'), name='uq_purchase_document_link_intake'),
        ),
        migrations.AddConstraint(
            model_name='purchasedocumentlink',
            constraint=models.UniqueConstraint(condition=models.Q(('oil_purchase__isnull', False)), fields=('document', 'oil_purchase'), name='uq_purchase_document_link_oil_purchase'),
        ),
        # last: on the way back it runs first
        migrations.RunPython(migrations.RunPython.noop, refuse_whp_data),
    ]
