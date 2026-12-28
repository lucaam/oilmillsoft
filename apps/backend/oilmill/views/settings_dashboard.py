from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.contrib.auth import get_user_model
from django.db import models as django_models
from django.db import transaction
from django.db.models import Count, Sum
from django.db.utils import OperationalError, ProgrammingError
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from ..device_auth import DeviceTokenAuthentication, device_scope
from ..errors import DomainError
from ..models import (
    AppConfiguration,
    Campaign,
    Customer,
    DeviceToken,
    MillingBatch,
    QueueTicket,
    ScaleConfiguration,
    StorageTank,
    UserProfile,
    Weighing,
    WeighingConfiguration,
)
from ..permissions import ADMINS, INTAKE, QUEUE_OPERATORS, STAFF, has_role, public_read, roles_required
from ..public_payloads import decimal_text, public_absolute_url
from ..serializers import (
    AppConfigurationSerializer,
    ScaleConfigurationSerializer,
    WeighingConfigurationSerializer,
)
from ..services import analytics
from ..services.audit import record as audit
from ..services.common import start_of, text
from ..services.insights import build_operations_insights
from ..services.pricing import PRICE_STEP
from ..services.sso import sso_active

User = get_user_model()
from .common import (
    _get_or_create_profile,
    _has_any_role,
    _role_forbidden,
    error_response,
)

# Dashboard quantities like their columns: kg 3 decimals (Weighing.net_kg), litres 2
# (MillingBatch.oil_liters, TankMovement.liters, StorageTank.capacity_liters), fill 1.
_DASHBOARD_KG = Decimal("0.001")
_DASHBOARD_LITERS = Decimal("0.01")
_DASHBOARD_PERCENT = Decimal("0.1")


def _dashboard_decimal(value, quantum):
    """A decimal string quantized HALF_UP ("499.750"); None stays None (no data)."""
    if value is None:
        return None
    return str(Decimal(value).quantize(quantum, rounding=ROUND_HALF_UP))


ACTIVE_STATUSES = (QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED, QueueTicket.STATUS_QUEUED,
                   QueueTicket.STATUS_MILLING)
DONE_STATUSES = (QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)


def _campaign_from(request):
    """The campaign of ``?campaign=`` (an id or a label such as ``2025/26``), else the current one."""
    raw = (request.query_params.get("campaign") or "").strip()
    if not raw:
        return Campaign.current()
    campaign = Campaign.objects.filter(**({"pk": int(raw)} if raw.isdigit() else {"label": raw})).first()
    if campaign is None:
        raise DomainError(404, "not_found", "Campagna non trovata.", field="campaign")
    return campaign


def _campaign_ref(campaign):
    return {"id": campaign.id, "label": campaign.label, "start_date": campaign.start_date.isoformat(),
            "end_date": campaign.end_date.isoformat(), "is_current": campaign.is_current}


def _campaign_totals(campaign):
    """``(totals, done)``: what the campaign weighed (validated weighings by their day) and milled (by the
    completion day, as the campaign statistics), oil in kg first; ``done``: its completed and collected partite."""
    start, end = start_of(campaign.start_date), start_of(campaign.end_date + timedelta(days=1))
    weighed = Weighing.objects.filter(is_validated=True, occurred_at__gte=start, occurred_at__lt=end).aggregate(
        count=Count("id"), customers=Count("customer", distinct=True))
    milled = MillingBatch.objects.filter(completed_at__gte=start, completed_at__lt=end).aggregate(
        kg=Sum("oil_kg"), liters=Sum("oil_liters"),
        own_kg=Sum("oil_kg", filter=django_models.Q(ticket__account=QueueTicket.ACCOUNT_OWN)))
    done = dict(
        QueueTicket.objects.filter(status__in=DONE_STATUSES, batch__completed_at__gte=start, batch__completed_at__lt=end)
        .values("status").annotate(count=Count("id")).values_list("status", "count")
    )
    kg, own_kg = milled["kg"] or Decimal("0"), milled["own_kg"] or Decimal("0")
    return {
        "weighings": weighed["count"],
        "customers": weighed["customers"],
        "oil_kg_total": text(kg),
        "oil_kg_third_party": text(kg - own_kg),
        "oil_kg_own": text(own_kg),
        "oil_liters_total": text(milled["liters"] or 0),
    }, done


