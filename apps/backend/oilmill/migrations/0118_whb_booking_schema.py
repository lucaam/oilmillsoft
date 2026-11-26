"""Wave H, WH-B (schema; docs/specs/parere-ondata-h.md §3.2-§3.3), the online booking of the milling:

- ``PrivacyNotice`` (the versioned information read before a booking, no text seeded);
- ``BookingCalendar`` (one per processing line: weekly hours, slot length, kg limits, validity),
  ``BookingClosure`` (of a calendar, or of every line), ``BookingSlot`` (the row the capacity is
  locked on, unique per line and start);
- ``Booking`` (short code, SHA-256 of the management token, state, kg, provenance, destination of
  the oil, contact and its HMACs, privacy notice read, customer linked at the check-in) and
  ``BookingVerification`` (the hash of the contact's code, attempts, expiry);
- ``QueueTicket.booking`` (OneToOne, null): the booking a partita comes from;
- ``CustomerNotification.ticket`` nullable and ``CustomerNotification.booking``, with
  ``customer_notification_ticket_or_booking`` (exactly one of the two).

Every new column is nullable or has a ``db_default``; the existing notices keep their partita.

Reverse: refused (``refuse_booking_data``, with a message) while a notice of a booking exists, since
``CustomerNotification.ticket`` becomes NOT NULL again and those notices have no partita; otherwise
the booking tables and columns are dropped (the bookings with them).
"""

import django.core.validators
import django.db.models.deletion
import django.db.models.functions.datetime
import django.utils.timezone
from decimal import Decimal
from django.conf import settings
from django.db import migrations, models


