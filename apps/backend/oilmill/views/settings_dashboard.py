from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import models as django_models
from django.db.models import Sum
from django.db.utils import OperationalError, ProgrammingError
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from ..device_auth import DeviceTokenAuthentication, device_scope
from ..models import (
    AppConfiguration,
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
from ..permissions import ADMINS, INTAKE, STAFF, public_read
from ..public_payloads import public_absolute_url
from ..serializers import (
    AppConfigurationSerializer,
    ScaleConfigurationSerializer,
    WeighingConfigurationSerializer,
)

User = get_user_model()
from .common import (
    _get_or_create_profile,
    _has_any_role,
    _role_forbidden,
    build_operations_insights,
    sso_active,
)


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def dashboard_summary(request):
    # Internal dashboard (contains customer names in the predictions): staff only.
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
        return _role_forbidden("Solo superuser, amministratori e ufficio possono vedere la dashboard.")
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
                "kg":    float(total_kg),
            })
    else:
        for offset in range(period_days):
            day = today - timedelta(days=period_days - 1 - offset)
            total_kg = (
                weighings_window
                .filter(occurred_at__date=day)
                .aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
            )
            period_weights.append({
                "date":  day.isoformat(),
                "label": day.strftime(bucket_fmt),
                "kg":    float(total_kg),
            })

    # ─── totals for the period ────────────────────────────────────
    period_totals = weighings_window.aggregate(
        total_kg=Sum("net_kg"),
        count=django_models.Count("id"),
        max_kg=django_models.Max("net_kg"),
        min_kg=django_models.Min("net_kg"),
    )

    # ─── queue counts ─────────────────────────────────────────────
    queue_counts = {
        status_code: QueueTicket.objects.filter(status=status_code).count()
        for status_code, _label in QueueTicket.STATUS_CHOICES
    }

    # ─── tanks ────────────────────────────────────────────────────
    tanks = StorageTank.objects.prefetch_related("movements").all()
    oil_by_tank = [
        {
            "tank":             tank.name,
            "code":             tank.code,
            "liters":           round(float(tank.current_liters or 0), 2),
            "capacity_liters":  float(tank.capacity_liters),
            "fill_percentage":  round(float(tank.fill_percentage or 0), 1),
            "status":           tank.status,
        }
        for tank in tanks
    ]

    oil_in_tanks_total = sum(item["liters"] for item in oil_by_tank)
    operations = build_operations_insights()

    return Response({
        "period": period,
        "totals": {
            "customers":         Customer.objects.count(),
            "weighings":         Weighing.objects.filter(is_validated=True).count(),
            "queued_tickets":    QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).count(),
            "olive_kg_today":    float(Weighing.objects.filter(occurred_at__date=today, is_validated=True).aggregate(total=Sum("net_kg"))["total"] or 0),
            "oil_liters_total":  float(MillingBatch.objects.aggregate(total=Sum("oil_liters"))["total"] or 0),
            "storage_tanks":     StorageTank.objects.count(),
            "active_tanks":      sum(1 for tank in oil_by_tank if tank["liters"] > 0),
            "oil_in_tanks_total": round(oil_in_tanks_total, 2),
        },
        "period_stats": {
            "total_kg":  float(period_totals["total_kg"] or 0),
            "count":     period_totals["count"] or 0,
            "max_kg":    float(period_totals["max_kg"] or 0),
            "min_kg":    float(period_totals["min_kg"] or 0),
        },
        "operations": operations,
        "charts": {
            "period_weights": period_weights,
            # legacy key kept for backwards compat
            "daily_weights":  period_weights,
            "queue_by_status": [
                {"status": status_code, "label": label, "count": queue_counts[status_code]}
                for status_code, label in QueueTicket.STATUS_CHOICES
            ],
            "oil_by_tank": oil_by_tank,
        },
    })


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def operations_insights(request):
    # Queue operators (tablet) and admins need the ETAs too; viewer/forklift do not
    # (predictions contain customer names).
    if not _has_any_role(
        request.user,
        UserProfile.ROLE_SUPERUSER,
        UserProfile.ROLE_ADMIN,
        UserProfile.ROLE_OFFICE,
        UserProfile.ROLE_TABLET,
    ):
        return _role_forbidden("Permessi insufficienti per visualizzare le statistiche operative.")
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