@api_view(["GET"])
@permission_classes([roles_required(*STAFF)])  # the predictions carry customer names
def dashboard_summary(request):
    """The office's dashboard of a SIAN campaign (``?campaign=``, default the current one); the active
    states of the queue are those of now. Quantities are decimal strings quantized like their columns."""
    campaign = _campaign_from(request)
    today = timezone.localdate()

    # ─── period parameter ─────────────────────────────────────────
    period = request.query_params.get("period", "week")   # day | week | month
    if period == "day":
        period_days = 1
        bucket_fmt  = "%H:%M"      # hourly label
    elif period == "month":
        period_days = 30
        bucket_fmt  = "%d/%m"
    else:   # week default
        period_days = 7
        bucket_fmt  = "%d/%m"

    period_start = today - timedelta(days=period_days - 1)

    # ─── daily weights in chosen period ───────────────────────────
    weighings_window = Weighing.objects.filter(occurred_at__date__gte=period_start, is_validated=True)
    period_weights   = []

    if period == "day":
        for h in range(24):
            total_kg = (
                weighings_window
                .filter(occurred_at__date=today, occurred_at__hour=h)
                .aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
            )
            period_weights.append({
                "date":  f"{today.isoformat()}T{h:02d}:00",
                "label": f"{h:02d}:00",
                "kg":    _dashboard_decimal(total_kg, _DASHBOARD_KG),
            })
    else:
        # same definition as the revenue page and the statistics (services.analytics)
        by_day = analytics.kg_by_day(period_start, today)
        for offset in range(period_days):
            day = today - timedelta(days=period_days - 1 - offset)
            period_weights.append({
                "date":  day.isoformat(),
                "label": day.strftime(bucket_fmt),
                "kg":    _dashboard_decimal(by_day.get(day, Decimal("0")), _DASHBOARD_KG),
            })

    # ─── totals for the period ────────────────────────────────────
    period_totals = weighings_window.aggregate(
        total_kg=Sum("net_kg"),
        count=django_models.Count("id"),
        max_kg=django_models.Max("net_kg"),
        min_kg=django_models.Min("net_kg"),
    )

    # ─── queue counts: the active states now, the done ones of the campaign ──
    campaign_totals, done = _campaign_totals(campaign)
    queue_counts = dict(
        QueueTicket.objects.filter(status__in=ACTIVE_STATUSES).values("status").annotate(count=Count("id"))
        .values_list("status", "count")
    )
    queue_counts.update(done)

    # ─── tanks ────────────────────────────────────────────────────
    tanks = StorageTank.objects.prefetch_related("movements").all()
    tank_liters = [(tank, Decimal(tank.current_liters or 0)) for tank in tanks]
    oil_by_tank = [
        {
            "tank":             tank.name,
            "code":             tank.code,
            "liters":           _dashboard_decimal(liters, _DASHBOARD_LITERS),
            "capacity_liters":  _dashboard_decimal(tank.capacity_liters, _DASHBOARD_LITERS),
            "fill_percentage":  _dashboard_decimal(tank.fill_percentage or 0, _DASHBOARD_PERCENT),
            "status":           tank.status,
        }
        for tank, liters in tank_liters
    ]

    oil_in_tanks_total = sum((liters for _tank, liters in tank_liters), Decimal("0"))
    olive_kg_today = Weighing.objects.filter(occurred_at__date=today, is_validated=True).aggregate(total=Sum("net_kg"))["total"]
    operations = build_operations_insights()
    previous = Campaign.objects.filter(start_date__lt=campaign.start_date).order_by("-start_date").first()

    return Response({
        "period": period,
        "campaign": _campaign_ref(campaign),
        "previous_campaign": {"id": previous.id, "label": previous.label} if previous else None,
        "devices": device_status(),
        "totals": {
            **campaign_totals,
            "customers_total":   Customer.objects.count(),
            "queued_tickets":    queue_counts.get(QueueTicket.STATUS_QUEUED, 0),
            "olive_kg_today":    _dashboard_decimal(olive_kg_today or 0, _DASHBOARD_KG),
            "storage_tanks":     StorageTank.objects.count(),
            "active_tanks":      sum(1 for _tank, liters in tank_liters if liters > 0),
            "oil_in_tanks_total": _dashboard_decimal(oil_in_tanks_total, _DASHBOARD_LITERS),
        },
        "period_stats": {
            "total_kg":  _dashboard_decimal(period_totals["total_kg"] or 0, _DASHBOARD_KG),
            "count":     period_totals["count"] or 0,
            "max_kg":    _dashboard_decimal(period_totals["max_kg"], _DASHBOARD_KG),
            "min_kg":    _dashboard_decimal(period_totals["min_kg"], _DASHBOARD_KG),
        },
        "operations": operations,
        "charts": {
            "period_weights": period_weights,
            # legacy key kept for backwards compat
            "daily_weights":  period_weights,
            "queue_by_status": [
                {"status": status_code, "label": label, "count": queue_counts.get(status_code, 0)}
                for status_code, label in QueueTicket.STATUS_CHOICES
            ],
            "oil_by_tank": oil_by_tank,
        },
    })