def refuse_booking_data(apps, schema_editor):
    """The way back of 0118: refused while notices of a booking exist (no partita to keep them)."""
    notices = apps.get_model("oilmill", "CustomerNotification").objects.filter(ticket__isnull=True).count()
    if notices:
        raise RuntimeError(
            f"La migrazione 0118 non si annulla: esistono {notices} avvisi di prenotazioni (senza partita). "
            "Lo schema precedente richiede la partita di ogni avviso: eliminali prima di tornare indietro."
        )


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0112_h0_seed_thresholds_references'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='BookingCalendar',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('is_active', models.BooleanField(db_default=True, default=True)),
                ('slot_minutes', models.PositiveSmallIntegerField(db_default=60, default=60, validators=[django.core.validators.MinValueValidator(15), django.core.validators.MaxValueValidator(480)])),
                ('weekly_hours', models.JSONField(blank=True, default=dict)),
                ('min_kg', models.DecimalField(blank=True, decimal_places=3, max_digits=10, null=True)),
                ('max_kg', models.DecimalField(blank=True, decimal_places=3, max_digits=10, null=True)),
                ('valid_from', models.DateField(blank=True, null=True)),
                ('valid_to', models.DateField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'ordering': ['line__code', 'id'],
            },
        ),
        migrations.CreateModel(
            name='BookingClosure',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('starts_at', models.DateTimeField()),
                ('ends_at', models.DateTimeField()),
                ('reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['starts_at', 'id'],
            },
        ),
        migrations.CreateModel(
            name='BookingSlot',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('starts_at', models.DateTimeField()),
                ('ends_at', models.DateTimeField()),
                ('capacity_kg', models.DecimalField(db_default=Decimal('0'), decimal_places=3, default=Decimal('0'), max_digits=10)),
                ('confirmed_kg', models.DecimalField(db_default=Decimal('0'), decimal_places=3, default=Decimal('0'), max_digits=10)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['starts_at', 'line_id'],
            },
        ),
        migrations.CreateModel(
            name='BookingVerification',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('channel', models.CharField(choices=[('email', 'Email'), ('sms', 'SMS')], max_length=8)),
                ('code_hash', models.CharField(blank=True, db_default='', default='', max_length=128)),
                ('issued_at', models.DateTimeField(blank=True, null=True)),
                ('expires_at', models.DateTimeField(blank=True, null=True)),
                ('attempts', models.PositiveSmallIntegerField(db_default=0, default=0)),
                ('verified_at', models.DateTimeField(blank=True, null=True)),
                ('locked_at', models.DateTimeField(blank=True, null=True)),
                ('superseded_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['-created_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='PrivacyNotice',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('purpose', models.CharField(choices=[('booking', 'Online booking')], db_default='booking', default='booking', max_length=16)),
                ('version', models.PositiveIntegerField()),
                ('title', models.CharField(max_length=150)),
                ('body_it', models.TextField()),
                ('body_en', models.TextField(blank=True, db_default='', default='')),
                ('published_at', models.DateTimeField(db_default=django.db.models.functions.datetime.Now(), default=django.utils.timezone.now)),
            ],
            options={
                'ordering': ['purpose', '-version'],
            },
        ),
        migrations.AlterField(
            model_name='customernotification',
            name='ticket',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='notifications', to='oilmill.queueticket'),
        ),
        migrations.CreateModel(
            name='Booking',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.CharField(max_length=8, unique=True)),
                ('token_hash', models.CharField(blank=True, max_length=64, null=True, unique=True)),
                ('status', models.CharField(choices=[('pending_verification', 'Pending verification'), ('confirmed', 'Confirmed'), ('cancelled_by_customer', 'Cancelled by the customer'), ('cancelled_by_mill', 'Cancelled by the mill'), ('no_show', 'No-show'), ('checked_in', 'Checked in'), ('converted', 'Converted into a partita')], default='pending_verification', max_length=24)),
                ('source', models.CharField(choices=[('public', 'Public page'), ('office', 'Office')], max_length=8)),
                ('confirmation_mode', models.CharField(choices=[('verify_contact', 'Code sent to the contact'), ('manual', 'Confirmed by the office'), ('auto', 'Automatic')], max_length=16)),
                ('estimated_kg', models.DecimalField(decimal_places=3, max_digits=10)),
                ('is_organic', models.BooleanField(db_default=False, default=False)),
                ('certification', models.CharField(blank=True, choices=[('dop', 'DOP'), ('igp', 'IGP')], db_default='', default='', max_length=3)),
                ('oil_destination', models.CharField(blank=True, choices=[('', 'Not said'), ('self_use', 'Self use'), ('sale', 'Sale')], db_default='', default='', max_length=10)),
                ('contact_name', models.CharField(blank=True, db_default='', default='', max_length=120)),
                ('contact_phone', models.CharField(blank=True, db_default='', default='', max_length=20)),
                ('contact_email', models.EmailField(blank=True, db_default='', default='', max_length=254)),
                ('phone_hmac', models.CharField(blank=True, db_default='', db_index=True, default='', max_length=64)),
                ('email_hmac', models.CharField(blank=True, db_default='', db_index=True, default='', max_length=64)),
                ('language', models.CharField(choices=[('it', 'Italiano'), ('en', 'English')], db_default='it', default='it', max_length=2)),
                ('privacy_acknowledged_at', models.DateTimeField(blank=True, null=True)),
                ('confirmed_at', models.DateTimeField(blank=True, null=True)),
                ('overbooked_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('cancelled_at', models.DateTimeField(blank=True, null=True)),
                ('cancel_reason', models.CharField(blank=True, db_default='', default='', max_length=200)),
                ('checked_in_at', models.DateTimeField(blank=True, null=True)),
                ('converted_at', models.DateTimeField(blank=True, null=True)),
                ('no_show_at', models.DateTimeField(blank=True, null=True)),
                ('anonymized_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('cancelled_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('checked_in_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('confirmed_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('customer', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bookings', to='oilmill.customer')),
            ],
            options={
                'ordering': ['slot__starts_at', 'id'],
            },
        ),
        migrations.AddField(
            model_name='customernotification',
            name='booking',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='notifications', to='oilmill.booking'),
        ),
        migrations.AddField(
            model_name='queueticket',
            name='booking',
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='queue_ticket', to='oilmill.booking'),
        ),
        migrations.AddConstraint(
            model_name='customernotification',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('booking__isnull', True), ('ticket__isnull', False)), models.Q(('booking__isnull', False), ('ticket__isnull', True)), _connector='OR'), name='customer_notification_ticket_or_booking'),
        ),
        migrations.AddField(
            model_name='bookingcalendar',
            name='line',
            field=models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='booking_calendar', to='oilmill.processingline'),
        ),
        migrations.AddField(
            model_name='bookingclosure',
            name='calendar',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='closures', to='oilmill.bookingcalendar'),
        ),
        migrations.AddField(
            model_name='bookingclosure',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='bookingslot',
            name='calendar',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='slots', to='oilmill.bookingcalendar'),
        ),
        migrations.AddField(
            model_name='bookingslot',
            name='line',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='booking_slots', to='oilmill.processingline'),
        ),
        migrations.AddField(
            model_name='booking',
            name='slot',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='bookings', to='oilmill.bookingslot'),
        ),
        migrations.AddField(
            model_name='bookingverification',
            name='booking',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='verifications', to='oilmill.booking'),
        ),
        migrations.AddField(
            model_name='privacynotice',
            name='published_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='booking',
            name='privacy_notice',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='bookings', to='oilmill.privacynotice'),
        ),
        migrations.AddConstraint(
            model_name='bookingcalendar',
            constraint=models.CheckConstraint(condition=models.Q(('slot_minutes__gte', 15), ('slot_minutes__lte', 480)), name='booking_calendar_slot_minutes'),
        ),
        migrations.AddConstraint(
            model_name='bookingcalendar',
            constraint=models.CheckConstraint(condition=models.Q(('min_kg__isnull', True), ('min_kg__gt', 0), _connector='OR'), name='booking_calendar_min_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='bookingcalendar',
            constraint=models.CheckConstraint(condition=models.Q(('max_kg__isnull', True), ('min_kg__isnull', True), ('max_kg__gte', models.F('min_kg')), _connector='OR'), name='booking_calendar_kg_range'),
        ),
        migrations.AddConstraint(
            model_name='bookingcalendar',
            constraint=models.CheckConstraint(condition=models.Q(('valid_to__isnull', True), ('valid_from__isnull', True), ('valid_to__gte', models.F('valid_from')), _connector='OR'), name='booking_calendar_validity'),
        ),
        migrations.AddConstraint(
            model_name='bookingclosure',
            constraint=models.CheckConstraint(condition=models.Q(('ends_at__gt', models.F('starts_at'))), name='booking_closure_period'),
        ),
        migrations.AddConstraint(
            model_name='bookingslot',
            constraint=models.UniqueConstraint(fields=('line', 'starts_at'), name='uq_booking_slot_line_start'),
        ),
        migrations.AddConstraint(
            model_name='bookingslot',
            constraint=models.CheckConstraint(condition=models.Q(('ends_at__gt', models.F('starts_at'))), name='booking_slot_period'),
        ),
        migrations.AddConstraint(
            model_name='bookingslot',
            constraint=models.CheckConstraint(condition=models.Q(('capacity_kg__gte', 0), ('confirmed_kg__gte', 0)), name='booking_slot_kg_not_negative'),
        ),
        migrations.AddConstraint(
            model_name='privacynotice',
            constraint=models.UniqueConstraint(fields=('purpose', 'version'), name='uq_privacy_notice_version'),
        ),
        migrations.AddConstraint(
            model_name='privacynotice',
            constraint=models.CheckConstraint(condition=models.Q(('version__gte', 1)), name='privacy_notice_version_positive'),
        ),
        migrations.AddIndex(
            model_name='booking',
            index=models.Index(fields=['status', 'slot'], name='booking_status_slot'),
        ),
        migrations.AddConstraint(
            model_name='booking',
            constraint=models.CheckConstraint(condition=models.Q(('estimated_kg__gt', 0)), name='booking_estimated_kg_positive'),
        ),
        migrations.AddConstraint(
            model_name='booking',
            constraint=models.CheckConstraint(condition=models.Q(('source', 'office'), models.Q(('privacy_acknowledged_at__isnull', False), ('privacy_notice__isnull', False)), _connector='OR'), name='booking_public_privacy_notice'),
        ),
        migrations.AddConstraint(
            model_name='booking',
            constraint=models.CheckConstraint(condition=models.Q(models.Q(('status', 'cancelled_by_mill'), _negated=True), models.Q(('cancel_reason', ''), _negated=True), _connector='OR'), name='booking_mill_cancel_reason'),
        ),
        migrations.RunPython(migrations.RunPython.noop, refuse_booking_data),
    ]