def _build_customer_charge_row(cust_id, customer, today, default_price_per_kg, total_kg=None):
    # list weighings for this customer today
    weighings = Weighing.objects.filter(occurred_at__date=today, customer_id=cust_id, is_validated=True).order_by("occurred_at")
    weighings_list = [
        {
            "id": w.id,
            "occurred_at": w.occurred_at.isoformat(),
            "net_kg": float(w.net_kg),
            "price_per_kg": float(w.applied_price_per_kg) if getattr(w, 'applied_price_per_kg', None) is not None else default_price_per_kg,
            "estimated_price": round(float(w.net_kg) * (float(w.applied_price_per_kg) if getattr(w, 'applied_price_per_kg', None) is not None else default_price_per_kg), 2),
        }
        for w in weighings
    ]
    if total_kg is None:
        total_kg = sum(w['net_kg'] for w in weighings_list)
    # compute amount due summing per-weighing estimated prices (honours per-weighing discounts)
    amount_due = round(sum(w.get('estimated_price', 0) for w in weighings_list), 2)

    return {
        "customer_id": cust_id,
        "customer_number": customer.customer_number if customer else None,
        "customer_name": customer.full_name if customer else None,
        "total_kg": total_kg,
        "price_per_kg": default_price_per_kg,
        "amount_due": amount_due,
        "weighings": weighings_list,
    }


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def todays_customer_charges(request):
    # only office staff and admins can access revenue/charges
    if not _has_any_role(request.user, *STAFF):  # revenue: superuser, admin, office
        return Response({"detail": "Solo superuser e staff d'ufficio possono accedere a questa pagina."}, status=status.HTTP_403_FORBIDDEN)

    today = timezone.localdate()  # Europe/Rome "today", not the UTC date
    config = AppConfiguration.get_current()
    member_price = float(getattr(config, "member_price_per_kg", 0) or 0)
    non_member_price = float(getattr(config, "non_member_price_per_kg", 0) or 0)

    # aggregate totals per customer for today
    customers_summary = []
    aggregates = (
        Weighing.objects.filter(occurred_at__date=today, is_validated=True)
        .values("customer")
        .annotate(total_kg=Sum("net_kg"))
    )

    customer_map = {c.id: c for c in Customer.objects.filter(id__in=[a["customer"] for a in aggregates if a.get("customer")])}

    for agg in aggregates:
        cust_id = agg.get("customer")
        total_kg = float(agg.get("total_kg") or 0)
        customer = customer_map.get(cust_id)
        price_per_kg = member_price if (customer and getattr(customer, "is_member", False)) else non_member_price
        customers_summary.append(_build_customer_charge_row(cust_id, customer, today, price_per_kg, total_kg=total_kg))

    return Response({
        "date": today.isoformat(),
        "customers": customers_summary,
    })


class TodaysCustomerChargeDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _require_revenue_access(self, request):
        if not _has_any_role(request.user, *STAFF):  # revenue: superuser, admin, office
            return Response({"detail": "Solo superuser e staff d'ufficio possono accedere a questa pagina."}, status=status.HTTP_403_FORBIDDEN)
        return None

    def patch(self, request, customer_id):
        err = self._require_revenue_access(request)
        if err:
            return err

        try:
            price_per_kg = Decimal(str(request.data.get("price_per_kg")))
        except (TypeError, ValueError, ArithmeticError):
            return Response({"detail": "price_per_kg non valido."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            customer = Customer.objects.get(id=customer_id)
        except Customer.DoesNotExist:
            return Response({"detail": "Cliente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        today = timezone.localdate()  # Europe/Rome "today", not the UTC date
        todays_weighings = Weighing.objects.filter(occurred_at__date=today, customer_id=customer_id, is_validated=True)
        if not todays_weighings.exists():
            return Response({"detail": "Nessuna pesata odierna per questo cliente."}, status=status.HTTP_404_NOT_FOUND)

        # applying the new price re-prices all of today's weighings for this customer,
        # so the total (amount_due) reflects the change immediately.
        todays_weighings.update(applied_price_per_kg=price_per_kg)

        row = _build_customer_charge_row(customer_id, customer, today, float(price_per_kg))
        return Response(row)


class WeighingSettingsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _require_settings_admin(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Solo superuser, amministratori e ufficio possono gestire le impostazioni operative.")
        return None

    def get(self, request):
        # Read access for the intake roles too: the forklift needs the crate tare for the
        # manual-weighing preview (it used hardcoded 5.5 kg / 150 kg after a 403).
        if not _has_any_role(request.user, *INTAKE):
            return _role_forbidden("Permessi insufficienti per le impostazioni pesata.")
        config = WeighingConfiguration.get_current()
        return Response(WeighingConfigurationSerializer(config).data)

    def patch(self, request):
        err = self._require_settings_admin(request)
        if err:
            return err
        config = WeighingConfiguration.get_current()
        serializer = WeighingConfigurationSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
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
                data = AppConfigurationSerializer(config, context={"request": request}).data
                data.pop("oidc_client_secret", None)
                data.pop("oidc_sync_auth_token", None)
                data.pop("notification_smtp_password", None)
                data.pop("notification_sms_auth_token", None)
                return Response(data)
        public_data = {
            "mill_name": config.mill_name,
            "mill_logo_url": public_absolute_url(request, config.mill_logo.url) if config.mill_logo else "",
            "oidc_enabled": sso_active(config),  # the kill switch wins over the stored flag
            "oidc_provider_url": config.oidc_provider_url,
            "oidc_group_attribute": config.oidc_group_attribute,
            "oidc_scopes": config.oidc_scopes,
            "public_queue_carousel_enabled": config.public_queue_carousel_enabled,
            "public_queue_max_cards_per_page": config.public_queue_max_cards_per_page,
            "public_queue_carousel_seconds": config.public_queue_carousel_seconds,
        }
        return Response(public_data)

    def patch(self, request):
        if any(field in request.data for field in [
            "oidc_enabled",
            "oidc_provider_url",
            "oidc_client_id",
            "oidc_client_secret",
            "oidc_callback_url",
            "oidc_login_redirect_url",
            "oidc_group_attribute",
            "oidc_scopes",
            "oidc_role_map",
            "oidc_sync_endpoint",
            "oidc_sync_auth_token",
            "notification_smtp_password",
            "notification_sms_auth_token",
            "notification_smtp_host",
            "notification_smtp_port",
            "notification_smtp_username",
            "notification_smtp_use_tls",
            "notification_from_email",
            "notification_email_enabled",
            "notification_sms_enabled",
            "notification_sms_webhook_url",
            "notification_sms_sender",
        ]):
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
        serializer.save()
        if clear_mill_logo and config.mill_logo:
            config.mill_logo.delete(save=False)
            config.mill_logo = None
            config.save(update_fields=["mill_logo", "updated_at"])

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
        serializer.save()
        return Response(serializer.data)