@api_view(["GET"])
@permission_classes([roles_required(*QUEUE_OPERATORS)])  # the predictions carry customer names
def operations_insights(request):
    try:
        data = build_operations_insights()
    except (ProgrammingError, OperationalError):
        # Database schema not ready (fresh instance without migrations)
        # Return an empty but valid insights payload to avoid 500 errors.
        return Response({
            "kpis": {},
            "queue_snapshot": {"queued": 0, "milling": 0, "milling_capacity": 0, "free_milling_slots": 0, "predicted_next_start_in_minutes": 0},
            "predictions": [],
            "charts": {"period_weights": [], "period_milling": [], "period_oil": []},
        })
    return Response(data)


MAX_RANGE_DAYS = 366


def _revenue_range(params):
    """(date_from, date_to) from ISO dates (default: today, local), or an error Response."""
    from datetime import date as _date

    today = timezone.localdate()  # Europe/Rome "today", not the UTC date
    try:
        date_from = _date.fromisoformat(params.get("date_from")) if params.get("date_from") else today
        date_to = _date.fromisoformat(params.get("date_to")) if params.get("date_to") else date_from
    except (TypeError, ValueError):
        return None, error_response("Le date sono nel formato AAAA-MM-GG.", "invalid_date")
    if date_to < date_from or (date_to - date_from).days >= MAX_RANGE_DAYS:
        return None, error_response("L'intervallo di date va dalla prima all'ultima e dura al massimo un anno.", "invalid_range")
    return (date_from, date_to), None


@api_view(["GET"])
@permission_classes([roles_required(*STAFF)])  # revenue: superuser, admin, office
def todays_customer_charges(request):
    """Revenue per customer over a date range (default today): validated weighings only."""
    date_range, error = _revenue_range(request.query_params)
    if error:
        return error
    rows = analytics.revenue_by_customer(*date_range)
    return Response({
        "date": date_range[0].isoformat(),  # former field: the first day
        "date_from": date_range[0].isoformat(),
        "date_to": date_range[1].isoformat(),
        "customers": rows,
        "totals": analytics.totals(rows),
    })


