from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.utils import timezone
from django.db import models as django_models
from django.db import transaction, IntegrityError
from django.db.models.deletion import ProtectedError
from django.db.utils import ProgrammingError, OperationalError
from django.db.models import Max, Sum
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.core.mail import EmailMessage, get_connection
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime, timedelta
from decimal import Decimal
import math
import random
import os
from io import BytesIO
import re
import secrets
from urllib.parse import urlencode

import requests
import qrcode
from qrcode.image.svg import SvgPathImage

from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    QueueTicket,
    StorageTank,
    TankMovement,
    ScaleConfiguration,
    Weighing,
    PushSubscription,
    WeighingConfiguration,
    UserProfile,
)
from ..serializers import (
    AppConfigurationSerializer,
    CreateUserSerializer,
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
    ScaleConfigurationSerializer,
    WeighingConfigurationSerializer,
    UserProfileSerializer,
)
from ..istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_province_info
from ..customer_quality import customer_quality_issues
from ..tasks import sync_oidc_groups

User = get_user_model()
from .common import (
    NOTIFICATION_TYPES,
    _get_default_preferences_for_role,
    _get_or_create_profile,
    _get_request_username,
    _has_any_role,
    _parse_bool,
    _record_audit_event,
    _role_forbidden,
    build_operations_insights,
)


@api_view(['GET', 'PATCH'])
@permission_classes([permissions.IsAuthenticated])
def current_user(request):
    profile = _get_or_create_profile(request.user)

    if request.method == 'PATCH':
        update_fields = []
        # update mutable fields
        prefs = request.data.get('notification_preferences')
        if prefs is not None:
            if not isinstance(prefs, (list, tuple)):
                return Response({"detail": "notification_preferences must be a list."}, status=status.HTTP_400_BAD_REQUEST)
            # sanitize prefs to allowed types
            sanitized = [p for p in prefs if p in NOTIFICATION_TYPES]
            profile.notification_preferences = sanitized
            update_fields.append("notification_preferences")

        auto_close_fullscreen_views = request.data.get('auto_close_fullscreen_views')
        if auto_close_fullscreen_views is not None:
            try:
                profile.auto_close_fullscreen_views = _parse_bool(auto_close_fullscreen_views)
            except ValueError:
                return Response({"detail": "auto_close_fullscreen_views must be a boolean."}, status=status.HTTP_400_BAD_REQUEST)
            update_fields.append("auto_close_fullscreen_views")

        if update_fields:
            profile.save(update_fields=update_fields + ["updated_at"])
        serializer = UserProfileSerializer(profile)
        return Response(serializer.data)

    # Ensure notification preferences exist for older profiles
    if not profile.notification_preferences:
        profile.notification_preferences = _get_default_preferences_for_role(profile.role)
        profile.save(update_fields=["notification_preferences", "updated_at"])

    serializer = UserProfileSerializer(profile)
    return Response(serializer.data)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_queue(request):
    """Public, masked view of current queue for display on public screens.
    Returns minimal, anonymized customer info and timing estimates.
    """
    insights = build_operations_insights()
    preds_by_ticket = {p["ticket_id"]: p for p in insights.get("predictions", [])}

    # include completed (ready for pickup) in public view until collected
    tickets = QueueTicket.objects.select_related("customer", "batch", "weighing").filter(status__in=[QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED]).order_by("queue_number")
    app_config = AppConfiguration.get_current()
    out = []
    for t in tickets:
        pred = preds_by_ticket.get(t.id)
        batch = getattr(t, "batch", None)
        out.append(
            {
                "id": t.id,
                "queue_number": t.queue_number,
                "status": t.status,
                "customer": {
                    # do not expose full name publicly by default
                    "full_name": None,
                    # masked: prefer full_name, fallback to first+last name, otherwise customer_number
                    "masked": (lambda s, num: (
                        (s.split(" ")[0][0] + "*** " + (s.split(" ")[-1][0] + "***")) if s and len(s.split(" ")) > 1
                        else (s and (s[0] + "***"))
                        or (num and (str(num)[0] + "***"))
                        or "Cliente"
                    ))(
                        (t.customer.full_name if t.customer and t.customer.full_name else ((t.customer.first_name or "") + " " + (t.customer.last_name or "")).strip() if t.customer else None),
                        (t.customer.customer_number if t.customer else None),
                    ),
                    "customer_number": t.customer.customer_number if t.customer else None,
                },
                "olives_kg": float(t.olives_kg or 0),
                "started_at": batch.started_at.isoformat() if batch and batch.started_at else None,
                "oil_liters": float(batch.oil_liters or 0) if batch else 0,
                "weighing_id": t.weighing_id,
                "completed_at": batch.completed_at.isoformat() if batch and batch.completed_at else None,
                "public_unlock_url": request.build_absolute_uri(f"/public/unlock?ticket_id={t.id}"),
                "public_weighing_url": request.build_absolute_uri(f"/public/weighing?weighing_id={t.weighing_id}") if t.weighing_id else None,
                "estimated_start_at": pred.get("estimated_start_at") if pred else None,
                "estimated_end_at": pred.get("estimated_end_at") if pred else None,
            }
        )
    return Response({
        "queue": out,
        "insights": insights,
        "branding": {
            "mill_name": app_config.mill_name,
            "mill_logo_url": request.build_absolute_uri(app_config.mill_logo.url) if app_config.mill_logo else "",
        },
        "public_queue": {
            "carousel_enabled": bool(getattr(app_config, "public_queue_carousel_enabled", True)),
            "max_cards_per_page": int(getattr(app_config, "public_queue_max_cards_per_page", 12) or 12),
            "carousel_seconds": int(getattr(app_config, "public_queue_carousel_seconds", 15) or 15),
        },
    })


