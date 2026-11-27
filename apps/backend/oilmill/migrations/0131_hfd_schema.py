"""Domain fix of wave H (schema; the esperto-frantoio's review of wave H, docs/specs/parere-ondata-h.md):

- B-1: ``SianOperationCode.unit`` takes ``kg_or_l`` ("kg with the tank, or L with the lot", guida v6
  p. 61 and §8.17 p. 88), 8 characters (the codes are reseeded by 0133);
- A-2: ``DopCertification``, the C9 of the mill's DOP/IGP oil in a tank (guida v6 §8.11.5 p. 70,
  §11.2 pp. 104-108), and the document type ``certificate`` of its line;
- A-4: ``ProductArticle.organic_logo`` (the EU organic logo, Reg. UE 2018/848 artt. 32-33) in the
  protected archive, kind ``label_asset``;
- A-5: the maximum values at the TMC of a lot (``BottlingRun.tmc_max_*``, Reg. UE 2022/2104 art. 10
  lett. d);
- M-2: the counterparty and its transport document of a wholesale return
  (``FinishedGoodsMovement.counterparty``, ``document_number``, ``document_date``);
- M-5: ``AdminPolicy.bulk_sale_unclassified`` keeps ``block`` only (the data in 0132);
- M-7: ``AdminPolicy.label_quantity_min_digit_mm``, the configurable height of the figures of the
  nominal quantity (a warning).

Every new column is nullable or has a ``db_default``; the choices are state only. Reversible (0133's
reverse brings the units back to 4 characters first).
"""

import django.core.validators
import django.db.models.deletion
from decimal import Decimal
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0130_whp_fix_payment_allocation_bulk_sale'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='adminpolicy',
            name='label_quantity_min_digit_mm',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=4, null=True, validators=[django.core.validators.MinValueValidator(Decimal('0.50')), django.core.validators.MaxValueValidator(Decimal('20.00'))]),
        ),
        migrations.AddField(
            model_name='bottlingrun',
            name='tmc_max_acidity',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='bottlingrun',
            name='tmc_max_k232',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='bottlingrun',
            name='tmc_max_k270',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='bottlingrun',
            name='tmc_max_peroxides',
            field=models.DecimalField(blank=True, decimal_places=1, max_digits=5, null=True),
        ),
        migrations.AddField(
            model_name='bottlingrun',
            name='tmc_max_waxes',
            field=models.DecimalField(blank=True, decimal_places=0, max_digits=6, null=True),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='counterparty',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='finished_goods_returns', to='oilmill.customer'),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='document_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='finishedgoodsmovement',
            name='document_number',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
        migrations.AddField(
            model_name='productarticle',
            name='organic_logo',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='oilmill.protectedfile'),
        ),
        migrations.AlterField(
            model_name='adminpolicy',
            name='bulk_sale_unclassified',
            field=models.CharField(choices=[('block', 'Block')], db_default='block', default='block', max_length=8),
        ),
        migrations.AlterField(
            model_name='protectedfile',
            name='kind',
            field=models.CharField(choices=[('quality_certificate', 'Quality certificate'), ('einvoice_xml', 'E-invoice XML'), ('sdi_receipt', 'SdI receipt'), ('technical_report', 'Technical report'), ('fir', 'Waste identification form'), ('inventory_report', 'Inventory report'), ('haccp_attachment', 'HACCP attachment'), ('compliance_document', 'Compliance document'), ('contract', 'Signed contract'), ('member_document', 'Member document'), ('purchase_document', 'Purchase document'), ('label_asset', 'Label image'), ('other', 'Other')], max_length=24),
        ),
        migrations.AlterField(
            model_name='sianoperation',
            name='document_type',
            field=models.CharField(blank=True, choices=[('', 'Not set'), ('ddt', 'Delivery note of the mill'), ('customer_ddt', 'Delivery note of the customer'), ('invoice', 'Invoice'), ('commercial', 'Commercial document'), ('none', 'None'), ('see_notes', 'See the notes'), ('lab_report', 'Laboratory test report'), ('fir', 'Waste identification form (FIR)'), ('receipt', 'Weighing or purchase receipt of the mill'), ('certificate', 'Certificate of the control body')], db_default='', default='', max_length=12),
        ),
        migrations.AlterField(
            model_name='sianoperationcode',
            name='unit',
            field=models.CharField(choices=[('kg', 'kg'), ('l', 'L'), ('kg_l', 'kg and L'), ('kg_or_l', 'kg with the tank, or L with the lot')], max_length=8),
        ),
        migrations.CreateModel(
            name='DopCertification',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('certified_at', models.DateTimeField()),
                ('kg', models.DecimalField(decimal_places=2, max_digits=10)),
                ('certification', models.CharField(max_length=3)),
                ('certification_name', models.CharField(max_length=120)),
                ('certificate_number', models.CharField(max_length=40)),
                ('certificate_date', models.DateField()),
                ('certifying_body', models.CharField(max_length=120)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('voided_at', models.DateTimeField(blank=True, null=True)),
                ('void_reason', models.CharField(blank=True, db_default='', default='', max_length=300)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('tank', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='dop_certifications', to='oilmill.storagetank')),
                ('voided_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-certified_at', '-id'],
                'indexes': [models.Index(fields=['tank', 'certified_at'], name='dop_certification_tank_at')],
                'constraints': [models.CheckConstraint(condition=models.Q(('kg__gt', 0)), name='dop_certification_kg_positive'), models.CheckConstraint(condition=models.Q(('certification__in', ['dop', 'igp'])), name='dop_certification_kind'), models.CheckConstraint(condition=models.Q(models.Q(('certificate_number', ''), _negated=True), models.Q(('certifying_body', ''), _negated=True)), name='dop_certification_certificate'), models.CheckConstraint(condition=models.Q(('voided_at__isnull', True), models.Q(('void_reason', ''), _negated=True), _connector='OR'), name='dop_certification_void_reason')],
            },
        ),
    ]