class TodaysCustomerChargeDetailView(APIView):
    # Repricing changes validated (billed) weighings: administrators only, each line audited
    # (services.analytics.reprice → services.weighings.edit).
    permission_classes = [roles_required(*ADMINS)]

    def patch(self, request, customer_id):
        # 4 decimals like Weighing.applied_price_per_kg (F3: 13.50 €/q.le = 0.1350 €/kg)
        try:
            price_per_kg = Decimal(str(request.data.get("price_per_kg"))).quantize(PRICE_STEP, rounding=ROUND_HALF_UP)
        except (TypeError, ValueError, ArithmeticError):
            return error_response("Il prezzo al kg non è un numero.", "invalid_price", field="price_per_kg")
        if not price_per_kg.is_finite() or price_per_kg < 0 or price_per_kg > Decimal("999999.9999"):
            return error_response("Il prezzo al kg è fuori intervallo.", "invalid_price", field="price_per_kg")
        date_range, error = _revenue_range(request.data)
        if error:
            return error
        if not Customer.objects.filter(id=customer_id).exists():
            return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND)
        # a LifecycleError is 409 charges_closed (+ weighing_ids, queue_ticket_ids): nothing repriced
        ids = analytics.reprice(customer_id, price_per_kg, *date_range, actor=request.user)
        if not ids:
            return error_response("Nessuna pesata validata per questo cliente nel periodo.", "no_weighings", status.HTTP_404_NOT_FOUND)
        row = next(row for row in analytics.revenue_by_customer(*date_range) if row["customer_id"] == customer_id)
        return Response(row)


class WeighingSettingsView(APIView):
    """Crate tare and weight limit. Read: the intake roles (the forklift needs the crate tare
    for the manual-weighing preview; it used hardcoded 5.5 kg / 150 kg after a 403). Write:
    administrators only, like the operational section of the settings page (UI capability
    ``settings.operational``): the office could save them while the page hid them."""

    permission_classes = [roles_required(*ADMINS, read=INTAKE)]

    def get(self, request):
        config = WeighingConfiguration.get_current()
        return Response(WeighingConfigurationSerializer(config).data)

    def patch(self, request):
        config = WeighingConfiguration.get_current()
        serializer = WeighingConfigurationSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        before = {field: str(getattr(config, field)) for field in serializer.validated_data}
        with transaction.atomic():
            serializer.save()
            after = {field: str(getattr(config, field)) for field in before}
            changed = sorted(field for field in before if before[field] != after[field])
            if changed:
                audit("settings.weighing_changed", {"fields": changed}, actor=request.user, target=config,
                      before={field: before[field] for field in changed}, after={field: after[field] for field in changed})
        return Response(serializer.data)