@api_view(["GET", "POST", "DELETE"])
@permission_classes([permissions.IsAuthenticated])
def push_subscription(request):
    if request.method == "GET":
        return Response({"public_key": os.getenv("OILMILL_VAPID_PUBLIC_KEY", "")})

    if request.method == "DELETE":
        endpoint = request.data.get("endpoint")
        if endpoint:
            PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    subscription = request.data.get("subscription") or request.data
    endpoint = subscription.get("endpoint")
    keys = subscription.get("keys") or {}
    if not endpoint or not keys.get("p256dh") or not keys.get("auth"):
        return Response({"detail": "Subscription push non valida."}, status=status.HTTP_400_BAD_REQUEST)
    PushSubscription.objects.update_or_create(
        endpoint=endpoint,
        defaults={"user": request.user, "p256dh": keys["p256dh"], "auth": keys["auth"]},
    )
    return Response({"subscribed": True})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def send_customer_notification(request):
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
        return _role_forbidden("Solo ufficio, amministratori e superuser possono inviare notifiche ai clienti.")

    ticket = QueueTicket.objects.select_related("customer", "batch").filter(pk=request.data.get("ticket_id")).first()
    if not ticket or ticket.status not in {QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED}:
        return Response({"detail": "La notifica è disponibile solo per moliture completate."}, status=status.HTTP_400_BAD_REQUEST)

    channels = request.data.get("channels") or []
    if not isinstance(channels, list) or not channels:
        return Response({"detail": "Selezionare almeno un canale."}, status=status.HTTP_400_BAD_REQUEST)

    customer = ticket.customer
    customer_name = customer.full_name or f"{customer.first_name} {customer.last_name}".strip() or "cliente"
    liters = float(ticket.batch.oil_liters or 0) if ticket.batch else 0
    subject = request.data.get("subject") or "Olio pronto per il ritiro"
    body = request.data.get("message") or f"Buongiorno {customer_name}, la molitura è completata. Olio disponibile: {liters:.2f} L."
    result = {}

    if "email" in channels:
        if not customer.email:
            result["email"] = {"ok": False, "detail": "Il cliente non ha un indirizzo email."}
        elif not AppConfiguration.get_current().notification_email_enabled:
            result["email"] = {"ok": False, "detail": "Invio email non configurato."}
        else:
            config = AppConfiguration.get_current()
            try:
                connection = get_connection(
                    backend="django.core.mail.backends.smtp.EmailBackend",
                    host=config.notification_smtp_host,
                    port=config.notification_smtp_port,
                    username=config.notification_smtp_username,
                    password=config.notification_smtp_password,
                    use_tls=config.notification_smtp_use_tls,
                )
                sent = EmailMessage(subject, body, config.notification_from_email, [customer.email], connection=connection).send()
                result["email"] = {"ok": sent == 1}
            except Exception as exc:
                result["email"] = {"ok": False, "detail": str(exc)}

    if "sms" in channels:
        if not customer.mobile:
            result["sms"] = {"ok": False, "detail": "Il cliente non ha un cellulare."}
        elif not AppConfiguration.get_current().notification_sms_enabled:
            result["sms"] = {"ok": False, "detail": "Invio SMS non configurato."}
        else:
            config = AppConfiguration.get_current()
            try:
                response = requests.post(
                    config.notification_sms_webhook_url,
                    json={"to": customer.mobile, "message": body, "sender": config.notification_sms_sender},
                    headers={"Authorization": f"Bearer {config.notification_sms_auth_token}"} if config.notification_sms_auth_token else {},
                    timeout=10,
                )
                result["sms"] = {"ok": response.ok, "detail": response.text[:300] if not response.ok else ""}
            except Exception as exc:
                result["sms"] = {"ok": False, "detail": str(exc)}

    _record_audit_event("customer.notification_sent", {"ticket_id": ticket.id, "channels": channels, "result": result, "performed_by": _get_request_username(request)})
    return Response({"ticket_id": ticket.id, "results": result})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def public_unlock(request):
    """Unlocks full customer name for a ticket when the caller provides the customer's birth year.
    Body: { ticket_id: int, birth_year: 1980 }
    """
    ticket_id = request.data.get("ticket_id")
    birth_year = request.data.get("birth_year")
    try:
        ticket_id = int(ticket_id)
    except Exception:
        return Response({"detail": "ticket_id non valido"}, status=status.HTTP_400_BAD_REQUEST)

    ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
    if not ticket or not ticket.customer:
        return Response({"detail": "Ticket o cliente non trovato"}, status=status.HTTP_404_NOT_FOUND)

    cust = ticket.customer
    if not cust.birth_date:
        return Response({"detail": "Dati cliente non disponibili"}, status=status.HTTP_404_NOT_FOUND)

    try:
        year = int(birth_year)
    except Exception:
        return Response({"detail": "birth_year non valido"}, status=status.HTTP_400_BAD_REQUEST)

    if cust.birth_date.year == year:
        # record an audit event for public reveal
        _record_audit_event("public.unlock", {"ticket_id": ticket.id, "customer_number": cust.customer_number})
        return Response({"unlocked_name": cust.full_name})

    return Response({"detail": "Anno di nascita non corrisponde"}, status=status.HTTP_403_FORBIDDEN)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_weighing(request, weighing_id):
    weighing = Weighing.objects.select_related("customer", "queue_ticket").filter(pk=weighing_id).first()
    if weighing is None:
        return Response({"detail": "Pesata non trovata."}, status=status.HTTP_404_NOT_FOUND)

    insights = build_operations_insights()
    prediction = None
    queue_ticket = getattr(weighing, "queue_ticket", None)
    if queue_ticket is not None:
        prediction = next((item for item in insights.get("predictions", []) if item.get("ticket_id") == queue_ticket.id), None)

    app_config = AppConfiguration.get_current()
    customer = weighing.customer
    display_name = None
    if customer is not None:
        raw_name = customer.full_name or ((customer.first_name or "") + " " + (customer.last_name or "")).strip()
        if raw_name:
            parts = raw_name.split()
            if len(parts) > 1:
                display_name = f"{parts[0][:3]}*** {parts[-1][:3]}***"
            else:
                display_name = f"{raw_name[:3]}***"

    return Response({
        "branding": {
            "mill_name": app_config.mill_name,
            "mill_logo_url": request.build_absolute_uri(app_config.mill_logo.url) if app_config.mill_logo else "",
        },
        "weighing": {
            "id": weighing.id,
            "occurred_at": weighing.occurred_at.isoformat(),
            "net_kg": float(weighing.net_kg or 0),
            "tare_kg": float(weighing.tare_kg or 0),
            "source": weighing.source,
            "is_validated": weighing.is_validated,
            "customer_number": customer.customer_number if customer else None,
            "customer_masked": display_name,
            "queue_ticket_id": queue_ticket.id if queue_ticket else None,
            "queue_number": queue_ticket.queue_number if queue_ticket else None,
            "queue_status": queue_ticket.status if queue_ticket else None,
            "public_unlock_url": request.build_absolute_uri(f"/public/unlock?ticket_id={queue_ticket.id}") if queue_ticket else None,
        },
        "prediction": prediction,
    })


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_weighing_qr(request, weighing_id):
    weighing = Weighing.objects.filter(pk=weighing_id).first()
    if weighing is None:
        return Response({"detail": "Pesata non trovata."}, status=status.HTTP_404_NOT_FOUND)

    target_url = request.build_absolute_uri(f"/public/weighing?weighing_id={weighing_id}")
    image = qrcode.make(target_url, image_factory=SvgPathImage)
    output = BytesIO()
    image.save(output)
    response = HttpResponse(output.getvalue(), content_type="image/svg+xml")
    # QR content is determined solely by weighing_id; cache aggressively.
    response["Cache-Control"] = "public, max-age=86400, immutable"
    response["ETag"] = f'"qr-{weighing_id}"'
    return response
