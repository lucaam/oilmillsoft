import os
from datetime import date, timedelta
from io import BytesIO

import qrcode
import requests
from django.contrib.auth import get_user_model
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from qrcode.image.svg import SvgPathImage
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.response import Response

from ..models import (
    AppConfiguration,
    PublicLink,
    PushSubscription,
    QueueTicket,
)
from ..permissions import STAFF, roles_required
from ..public_payloads import (
    HUNDREDTHS,
    WEIGHING_KG,
    decimal_text,
    mask_customer_name,
    public_absolute_url,
    public_insights,
    public_prediction,
)
from ..serializers import (
    UserProfileSerializer,
)
from ..services.insights import build_operations_insights
from ..services.partita import first_weighing
from ..throttling import PublicUnlockRateThrottle
from .common import (
    NOTIFICATION_TYPES,
    _get_default_preferences_for_role,
    _get_or_create_profile,
    _get_request_username,
    _parse_bool,
    _record_audit_event,
)

User = get_user_model()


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
    tickets = (
        QueueTicket.objects.select_related("customer", "batch")
        .prefetch_related("weighings")
        .filter(status__in=[QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED])
        .order_by("position")
    )
    app_config = AppConfiguration.get_current()
    # Unguessable per-weighing links (QR codes): ids are sequential and must not be exposed.
    # A partita shows the link of its first delivery.
    first_deliveries = {t.id: first_weighing(t) for t in tickets}
    links = {ticket_id: PublicLink.for_weighing(weighing).token for ticket_id, weighing in first_deliveries.items() if weighing}
    out = []
    for t in tickets:
        pred = preds_by_ticket.get(t.id)
        batch = getattr(t, "batch", None)
        out.append(
            {
                "id": t.id,
                "queue_number": t.queue_number,
                "position": t.position,
                "status": t.status,
                "customer": {
                    # never the full name on public screens (revealed only through the unlock flow)
                    "full_name": None,
                    "masked": mask_customer_name(t.customer),
                    "customer_number": t.customer.customer_number if t.customer else None,
                },
                # decimal strings like the columns ("410.50", "52.40"), never floats
                "olives_kg": decimal_text(t.olives_kg, HUNDREDTHS),
                "started_at": batch.started_at.isoformat() if batch and batch.started_at else None,
                "oil_liters": decimal_text(batch.oil_liters if batch else None, HUNDREDTHS),
                "public_token": links.get(t.id),
                "completed_at": batch.completed_at.isoformat() if batch and batch.completed_at else None,
                "public_weighing_url": public_absolute_url(request, f"/public/weighing?t={links[t.id]}") if t.id in links else None,
                "public_qr_url": f"/api/v1/public/links/{links[t.id]}/qr/" if t.id in links else None,
                "estimated_start_at": pred.get("estimated_start_at") if pred else None,
                "estimated_end_at": pred.get("estimated_end_at") if pred else None,
            }
        )
    return Response({
        "queue": out,
        "insights": public_insights(insights),
        "branding": {
            "mill_name": app_config.mill_name,
            "mill_logo_url": public_absolute_url(request, app_config.mill_logo.url) if app_config.mill_logo else "",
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
@permission_classes([roles_required(*STAFF)])
def send_customer_notification(request):
    """Email and/or SMS to the customer of a completed partita: only when someone presses the
    button (never automatic), through the channels configured in Administration."""
    ticket = QueueTicket.objects.select_related("customer", "batch").filter(pk=request.data.get("ticket_id")).first()
    if not ticket or ticket.status not in {QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED}:
        return Response({"detail": "La notifica è disponibile solo per moliture completate."}, status=status.HTTP_400_BAD_REQUEST)

    channels = request.data.get("channels") or []
    if not isinstance(channels, list) or not channels:
        return Response({"detail": "Selezionare almeno un canale."}, status=status.HTTP_400_BAD_REQUEST)

    customer = ticket.customer
    customer_name = customer.full_name or f"{customer.first_name} {customer.last_name}".strip() or "cliente"
    liters = decimal_text(ticket.batch.oil_liters if ticket.batch else None, HUNDREDTHS)  # Decimal, never a float
    subject = request.data.get("subject") or "Olio pronto per il ritiro"
    body = request.data.get("message") or f"Buongiorno {customer_name}, la molitura è completata. Olio disponibile: {liters} L."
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

    # Only the per-channel outcome: SMTP/SMS error texts can echo the recipient's address or number.
    _record_audit_event(
        "customer.notification_sent",
        {"ticket_id": ticket.id, "channels": channels, "result": {name: bool(r.get("ok")) for name, r in result.items()}, "performed_by": _get_request_username(request)},
        target=ticket,
        actor=request.user,
    )
    return Response({"ticket_id": ticket.id, "results": result})


# Name unlock (full date of birth): 5 wrong answers lock the link for an hour; 15 since the
# last success disable the unlock until the office reissues the link (Pesate page).
UNLOCK_MAX_FAILURES = 5
UNLOCK_LOCKOUT = timedelta(hours=1)
UNLOCK_MAX_TOTAL_FAILURES = 15


def _valid_link_or_error(token):
    link = PublicLink.objects.select_related("weighing__customer", "weighing__queue_ticket").filter(token=token).first()
    if link is None:
        return None, Response({"detail": "Link non trovato."}, status=status.HTTP_404_NOT_FOUND)
    if not link.is_valid():
        return None, Response({"detail": "Link scaduto o revocato."}, status=status.HTTP_410_GONE)
    return link, None


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_link_detail(request, token):
    """Public status page of a weighing (QR code target): masked name, weights, queue ETA."""
    link, error = _valid_link_or_error(token)
    if error:
        return error
    weighing = link.weighing
    queue_ticket = getattr(weighing, "queue_ticket", None)
    prediction = None
    if queue_ticket is not None:
        insights = build_operations_insights()
        prediction = next((item for item in insights.get("predictions", []) if item.get("ticket_id") == queue_ticket.id), None)

    app_config = AppConfiguration.get_current()
    customer = weighing.customer
    return Response({
        "branding": {
            "mill_name": app_config.mill_name,
            "mill_logo_url": public_absolute_url(request, app_config.mill_logo.url) if app_config.mill_logo else "",
        },
        "weighing": {
            "occurred_at": weighing.occurred_at.isoformat(),
            # kg to the gram as strings ("410.500"); a weighing without tare shows "0.000" as before
            "net_kg": decimal_text(weighing.net_kg, WEIGHING_KG),
            "tare_kg": decimal_text(weighing.tare_kg, WEIGHING_KG),
            "is_validated": weighing.is_validated,
            "customer_number": customer.customer_number if customer else None,
            "customer_masked": mask_customer_name(customer) if customer is not None else None,
            "queue_number": queue_ticket.queue_number if queue_ticket else None,
            "queue_status": queue_ticket.status if queue_ticket else None,
            "public_unlock_url": public_absolute_url(request, f"/public/unlock?t={link.token}") if customer else None,
        },
        "prediction": public_prediction(prediction),
    })


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_link_qr(request, token):
    link, error = _valid_link_or_error(token)
    if error:
        return error
    target_url = public_absolute_url(request, f"/public/weighing?t={link.token}")
    image = qrcode.make(target_url, image_factory=SvgPathImage)
    output = BytesIO()
    image.save(output)
    response = HttpResponse(output.getvalue(), content_type="image/svg+xml")
    # The encoded URL depends on the public host: cache, but not as immutable.
    response["Cache-Control"] = "public, max-age=3600"
    response["Vary"] = "Host, X-Forwarded-Host"
    return response


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([PublicUnlockRateThrottle])
def public_link_unlock(request, token):
    """Reveal the full name of the weighing's customer when the full date of birth matches.

    The token is not a secret (the TV shows it as a QR code to everybody): the year alone
    could be guessed in a few tries, the date cannot within the lockout below.

    Besides the per-IP throttle, a token is locked for an hour after 5 wrong answers
    (about 100 plausible birth years exist, so guessing must not be cheap)."""
    link, error = _valid_link_or_error(token)
    if error:
        return error
    try:
        birth_date = date.fromisoformat(str(request.data.get("birth_date") or "").strip())
    except ValueError:
        return Response({"detail": "Data di nascita non valida (AAAA-MM-GG)."}, status=status.HTTP_400_BAD_REQUEST)

    now = timezone.now()
    with transaction.atomic():
        # Counters under a row lock (F()-style increments would allow a burst of parallel
        # guesses to all pass the check). of=self: weighing.customer is a nullable join.
        link = PublicLink.objects.select_for_update(of=("self",)).select_related("weighing__customer").get(pk=link.pk)
        if link.unlock_failures >= UNLOCK_MAX_TOTAL_FAILURES:
            return Response(
                {"detail": "Sblocco non più disponibile per questo ticket: rivolgiti all'ufficio."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if link.unlock_locked_until is not None and link.unlock_locked_until > now:
            return Response({"detail": "Troppi tentativi: riprova più tardi."}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        customer = link.weighing.customer
        if customer is None or not customer.birth_date:
            return Response({"detail": "Dati cliente non disponibili"}, status=status.HTTP_404_NOT_FOUND)

        if customer.birth_date == birth_date:
            if link.unlock_failures or link.unlock_locked_until:
                link.unlock_failures = 0
                link.unlock_locked_until = None
                link.save(update_fields=["unlock_failures", "unlock_locked_until"])
            _record_audit_event("public.unlock", {"weighing_id": link.weighing_id, "customer_number": customer.customer_number}, actor=request.user, target=link.weighing)
            return Response({"unlocked_name": customer.full_name})

        link.unlock_failures += 1
        if link.unlock_failures % UNLOCK_MAX_FAILURES == 0:
            link.unlock_locked_until = now + UNLOCK_LOCKOUT
        link.save(update_fields=["unlock_failures", "unlock_locked_until"])
    return Response({"detail": "Data di nascita non corrisponde"}, status=status.HTTP_403_FORBIDDEN)