class AppSettingsView(APIView):
    # Public GET (branding for the login page and the TV), writes for administrators;
    # SSO/notification secrets additionally need a superuser (checked per field below).
    permission_classes = [public_read(*ADMINS)]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def _require_settings_admin(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN):
            return _role_forbidden("Solo gli amministratori possono gestire le impostazioni operative.")
        return None

    def _require_superuser(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
            return _role_forbidden("Solo i superuser possono gestire le impostazioni SSO/OAuth o di amministrazione avanzata.")
        return None

    def get(self, request):
        config = AppConfiguration.get_current()
        if request.user.is_authenticated:
            profile = _get_or_create_profile(request.user)
            if profile.role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}:
                return Response(AppConfigurationSerializer(config, context={"request": request}).data)
            if profile.role == UserProfile.ROLE_OFFICE:
                # the secrets are write-only in the serializer already
                return Response(AppConfigurationSerializer(config, context={"request": request}).data)
        public_data = {
            "mill_name": config.mill_name,
            "mill_logo_url": public_absolute_url(request, config.mill_logo.url) if config.mill_logo else "",
            "brand_colors": config.brand_colors(),
            "oidc_enabled": sso_active(config),  # the kill switch wins over the stored flag
            "public_queue_carousel_enabled": config.public_queue_carousel_enabled,
            "public_queue_max_cards_per_page": config.public_queue_max_cards_per_page,
            "public_queue_carousel_seconds": config.public_queue_carousel_seconds,
        }
        if has_role(request.user, *QUEUE_OPERATORS):
            # the tablet converts and checks the oil it records: mill parameters, no personal data
            public_data["oil_density_kg_per_l"] = decimal_text(config.oil_density_kg_per_l, Decimal("0.0001"))
            public_data["expected_yield_percent"] = (
                None if config.expected_yield_percent is None else decimal_text(config.expected_yield_percent, Decimal("0.01"))
            )
        return Response(public_data)

    def patch(self, request):
        # Every SSO setting (provider, roles, the "SSO only" policy) and every notification
        # channel setting is for superusers: they decide who logs in and with which role.
        if any(str(field).startswith(("oidc_", "notification_")) for field in request.data):
            err = self._require_superuser(request)
            if err:
                return err
        else:
            err = self._require_settings_admin(request)
            if err:
                return err

        config = AppConfiguration.get_current()
        clear_logo_raw = request.data.get("clear_mill_logo")
        clear_mill_logo = False
        if clear_logo_raw is not None:
            clear_mill_logo = str(clear_logo_raw).strip().lower() in {"1", "true", "yes", "on"}

        payload = request.data.copy() if hasattr(request.data, "copy") else dict(request.data)
        if hasattr(payload, "pop"):
            payload.pop("clear_mill_logo", None)

        serializer = AppConfigurationSerializer(config, data=payload, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        # what the PATCH changes, by name: the audit never keeps a value (legal data, addresses, secrets)
        before = {field: getattr(config, field, None) for field in serializer.validated_data}
        with transaction.atomic():
            serializer.save()
            changed = sorted(field for field, value in before.items() if getattr(config, field, None) != value)
            if clear_mill_logo and config.mill_logo:
                config.mill_logo.delete(save=False)
                config.mill_logo = None
                config.save(update_fields=["mill_logo", "updated_at"])
                changed = sorted({*changed, "mill_logo"})
            if changed:
                audit("settings.changed", {"fields": changed}, actor=request.user, target=config)

        return Response(AppConfigurationSerializer(config, context={"request": request}).data)


class ScaleConfigurationView(APIView):
    """Configuration of the scale reader.

    GET: superusers, or the scale reader itself with its device token (scope
    "scale_config"); it used to be open to anyone on the network.
    PATCH: superusers only.
    """

    authentication_classes = [DeviceTokenAuthentication, SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, device_scope(DeviceToken.SCOPE_SCALE_CONFIG)]

    def _require_superuser(self, request):
        if not request.user.is_authenticated:
            return Response({"detail": "Autenticazione richiesta."}, status=status.HTTP_401_UNAUTHORIZED)
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
            return _role_forbidden("Solo i superuser possono gestire la configurazione bilancia.")
        return None

    def get(self, request):
        if not isinstance(request.auth, DeviceToken):
            err = self._require_superuser(request)
            if err:
                return err
        config = ScaleConfiguration.get_current()
        return Response(ScaleConfigurationSerializer(config).data)

    def patch(self, request):
        if isinstance(request.auth, DeviceToken):
            return _role_forbidden("I dispositivi non possono modificare la configurazione.")
        err = self._require_superuser(request)
        if err:
            return err
        config = ScaleConfiguration.get_current()
        serializer = ScaleConfigurationSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        before = {field: getattr(config, field) for field in serializer.validated_data}
        with transaction.atomic():
            serializer.save()
            # where the weights come from: by name only, as settings.changed
            changed = sorted(field for field, value in before.items() if getattr(config, field) != value)
            if changed:
                audit("scale_config.changed", {"fields": changed}, actor=request.user, target=config)
        return Response(serializer.data)


class DeviceHeartbeatView(APIView):
    """Devices ping every few minutes: the authentication refreshes DeviceToken.last_used_at,
    so the dashboard can tell an idle scale from a dead one (they only call on a weighing)."""

    authentication_classes = [DeviceTokenAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT)


DEVICE_STALE_AFTER = timedelta(minutes=12)  # devices ping every 5 minutes


def device_status(now=None):
    """Last contact of every field device, for the staff dashboard."""
    now = now or timezone.now()
    devices = []
    for token in DeviceToken.objects.order_by("name"):
        seen = token.last_used_at
        devices.append({
            "name": token.name,
            "is_active": token.is_active,
            "last_seen_at": seen.isoformat() if seen else None,
            "minutes_since_last_seen": round((now - seen).total_seconds() / 60) if seen else None,
            "stale": token.is_active and (seen is None or now - seen > DEVICE_STALE_AFTER),
        })
    return devices

