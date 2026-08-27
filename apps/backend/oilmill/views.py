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

from .models import (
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
from .serializers import (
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
from .istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_province_info
from .customer_quality import customer_quality_issues
from .tasks import sync_oidc_groups


User = get_user_model()


def _get_app_config():
    return AppConfiguration.get_current()


def _record_audit_event(event_type, payload):
    try:
        AuditEvent.objects.create(event_type=event_type, payload=payload)
    except Exception:
        pass


def _get_request_username(request):
    if request.user.is_authenticated:
        return getattr(request.user, 'username', None)
    return None


def _discover_oidc_provider(provider_url):
    response = requests.get(provider_url, timeout=10)
    response.raise_for_status()
    return response.json()


def _oidc_discovery_candidates(provider_url):
    raw = (provider_url or "").strip()
    if not raw:
        return []

    normalized = raw.rstrip("/")
    if normalized.endswith("/.well-known/openid-configuration"):
        return [normalized]

    return [
        normalized,
        f"{normalized}/.well-known/openid-configuration",
    ]


def _build_oidc_authorization_url(request, config):
    provider_info = _discover_oidc_provider(config.oidc_provider_url)
    authorization_endpoint = provider_info.get("authorization_endpoint")
    if not authorization_endpoint:
        raise ValueError("Discovery document does not include authorization_endpoint")

    state = secrets.token_urlsafe(32)
    request.session["oidc_state"] = state

    scope = config.oidc_scopes or "openid email profile groups"
    params = {
        "client_id": config.oidc_client_id,
        "response_type": "code",
        "scope": scope,
        "redirect_uri": config.oidc_callback_url,
        "state": state,
    }
    return f"{authorization_endpoint}?{urlencode(params)}"


def _exchange_oidc_code(config, code):
    provider_info = _discover_oidc_provider(config.oidc_provider_url)
    token_endpoint = provider_info.get("token_endpoint")
    if not token_endpoint:
        raise ValueError("Discovery document does not include token_endpoint")

    response = requests.post(
        token_endpoint,
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": config.oidc_callback_url,
            "client_id": config.oidc_client_id,
            "client_secret": config.oidc_client_secret,
        },
        headers={"Accept": "application/json"},
        timeout=10,
    )
    response.raise_for_status()
    return response.json()


def _fetch_oidc_userinfo(config, access_token, provider_info=None):
    if provider_info is None:
        provider_info = _discover_oidc_provider(config.oidc_provider_url)
    userinfo_endpoint = provider_info.get("userinfo_endpoint")
    if not userinfo_endpoint:
        raise ValueError("Discovery document does not include userinfo_endpoint")

    response = requests.get(
        userinfo_endpoint,
        headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
        timeout=10,
    )
    response.raise_for_status()
    return response.json()


def _normalize_group_name(group_name):
    if group_name is None:
        return ""
    return re.sub(r"[^a-z0-9]+", "", str(group_name).strip().lower())


def _extract_groups(value):
    if isinstance(value, str):
        return [g.strip() for g in re.split(r"[;,\s]+", value) if g.strip()]
    if isinstance(value, (list, tuple, set)):
        return [str(g).strip() for g in value if g is not None]
    return []


def _build_role_map(config):
    mapping = config.get_role_map()
    normalized = {}
    for role, group_names in mapping.items():
        if isinstance(group_names, str):
            group_names = [group_names]
        normalized[role] = {_normalize_group_name(name) for name in group_names if name}
    return normalized


def _map_groups_to_role(groups, config):
    normalized_groups = {_normalize_group_name(group) for group in groups}
    role_map = _build_role_map(config)

    ordered_roles = [
        UserProfile.ROLE_SUPERUSER,
        UserProfile.ROLE_ADMIN,
        UserProfile.ROLE_OFFICE,
        UserProfile.ROLE_TABLET,
        UserProfile.ROLE_FORKLIFT,
        UserProfile.ROLE_VIEWER,
    ]

    for role in ordered_roles:
        allowed_groups = role_map.get(role, set())
        if any(group in allowed_groups for group in normalized_groups):
            return role

    return UserProfile.ROLE_VIEWER


def _get_oidc_username(claims):
    sub = claims.get("sub") or ""
    if sub:
        issuer = claims.get("iss", "oidc")
        provider = re.sub(r"[^a-z0-9]+", "-", issuer.lower()).strip("-")
        sub_key = re.sub(r"[^a-z0-9]+", "-", str(sub).lower()).strip("-")[:64]
        return f"oidc-{provider}-{sub_key}"
    email = claims.get("email")
    if email:
        return f"oidc-{re.sub(r'[^a-z0-9]+', '-', email.lower())[:64]}"
    return None


def _get_oidc_claims(token_response, userinfo, config):
    claims = {}
    claims.update(userinfo or {})
    if "id_token" in token_response:
        claims["id_token"] = token_response["id_token"]
    claims[config.oidc_group_attribute] = claims.get(config.oidc_group_attribute, [])
    return claims


# Notification types and default per-role preferences
NOTIFICATION_TYPES = [
    'customer.created',
    'customer.updated',
    'weighing.created',
    'weighing.updated',
    'queue.created',
    'queue.updated',
]

DEFAULT_PREFERENCES = {
    UserProfile.ROLE_SUPERUSER: NOTIFICATION_TYPES,
    UserProfile.ROLE_ADMIN: NOTIFICATION_TYPES,
    UserProfile.ROLE_OFFICE: NOTIFICATION_TYPES,
    UserProfile.ROLE_TABLET: ['customer.created', 'weighing.created', 'weighing.updated'],
    UserProfile.ROLE_FORKLIFT: ['weighing.created', 'weighing.updated'],
    UserProfile.ROLE_VIEWER: ['customer.created'],
}

def _get_default_preferences_for_role(role):
    return DEFAULT_PREFERENCES.get(role, NOTIFICATION_TYPES)


def _get_default_auto_close_fullscreen_views_for_role(role):
    return role not in {
        UserProfile.ROLE_SUPERUSER,
        UserProfile.ROLE_ADMIN,
        UserProfile.ROLE_OFFICE,
    }


def _parse_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes", "on"}:
            return True
        if normalized in {"false", "0", "no", "off"}:
            return False
    raise ValueError("boolean expected")


def _get_or_create_profile(user):
    initial_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else UserProfile.ROLE_VIEWER
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={
            "role": initial_role,
            "notification_preferences": _get_default_preferences_for_role(initial_role),
            "auto_close_fullscreen_views": _get_default_auto_close_fullscreen_views_for_role(initial_role),
            "is_active": True,
        },
    )
    desired_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else profile.role
    if desired_role != profile.role:
        profile.role = desired_role
        profile.save(update_fields=["role", "updated_at"])
    return profile


def _has_any_role(user, *roles):
    if not getattr(user, "is_authenticated", False):
        return False
    profile = _get_or_create_profile(user)
    return profile.role in set(roles)


def _role_forbidden(detail):
    return Response({"detail": detail}, status=status.HTTP_403_FORBIDDEN)


def _create_or_update_oidc_user(claims, config):
    """
    Backward-compatible wrapper.  Callers that do not need the new linking
    flow can still use this; it maps to _resolve_oidc_user with no request.
    """
    user, _ = _resolve_oidc_user(claims, config, request=None, pending_link_ok=False)
    return user


def _resolve_oidc_user(claims, config, *, request=None, pending_link_ok=True):
    """
    Find or create the Django User that corresponds to the given OIDC claims.

    Returns ``(user, action)`` where *action* is one of:
      - ``"logged_in"``     – a user is ready to log in
      - ``"pending_link"``  – a pending-link was stored in the session;
                              the caller must redirect the browser to confirm

    The ``request`` parameter is required when *pending_link_ok* is True.
    """
    email = (claims.get("email") or "").strip().lower()
    oidc_key = "{}|{}".format(claims.get("iss", "oidc"), claims.get("sub", ""))

    # ── 1. Lookup by oidc_subject (fastest, most reliable) ──────────────
    try:
        profile = UserProfile.objects.select_related("user").get(oidc_subject=oidc_key)
        user = profile.user
        _sync_oidc_attributes(user, profile, claims, config)
        return user, "logged_in"
    except UserProfile.DoesNotExist:
        pass

    # ── 2. Legacy lookup by generated username ──────────────────────────
    legacy_username = _get_oidc_username(claims)
    if legacy_username:
        try:
            user = User.objects.get(username=legacy_username)
            profile = _get_or_create_profile(user)
            # Migrate to oidc_subject tracking
            if not profile.oidc_subject:
                profile.oidc_subject = oidc_key
                profile.save(update_fields=["oidc_subject", "updated_at"])
            _sync_oidc_attributes(user, profile, claims, config)
            return user, "logged_in"
        except User.DoesNotExist:
            pass

    # ── 3. Email-based match against existing local users ───────────────
    if email:
        existing_candidates = list(
            User.objects.filter(email__iexact=email).exclude(username__startswith="oidc-")
        )
        if existing_candidates:
            candidate = existing_candidates[0]
            policy = getattr(config, "oidc_existing_user_policy", "link_confirm")

            if policy == "link_auto":
                profile = _get_or_create_profile(candidate)
                profile.oidc_subject = oidc_key
                profile.save(update_fields=["oidc_subject", "updated_at"])
                _sync_oidc_attributes(candidate, profile, claims, config)
                return candidate, "logged_in"

            elif policy == "link_confirm":
                if pending_link_ok and request is not None:
                    request.session["pending_oidc_link"] = {
                        "claims": claims,
                        "existing_user_id": candidate.id,
                        "oidc_key": oidc_key,
                    }
                    return candidate, "pending_link"
                # If no request available, fall through to create_separate
                pass

            elif policy == "deny":
                raise PermissionError(
                    "Un account con questa email esiste già. Accesso SSO negato."
                )

            # policy == "create_separate": fall through to step 4

    # ── 4. Create new SSO user ───────────────────────────────────────────
    auto_create = getattr(config, "oidc_auto_create_users", True)
    if not auto_create:
        raise PermissionError(
            "Utente non trovato nel sistema e la creazione automatica è disabilitata."
        )

    username = legacy_username or _get_oidc_username(claims)
    if not username:
        raise ValueError("La risposta OIDC non contiene un claim username utilizzabile.")

    user, _ = User.objects.get_or_create(username=username)
    user.is_active = True
    groups = _extract_groups(claims.get(config.oidc_group_attribute, []))
    role = _map_groups_to_role(groups, config)
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={"role": role, "is_active": True, "oidc_subject": oidc_key},
    )
    if not profile.oidc_subject:
        profile.oidc_subject = oidc_key
    _sync_oidc_attributes(user, profile, claims, config)
    return user, "logged_in"


def _sync_oidc_attributes(user, profile, claims, config):
    """Update user attributes and role from the latest OIDC claims."""
    changed_user = False
    email = (claims.get("email") or "").strip()
    if email and user.email != email:
        user.email = email
        changed_user = True
    first_name = claims.get("given_name", "")
    if first_name and user.first_name != first_name:
        user.first_name = first_name
        changed_user = True
    last_name = claims.get("family_name", "")
    if last_name and user.last_name != last_name:
        user.last_name = last_name
        changed_user = True
    if not user.is_active:
        user.is_active = True
        changed_user = True
    if changed_user:
        user.save()

    groups = _extract_groups(claims.get(config.oidc_group_attribute, []))
    role = _map_groups_to_role(groups, config)
    profile_fields = []
    if profile.role != role:
        profile.role = role
        profile_fields.append("role")
    if not profile.is_active:
        profile.is_active = True
        profile_fields.append("is_active")
    if profile_fields:
        profile_fields.append("updated_at")
        profile.save(update_fields=profile_fields)

def next_customer_number_value():
    max_value = 0
    for value in Customer.objects.values_list("customer_number", flat=True):
        parsed = _extract_int(value)
        if parsed is not None:
            max_value = max(max_value, parsed)

    legacy_max = Customer.objects.aggregate(max_legacy=Max("legacy_id"))["max_legacy"] or 0
    return str(max(max_value, int(legacy_max)) + 1)


def _extract_int(value):
    if value is None:
        return None
    match = re.search(r"(\d+)", str(value))
    if not match:
        return None
    try:
        return int(match.group(1))
    except Exception:
        return None


def _compute_milling_due_date(customer, config):
    if not getattr(config, 'milling_due_days', 0):
        return None

    oldest = (
        Weighing.objects.filter(
            customer=customer,
            is_validated=True,
            queue_ticket__isnull=True,
            validated_at__isnull=False,
        )
        .order_by("validated_at")
        .values_list("validated_at", flat=True)
        .first()
    )
    if not oldest:
        return None

    return oldest + timedelta(days=config.milling_due_days)


QUEUE_TRANSITIONS = {
    QueueTicket.STATUS_REGISTERED: {
        QueueTicket.STATUS_REGISTERED,
        QueueTicket.STATUS_ACCEPTED,
        QueueTicket.STATUS_QUEUED,
    },
    QueueTicket.STATUS_ACCEPTED: {
        QueueTicket.STATUS_REGISTERED,
        QueueTicket.STATUS_ACCEPTED,
        QueueTicket.STATUS_QUEUED,
        QueueTicket.STATUS_MILLING,
    },
    QueueTicket.STATUS_QUEUED: {
        QueueTicket.STATUS_REGISTERED,
        QueueTicket.STATUS_ACCEPTED,
        QueueTicket.STATUS_QUEUED,
        QueueTicket.STATUS_MILLING,
    },
    QueueTicket.STATUS_MILLING: {
        QueueTicket.STATUS_ACCEPTED,
        QueueTicket.STATUS_QUEUED,
        QueueTicket.STATUS_MILLING,
        QueueTicket.STATUS_COMPLETED,
    },
    QueueTicket.STATUS_COMPLETED: {
        QueueTicket.STATUS_MILLING,
        QueueTicket.STATUS_COMPLETED,
        QueueTicket.STATUS_COLLECTED,
    },
    QueueTicket.STATUS_COLLECTED: {
        QueueTicket.STATUS_COMPLETED,
        QueueTicket.STATUS_COLLECTED,
    },
}


def _is_valid_mobile(value):
    if not value:
        return False
    digits = "".join([ch for ch in str(value) if ch.isdigit()])
    return 8 <= len(digits) <= 15


def _customer_quality_issues(customer):
    return customer_quality_issues(customer)


def _filter_customers_by_quality(queryset, correction_code=None):
    candidates = list(queryset.only(
        "id",
        "first_name",
        "last_name",
        "full_name",
        "tax_code",
        "vat_number",
        "mobile",
        "email",
    ))
    selected_ids = []
    for customer in candidates:
        issues = _customer_quality_issues(customer)
        if not issues:
            continue
        if correction_code and correction_code not in issues:
            continue
        selected_ids.append(customer.id)
    return queryset.filter(id__in=selected_ids)


def _queue_transition_error(ticket, next_status):
    current_status = ticket.status
    allowed = QUEUE_TRANSITIONS.get(current_status, {current_status})
    if next_status not in allowed:
        return (
            f"Transizione non consentita: {current_status} -> {next_status}. "
            "Usare il flusso operativo coda -> molitura -> completato -> ritirato "
            "(con ritorni solo agli stati precedenti consentiti)."
        )
    if next_status == QueueTicket.STATUS_COLLECTED and current_status != QueueTicket.STATUS_COMPLETED:
        return "Un ticket puo essere ritirato solo dopo essere stato completato in molitura."
    return None


def _minutes_between(start_dt, end_dt):
    if not start_dt or not end_dt:
        return None
    minutes = (end_dt - start_dt).total_seconds() / 60
    if minutes < 0:
        return None
    return round(minutes, 1)


def _avg_or_default(values, default_value):
    cleaned = [v for v in values if v is not None]
    if not cleaned:
        return float(default_value)
    return round(sum(cleaned) / len(cleaned), 1)


def build_operations_insights(now=None):
    now = now or timezone.now()

    tickets = list(
        QueueTicket.objects.select_related("customer", "weighing", "batch")
        .all()
        .order_by("queue_number")
    )
    batches = list(
        MillingBatch.objects.select_related("ticket", "ticket__weighing", "ticket__customer")
        .all()
        .order_by("-started_at")
    )

    weighing_to_queue = [_minutes_between(t.weighing.occurred_at, t.created_at) for t in tickets if t.weighing]
    queue_to_milling = [_minutes_between(b.ticket.created_at, b.started_at) for b in batches if b.ticket and b.started_at]
    milling_duration = [_minutes_between(b.started_at, b.completed_at) for b in batches if b.started_at and b.completed_at]
    total_cycle = [
        _minutes_between(b.ticket.weighing.occurred_at, b.completed_at)
        for b in batches
        if b.ticket and b.ticket.weighing and b.completed_at
    ]

    config = AppConfiguration.get_current()
    avg_weighing_to_queue_actual = _avg_or_default(weighing_to_queue, 15)
    avg_queue_to_milling_actual = _avg_or_default(queue_to_milling, 25)
    avg_milling_minutes_actual = _avg_or_default(milling_duration, 50)

    avg_weighing_to_queue = float(getattr(config, "expected_weighing_to_queue_minutes", avg_weighing_to_queue_actual) or avg_weighing_to_queue_actual)
    avg_queue_to_milling = float(getattr(config, "expected_queue_to_milling_minutes", avg_queue_to_milling_actual) or avg_queue_to_milling_actual)
    avg_milling_minutes = float(getattr(config, "expected_milling_minutes", avg_milling_minutes_actual) or avg_milling_minutes_actual)
    avg_cycle_minutes = _avg_or_default(total_cycle, avg_weighing_to_queue + avg_queue_to_milling + avg_milling_minutes)

    completed_with_duration = [
        b for b in batches if b.started_at and b.completed_at and _minutes_between(b.started_at, b.completed_at)
    ]
    total_liters = sum(float(b.oil_liters or 0) for b in completed_with_duration)
    total_milling_hours = sum(_minutes_between(b.started_at, b.completed_at) for b in completed_with_duration) / 60 if completed_with_duration else 0
    throughput_lph_actual = round(total_liters / total_milling_hours, 2) if total_milling_hours > 0 else 0

    # compute kg throughput and estimated revenue for completed batches
    total_kg_processed = 0
    for b in completed_with_duration:
        try:
            olives = float(getattr(b.ticket, "olives_kg", 0) or 0)
        except Exception:
            olives = 0
        total_kg_processed += olives

    throughput_kgph_actual = round(total_kg_processed / total_milling_hours, 2) if total_milling_hours > 0 else 0

    period_start = timezone.localtime(now).date() - timedelta(days=13)
    period_rows = []
    for offset in range(14):
        day = period_start + timedelta(days=offset)
        day_weighings = [
            ticket.weighing for ticket in tickets
            if ticket.weighing and ticket.weighing.is_validated
            and timezone.localtime(ticket.weighing.occurred_at).date() == day
        ]
        day_batches = [
            batch for batch in completed_with_duration
            if timezone.localtime(batch.completed_at).date() == day
        ]
        period_rows.append({
            "date": day.isoformat(),
            "label": day.strftime("%d/%m"),
            "kg": round(sum(float(item.net_kg or 0) for item in day_weighings), 2),
            "milling_kg": round(sum(float(item.ticket.olives_kg or 0) for item in day_batches), 2),
            "oil_liters": round(sum(float(item.oil_liters or 0) for item in day_batches), 2),
            "completed_count": len(day_batches),
        })

    config = AppConfiguration.get_current()
    milling_capacity = max(1, getattr(config, "milling_capacity", 1))
    throughput_lph = throughput_lph_actual

    # estimated revenue based on configured prices per kg
    try:
        member_price = float(getattr(config, "member_price_per_kg", 0) or 0)
        non_member_price = float(getattr(config, "non_member_price_per_kg", 0) or 0)
    except Exception:
        member_price = 0
        non_member_price = 0

    estimated_revenue_total = 0
    for b in completed_with_duration:
        customer = getattr(b.ticket, "customer", None)
        olives = float(getattr(b.ticket, "olives_kg", 0) or 0)
        price = member_price if (customer and getattr(customer, "is_member", False)) else non_member_price
        estimated_revenue_total += olives * price

    milling_now = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_MILLING],
        key=lambda t: t.queue_number,
    )
    active_milling_count = len(milling_now)
    free_slots = max(milling_capacity - active_milling_count, 0)

    next_slot_minutes = 0
    if milling_now:
        remaining_times = []
        for t in milling_now:
            batch = getattr(t, "batch", None)
            if batch and batch.started_at:
                elapsed = _minutes_between(batch.started_at, now) or 0
                remaining_times.append(max(round(avg_milling_minutes - elapsed, 1), 0))
            else:
                remaining_times.append(avg_milling_minutes)
        next_slot_minutes = min(remaining_times) if remaining_times else 0

    queued_tickets = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_QUEUED],
        key=lambda t: t.queue_number,
    )

    predictions = []
    for index, ticket in enumerate(queued_tickets):
        if free_slots > 0 and index < free_slots:
            wait_minutes = 0
        elif free_slots > 0:
            wait_minutes = next_slot_minutes + avg_milling_minutes * math.ceil((index - free_slots + 1) / milling_capacity)
        else:
            wait_minutes = next_slot_minutes + avg_milling_minutes * math.ceil((index + 1) / milling_capacity)
        eta_start = now + timedelta(minutes=wait_minutes)
        eta_complete = eta_start + timedelta(minutes=avg_milling_minutes)

        from_weighing_to_start = None
        if ticket.weighing:
            from_weighing_to_start = _minutes_between(ticket.weighing.occurred_at, eta_start)

        predictions.append(
            {
                "ticket_id": ticket.id,
                "queue_number": ticket.queue_number,
                "customer_number": ticket.customer.customer_number,
                "customer_name": ticket.customer.full_name,
                "estimated_wait_minutes": round(wait_minutes, 1),
                "estimated_start_at": eta_start.isoformat(),
                "estimated_end_at": eta_complete.isoformat(),
                "estimated_total_from_weighing_minutes": from_weighing_to_start,
            }
        )

    return {
        "kpis": {
            "avg_weighing_to_queue_minutes": avg_weighing_to_queue,
            "avg_queue_to_milling_minutes": avg_queue_to_milling,
            "avg_milling_minutes": avg_milling_minutes,
            "avg_total_cycle_minutes": avg_cycle_minutes,
            "throughput_liters_per_hour": throughput_lph,
            "throughput_kg_per_hour_actual": throughput_kgph_actual,
            "avg_weighing_to_queue_minutes_actual": avg_weighing_to_queue_actual,
            "avg_queue_to_milling_minutes_actual": avg_queue_to_milling_actual,
            "avg_milling_minutes_actual": avg_milling_minutes_actual,
            "throughput_liters_per_hour_actual": throughput_lph_actual,
            "expected_kg_per_hour": float(getattr(config, "expected_kg_per_hour", 0) or 0),
            "expected_kg_per_day": float(getattr(config, "expected_kg_per_day", 0) or 0),
        },
        "queue_snapshot": {
            "queued": len(queued_tickets),
            "milling": len(milling_now),
            "milling_capacity": milling_capacity,
            "free_milling_slots": free_slots,
            "predicted_next_start_in_minutes": 0 if free_slots > 0 and queued_tickets else round(predictions[0]["estimated_wait_minutes"], 1) if predictions else 0,
        },
        "predictions": predictions,
        "charts": {
            "period_weights": period_rows,
            "period_milling": period_rows,
            "period_oil": period_rows,
        },
    }


def health(request):
    return JsonResponse({"status": "ok", "timestamp": timezone.now().isoformat()})


def home(request):
    return JsonResponse(
        {
            "name": "Oil Mill Backend",
            "health": "/healthz",
            "api": "/api/v1/",
            "admin": "/admin/",
        }
    )


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = [
        "customer_number",
        "legacy_id",
        "legacy_code",
        "tax_code",
        "vat_number",
        "phone",
        "mobile",
        "is_member",
        "conferitore",
        "city",
        "province",
        "country_code",
    ]
    search_fields = [
        "customer_number",
        "full_name",
        "first_name",
        "middle_name",
        "last_name",
        "phone",
        "mobile",
        "tax_code",
        "vat_number",
        "address",
        "street_type",
        "street_name",
        "street_number",
        "residence",
        "city",
        "badge",
    ]
    ordering_fields = [
        "customer_number",
        "full_name",
        "first_name",
        "last_name",
        "city",
        "province",
        "tax_code",
        "vat_number",
        "created_at",
    ]
    ordering = ["customer_number"]

    def _require_customer_read(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT):
            return _role_forbidden("Permessi insufficienti per visualizzare i clienti.")
        return None

    def _require_customer_manage(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Solo superuser, amministratori e ufficio possono modificare i clienti.")
        return None

    def get_queryset(self):
        queryset = Customer.objects.all()
        request = getattr(self, "request", None)
        if request is None:
            return queryset

        quick_filter = (request.query_params.get("quick_filter") or "").strip().lower()
        if quick_filter == "missing_fiscal":
            queryset = queryset.filter(tax_code="", vat_number="")
        elif quick_filter == "missing_mobile":
            queryset = queryset.filter(mobile="")
        elif quick_filter == "missing_email":
            queryset = queryset.filter(email="")

        needs_correction_raw = request.query_params.get("needs_correction")
        correction_code = (request.query_params.get("correction_code") or "").strip().lower()
        if needs_correction_raw is not None:
            try:
                needs_correction = _parse_bool(needs_correction_raw)
            except ValueError:
                needs_correction = False
            if needs_correction:
                queryset = _filter_customers_by_quality(queryset, correction_code=correction_code or None)
            elif correction_code:
                queryset = queryset.exclude(id__in=_filter_customers_by_quality(queryset, correction_code=correction_code).values_list("id", flat=True))
        elif correction_code:
            queryset = _filter_customers_by_quality(queryset, correction_code=correction_code)

        return queryset

    def list(self, request, *args, **kwargs):
        err = self._require_customer_read(request)
        if err:
            return err
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_customer_read(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    def perform_create(self, serializer):
        customer_number = (serializer.validated_data.get("customer_number") or "").strip()
        if customer_number:
            serializer.save()
            return
        serializer.save(customer_number=next_customer_number_value())

    def destroy(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError as e:
            # Build a user-friendly message without exposing Python exception reprs
            protected = getattr(e, 'protected_objects', None)
            related_names = set()
            try:
                if protected:
                    for obj in protected:
                        model = getattr(obj, '_meta', None)
                        if model is not None:
                            related_names.add(str(model.verbose_name).title())
            except Exception:
                related_names = set()

            if related_names:
                names_str = ', '.join(sorted(related_names))
                msg = f"Impossibile cancellare il cliente perché è referenziato da altri record: {names_str}. Rimuovere o dissociare questi riferimenti e riprovare."
            else:
                msg = "Impossibile cancellare il cliente perché è referenziato da altri record. Rimuovere o dissociare i riferimenti e riprovare."

            return Response({"detail": msg}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"], url_path="next-number")
    def next_number(self, request):
        return Response({"next_customer_number": next_customer_number_value()})


class QueueTicketViewSet(viewsets.ModelViewSet):
    queryset = QueueTicket.objects.select_related("customer", "batch").all()
    serializer_class = QueueTicketSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["status", "queue_number", "customer__customer_number"]

    def perform_create(self, serializer):
        customer = serializer.validated_data.get("customer")
        if customer:
            due_date = _compute_milling_due_date(customer, AppConfiguration.get_current())
            serializer.save(milling_due_date=due_date)
            return
        serializer.save()

    def list(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="start-milling")
    def start_milling(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err
        ticket = self.get_object()
        transition_error = _queue_transition_error(ticket, QueueTicket.STATUS_MILLING)
        if transition_error:
            return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)
        config = AppConfiguration.get_current()
        capacity = max(1, getattr(config, "milling_capacity", 1))
        current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=pk).count()
        if current_milling >= capacity:
            return Response(
                {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ticket.status = QueueTicket.STATUS_MILLING
        ticket.save(update_fields=["status", "updated_at"])
        if not hasattr(ticket, "batch"):
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=0)
        return Response({"status": "milling", "ticket_id": ticket.id})

    def _require_queue_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET):
            return _role_forbidden("Solo superuser, amministratori e operatori coda possono eseguire questa azione.")
        return None

    def _cleanup_old_audit_events(self):
        config = AppConfiguration.get_current()
        retention_days = getattr(config, "audit_history_days", 0)
        if retention_days is None or retention_days < 0:
            return
        cutoff = timezone.now() - timedelta(days=retention_days)
        AuditEvent.objects.filter(created_at__lt=cutoff).delete()

    @action(detail=False, methods=["post"], url_path="enqueue-customer")
    def enqueue_customer(self, request):
        err = self._require_queue_manager(request)
        if err:
            return err

        customer_id = request.data.get("customer_id")
        olives_kg = request.data.get("olives_kg", 0)

        if not customer_id:
            return Response({"detail": "customer_id obbligatorio"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            customer = Customer.objects.get(pk=customer_id)
        except Customer.DoesNotExist:
            return Response({"detail": "Cliente non trovato"}, status=status.HTTP_404_NOT_FOUND)

        max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
        due_date = _compute_milling_due_date(customer, AppConfiguration.get_current())
        ticket = QueueTicket.objects.create(
            customer=customer,
            queue_number=max_queue + 1,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=olives_kg,
            milling_due_date=due_date,
        )
        _record_audit_event(
            "queue.enqueued",
            {
                "ticket_id": ticket.id,
                "customer_number": customer.customer_number,
                "queue_number": ticket.queue_number,
                "status": ticket.status,
                "performed_by": _get_request_username(request),
                "auto_enqueue": False,
            },
        )
        # Return created ticket info so callers (UI) can consume id/queue_number
        return Response({
            "id": ticket.id,
            "queue_ticket_id": ticket.id,
            "queue_number": ticket.queue_number,
            "status": ticket.status,
        }, status=status.HTTP_201_CREATED)




    @action(detail=False, methods=["get"], url_path="history")
    def history(self, request):
        err = self._require_queue_manager(request)
        if err:
            return err

        self._cleanup_old_audit_events()

        limit = min(int(request.query_params.get("limit", 40)), 100)
        config = AppConfiguration.get_current()
        cutoff = timezone.now() - timedelta(days=getattr(config, "audit_history_days", 0))
        qs = AuditEvent.objects.filter(event_type__startswith="queue.")
        if getattr(config, "audit_history_days", None) is not None:
            qs = qs.filter(created_at__gte=cutoff)
        events = qs.order_by("-created_at")[:limit]
        return Response([
            {
                "id": event.id,
                "event_type": event.event_type,
                "payload": event.payload,
                "created_at": event.created_at,
            }
            for event in events
        ])

    @action(detail=False, methods=["post"], url_path="undo")
    def undo(self, request):
        err = self._require_queue_manager(request)
        if err:
            return err

        event_id = request.data.get("event_id")
        ticket_id = request.data.get("ticket_id")

        if not event_id and ticket_id is None:
            return Response({"detail": "event_id o ticket_id obbligatorio."}, status=status.HTTP_400_BAD_REQUEST)

        event = None
        if event_id:
            try:
                event = AuditEvent.objects.get(pk=event_id)
            except AuditEvent.DoesNotExist:
                return Response({"detail": "Evento non trovato"}, status=status.HTTP_404_NOT_FOUND)
        else:
            try:
                ticket_id = int(ticket_id)
            except (TypeError, ValueError):
                return Response({"detail": "ticket_id non valido."}, status=status.HTTP_400_BAD_REQUEST)
            event = AuditEvent.objects.filter(
                event_type__startswith="queue.",
                payload__ticket_id=ticket_id,
            ).order_by("-created_at").first()
            if event is None:
                return Response({"detail": "Nessun evento coda annullabile trovato per questo ticket."}, status=status.HTTP_404_NOT_FOUND)

        if not event.event_type.startswith("queue."):
            return Response({"detail": "Solo eventi coda possono essere annullati."}, status=status.HTTP_400_BAD_REQUEST)

        if event.event_type == "queue.enqueued":
            ticket_id = event.payload.get("ticket_id")
            if ticket_id is None:
                return Response({"detail": "Evento mancante ticket_id."}, status=status.HTTP_400_BAD_REQUEST)
            ticket = QueueTicket.objects.filter(pk=ticket_id).first()
            if ticket is None:
                return Response({"detail": "Ticket non trovato o già rimosso."}, status=status.HTTP_404_NOT_FOUND)
            if ticket.status != QueueTicket.STATUS_QUEUED:
                return Response({"detail": "Solo ticket in coda possono essere annullati."}, status=status.HTTP_400_BAD_REQUEST)
            ticket.delete()
            _record_audit_event(
                "queue.undo.enqueued",
                {
                    "ticket_id": ticket_id,
                    "performed_by": _get_request_username(request),
                },
            )
            return Response({"detail": "Inserimento in coda annullato."})

        if event.event_type == "queue.status_changed":
            payload = event.payload or {}
            ticket_id = payload.get("ticket_id")
            previous_status = payload.get("previous_status")
            previous_queue_number = payload.get("previous_queue_number")
            if ticket_id is None or previous_status is None:
                return Response({"detail": "Evento non valido per undo."}, status=status.HTTP_400_BAD_REQUEST)
            ticket = QueueTicket.objects.filter(pk=ticket_id).first()
            if ticket is None:
                return Response({"detail": "Ticket non trovato."}, status=status.HTTP_404_NOT_FOUND)
            current_status = ticket.status
            ticket.status = previous_status
            if previous_queue_number is not None:
                ticket.queue_number = previous_queue_number
            ticket.save(update_fields=["status", "queue_number", "updated_at"])
            if previous_status == QueueTicket.STATUS_QUEUED and current_status == QueueTicket.STATUS_MILLING:
                if hasattr(ticket, "batch"):
                    ticket.batch.delete()
            _record_audit_event(
                "queue.undo.status_changed",
                {
                    "ticket_id": ticket.id,
                    "performed_by": _get_request_username(request),
                    "restored_status": previous_status,
                    "restored_queue_number": previous_queue_number,
                },
            )
            return Response({"detail": "Stato ticket ripristinato."})

        if event.event_type == "queue.removed":
            payload = event.payload or {}
            ticket_id = payload.get("ticket_id")
            if ticket_id is None:
                return Response({"detail": "Evento non valido per undo."}, status=status.HTTP_400_BAD_REQUEST)
            if QueueTicket.objects.filter(pk=ticket_id).exists():
                return Response({"detail": "Il ticket esiste già."}, status=status.HTTP_400_BAD_REQUEST)
            customer = Customer.objects.filter(customer_number=payload.get("customer_number")).first()
            if customer is None:
                return Response({"detail": "Cliente originale non trovato."}, status=status.HTTP_400_BAD_REQUEST)
            queue_number = payload.get("queue_number") or (QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0) + 1
            ticket = QueueTicket.objects.create(
                id=ticket_id,
                customer=customer,
                queue_number=queue_number,
                status=payload.get("status", QueueTicket.STATUS_QUEUED),
                olives_kg=Decimal(str(payload.get("olives_kg", 0))),
                milling_due_date=payload.get("milling_due_date"),
            )
            _record_audit_event(
                "queue.undo.removed",
                {
                    "ticket_id": ticket.id,
                    "performed_by": _get_request_username(request),
                },
            )
            return Response({"detail": "Ticket rimosso ripristinato."})

        return Response({"detail": "Questo tipo di evento non è annullabile."}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=["get"], url_path="suggestions")
    def suggestions(self, request):
        """Return a FIFO-ordered list of customers with validated weighings
        that are not yet in the queue. Aggregates total kg and earliest validated time.
        """
        from django.db.models import Sum, Min, Count

        qs = Weighing.objects.filter(is_validated=True, queue_ticket__isnull=True, customer__isnull=False)
        agg = (
            qs.values("customer")
            .annotate(
                total_kg=Sum("net_kg"),
                first_validated=Min("validated_at"),
                first_weighing_id=Min("id"),
                weighings_count=Count("id"),
            )
            .order_by("first_validated")[:20]
        )

        config = AppConfiguration.get_current()
        customer_ids = [item["customer"] for item in agg]
        customers = {c.id: c for c in Customer.objects.filter(id__in=customer_ids)}

        results = []
        for item in agg:
            cid = item["customer"]
            cust = customers.get(cid)
            if not cust:
                continue
            first_validated = item.get("first_validated")
            due_date = None
            is_overdue = False
            if first_validated is not None:
                due_date = first_validated + timedelta(days=config.milling_due_days)
                is_overdue = due_date <= timezone.now()
            results.append(
                {
                    "customer_id": cid,
                    "customer_number": cust.customer_number,
                    "full_name": cust.full_name,
                    "total_kg": float(item.get("total_kg") or 0),
                    "first_validated": first_validated,
                    "weighing_id": item.get("first_weighing_id"),
                    "weighings_count": item.get("weighings_count", 0),
                    "due_date": due_date,
                    "is_overdue": is_overdue,
                }
            )

        return Response(results)

    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        ticket = self.get_object()
        next_status = (request.data.get("status") or "").strip()

        allowed = {value for value, _label in QueueTicket.STATUS_CHOICES}
        if next_status not in allowed:
            return Response({"detail": "Stato non valido"}, status=status.HTTP_400_BAD_REQUEST)

        transition_error = _queue_transition_error(ticket, next_status)
        if transition_error:
            return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)

        current_status = ticket.status
        previous_status = ticket.status
        previous_queue_number = ticket.queue_number
        if next_status == QueueTicket.STATUS_QUEUED:
            batch = getattr(ticket, "batch", None)
            if batch:
                batch.delete()

            if current_status != QueueTicket.STATUS_QUEUED:
                max_queue = QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).aggregate(max_num=Max("queue_number"))["max_num"] or 0
                ticket.queue_number = max_queue + 1

        if next_status == QueueTicket.STATUS_MILLING:
            config = AppConfiguration.get_current()
            capacity = max(1, getattr(config, "milling_capacity", 1))
            current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=ticket.pk).count()
            if current_milling >= capacity:
                return Response(
                    {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        ticket.status = next_status
        save_fields = ["status", "updated_at"]
        if next_status == QueueTicket.STATUS_QUEUED and current_status != QueueTicket.STATUS_QUEUED:
            save_fields.append("queue_number")
        ticket.save(update_fields=save_fields)

        _record_audit_event(
            "queue.status_changed",
            {
                "ticket_id": ticket.id,
                "customer_number": ticket.customer.customer_number,
                "previous_status": previous_status,
                "current_status": ticket.status,
                "previous_queue_number": previous_queue_number,
                "current_queue_number": ticket.queue_number,
                "performed_by": _get_request_username(request),
            },
        )

        if next_status == QueueTicket.STATUS_MILLING and not hasattr(ticket, "batch"):
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=0)
        if next_status == QueueTicket.STATUS_COMPLETED and hasattr(ticket, "batch"):
            batch = ticket.batch
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                oil_liters = request.data.get("oil_liters")
                oil_yield_l_per_kg = request.data.get("oil_yield_l_per_kg")
                if oil_liters is not None or oil_yield_l_per_kg is not None:
                    batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield_l_per_kg)
                batch.save(update_fields=["completed_at", "oil_liters", "oil_yield_l_per_kg"])

        return Response({"status": ticket.status, "ticket_id": ticket.id})

    @action(detail=True, methods=["post"], url_path="remove")
    def remove(self, request, pk=None):
        ticket = self.get_object()
        payload = {
            "ticket_id": ticket.id,
            "customer_number": ticket.customer.customer_number,
            "queue_number": ticket.queue_number,
            "status": ticket.status,
            "olives_kg": float(ticket.olives_kg or 0),
            "milling_due_date": ticket.milling_due_date.isoformat() if ticket.milling_due_date else None,
            "performed_by": _get_request_username(request),
        }
        batch = getattr(ticket, "batch", None)
        if batch:
            payload["batch"] = {
                "started_at": batch.started_at.isoformat() if batch.started_at else None,
                "completed_at": batch.completed_at.isoformat() if batch.completed_at else None,
                "oil_liters": float(batch.oil_liters or 0),
                "oil_yield_l_per_kg": float(batch.oil_yield_l_per_kg) if batch.oil_yield_l_per_kg is not None else None,
            }
            batch.delete()
        _record_audit_event("queue.removed", payload)
        ticket.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the current milling ticket (if any) and start as many queued tickets as available capacity."""
        config = AppConfiguration.get_current()
        capacity = max(1, getattr(config, "milling_capacity", 1))

        milling_tickets = list(
            QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING)
            .order_by("queue_number")
        )
        completed_ticket = None
        if milling_tickets:
            completed_ticket = milling_tickets[0]
            completed_ticket.status = QueueTicket.STATUS_COMPLETED
            completed_ticket.save(update_fields=["status", "updated_at"])
            batch = getattr(completed_ticket, "batch", None)
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                batch.save(update_fields=["completed_at"])

        active_milling = milling_tickets[1:] if completed_ticket else milling_tickets
        available_slots = max(capacity - len(active_milling), 0)
        started = []

        if available_slots > 0:
            next_tickets = list(
                QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED)
                .order_by("queue_number")[:available_slots]
            )
            for ticket in next_tickets:
                ticket.status = QueueTicket.STATUS_MILLING
                ticket.save(update_fields=["status", "updated_at"])
                MillingBatch.objects.get_or_create(
                    ticket=ticket,
                    defaults={"started_at": timezone.now(), "oil_liters": 0},
                )
                started.append(ticket)

        if completed_ticket and hasattr(completed_ticket, "batch"):
            batch = completed_ticket.batch
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                oil_liters = request.data.get("oil_liters")
                oil_yield_l_per_kg = request.data.get("oil_yield_l_per_kg")
                if oil_liters is not None or oil_yield_l_per_kg is not None:
                    batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield_l_per_kg)
                batch.save(update_fields=["completed_at", "oil_liters", "oil_yield_l_per_kg"])

        if not completed_ticket and not started:
            return Response(
                {
                    "detail": "Nessun ticket in coda da avanzare.",
                    "completed_id": None,
                    "started_ids": [],
                },
                status=status.HTTP_200_OK,
            )

        _record_audit_event(
            "queue.advance",
            {
                "completed_id": completed_ticket.id if completed_ticket else None,
                "started_ids": [ticket.id for ticket in started],
                "started_queue_numbers": [ticket.queue_number for ticket in started],
                "performed_by": _get_request_username(request),
            },
        )

        return Response(
            {
                "completed_id": completed_ticket.id if completed_ticket else None,
                "started_ids": [ticket.id for ticket in started],
                "started_queue_numbers": [ticket.queue_number for ticket in started],
                "started_customers": [ticket.customer.full_name for ticket in started],
                "milling_capacity": capacity,
                "active_milling": len(active_milling) + len(started),
            },
            status=status.HTTP_200_OK,
        )


class RoleProtectedModelViewSet(viewsets.ModelViewSet):
    read_roles = ()
    write_roles = ()

    def _require_roles(self, request, roles, action_name):
        if not _has_any_role(request.user, *roles):
            return _role_forbidden(f"Permessi insufficienti per {action_name}.")
        return None

    def list(self, request, *args, **kwargs):
        err = self._require_roles(request, self.read_roles, "visualizzare questi dati")
        return err or super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_roles(request, self.read_roles, "visualizzare questi dati")
        return err or super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "creare questi dati")
        return err or super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "modificare questi dati")
        return err or super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "modificare questi dati")
        return err or super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "eliminare questi dati")
        return err or super().destroy(request, *args, **kwargs)


class MillingBatchViewSet(RoleProtectedModelViewSet):
    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET)
    write_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_TABLET)


class StorageTankViewSet(RoleProtectedModelViewSet):
    queryset = StorageTank.objects.prefetch_related("movements").all()
    serializer_class = StorageTankSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles


class TankMovementViewSet(RoleProtectedModelViewSet):
    queryset = TankMovement.objects.select_related("storage_tank", "milling_batch", "milling_batch__ticket", "milling_batch__ticket__customer").all()
    serializer_class = TankMovementSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles
    filterset_fields = ["storage_tank", "movement_type"]


class WeighingViewSet(viewsets.ModelViewSet):
    queryset = Weighing.objects.select_related("customer", "validated_by").all()
    serializer_class = WeighingSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["source", "customer__customer_number", "movement_type", "is_validated"]

    def _require_weighings_access(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_FORKLIFT):
            return _role_forbidden("Permessi insufficienti per accedere alle pesate.")
        return None

    def list(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err

        source = (request.data.get("source") or "").strip().lower()
        is_manual_source = source in {"", "manual"}
        if is_manual_source and not request.data.get("customer_id"):
            return Response(
                {"detail": "Non e possibile creare manualmente una pesata senza cliente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="assign-customer")
    def assign_customer(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err

        weighing = self.get_object()
        if weighing.is_validated:
            return Response(
                {"detail": "Non puoi modificare il cliente di una pesata validata."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        customer = None
        customer_id = request.data.get("customer_id")
        create_customer_payload = request.data.get("create_customer")

        if customer_id is not None:
            try:
                customer = Customer.objects.get(pk=customer_id)
            except Customer.DoesNotExist:
                return Response({"detail": "Cliente non trovato."}, status=status.HTTP_404_NOT_FOUND)
        elif isinstance(create_customer_payload, dict):
            customer_serializer = CustomerSerializer(data=create_customer_payload, context={"request": request})
            customer_serializer.is_valid(raise_exception=True)
            customer_number = (customer_serializer.validated_data.get("customer_number") or "").strip()
            if customer_number:
                customer = customer_serializer.save()
            else:
                customer = customer_serializer.save(customer_number=next_customer_number_value())
        else:
            return Response(
                {"detail": "Fornire customer_id oppure create_customer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        weighing.customer = customer
        weighing.save(update_fields=["customer"])
        _record_audit_event(
            "weighing.customer_assigned",
            {
                "weighing_id": weighing.id,
                "customer_number": customer.customer_number,
                "performed_by": _get_request_username(request),
            },
        )
        return Response(WeighingSerializer(weighing).data)

    def destroy(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=["post"], url_path="manual")
    def manual_create(self, request):
        err = self._require_weighings_access(request)
        if err:
            return err
        serializer = WeighingManualCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        weighing = serializer.save()
        # ensure applied price is set on manual creates if not provided
        try:
            if getattr(weighing, 'applied_price_per_kg', None) is None:
                config = AppConfiguration.get_current()
                default_price = float(getattr(config, 'member_price_per_kg', 0) or 0) if (weighing.customer and getattr(weighing.customer, 'is_member', False)) else float(getattr(config, 'non_member_price_per_kg', 0) or 0)
                weighing.applied_price_per_kg = default_price
                weighing.save(update_fields=['applied_price_per_kg'])
        except Exception:
            pass
        return Response(WeighingSerializer(weighing).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="validate")
    def validate_weighing(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        if weighing.customer is None:
            return Response(
                {"detail": "Impossibile validare: la pesata non ha un cliente associato."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        weighing.is_validated = True
        weighing.validated_at = timezone.now()
        weighing.validated_by = request.user if request.user.is_authenticated else None
        # if weighing doesn't have an applied price, set default from app config
        try:
            config = AppConfiguration.get_current()
            default_price = float(getattr(config, 'member_price_per_kg', 0) or 0) if (weighing.customer and getattr(weighing.customer, 'is_member', False)) else float(getattr(config, 'non_member_price_per_kg', 0) or 0)
            if getattr(weighing, 'applied_price_per_kg', None) is None:
                weighing.applied_price_per_kg = default_price
        except Exception:
            pass
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by", "applied_price_per_kg"])
        _record_audit_event(
            "weighing.validated",
            {
                "weighing_id": weighing.id,
                "customer_number": weighing.customer.customer_number,
                "net_kg": float(weighing.net_kg),
                "performed_by": _get_request_username(request),
            },
        )

        if AppConfiguration.get_current().auto_enqueue_validated_weighings:
            if not hasattr(weighing, "queue_ticket") or weighing.queue_ticket is None:
                max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
                ticket = QueueTicket.objects.create(
                    customer=weighing.customer,
                    weighing=weighing,
                    queue_number=max_queue + 1,
                    status=QueueTicket.STATUS_QUEUED,
                    olives_kg=weighing.net_kg,
                )
                _record_audit_event(
                    "queue.enqueued",
                    {
                        "ticket_id": ticket.id,
                        "customer_number": ticket.customer.customer_number,
                        "queue_number": ticket.queue_number,
                        "performed_by": _get_request_username(request),
                        "auto_enqueue": True,
                    },
                )

        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="invalidate")
    def invalidate_weighing(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        weighing.is_validated = False
        weighing.validated_at = None
        weighing.validated_by = None
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by"])
        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="enqueue")
    def enqueue(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        if hasattr(weighing, "queue_ticket") and weighing.queue_ticket is not None:
            return Response(
                {"detail": "Weighing already enqueued", "queue_ticket_id": weighing.queue_ticket.id},
                status=status.HTTP_200_OK,
            )

        if weighing.customer is None:
            return Response({"detail": "Cannot enqueue weighing without customer"}, status=status.HTTP_400_BAD_REQUEST)

        if not weighing.is_validated and weighing.source != "manual":
            return Response(
                {"detail": "Solo pesate validate o inserite manualmente possono essere inserite in coda."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
        ticket = QueueTicket.objects.create(
            customer=weighing.customer,
            weighing=weighing,
            queue_number=max_queue + 1,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=weighing.net_kg,
        )
        _record_audit_event(
            "queue.enqueued",
            {
                "ticket_id": ticket.id,
                "customer_number": ticket.customer.customer_number,
                "queue_number": ticket.queue_number,
                "performed_by": _get_request_username(request),
                "auto_enqueue": False,
            },
        )
        return Response({"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number}, status=status.HTTP_201_CREATED)


class AuditEventsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Permessi insufficienti per accedere agli eventi di audit.")
        limit = min(int(request.query_params.get("limit", 100)), 200)
        event_type = request.query_params.get("event_type")
        config = AppConfiguration.get_current()
        qs = AuditEvent.objects.all()
        if event_type:
            qs = qs.filter(event_type=event_type)
        retention_days = getattr(config, "audit_history_days", None)
        if retention_days is not None:
            cutoff = timezone.now() - timedelta(days=retention_days)
            qs = qs.filter(created_at__gte=cutoff)
        events = qs.order_by("-created_at")[:limit]
        return Response([
            {"id": event.id, "event_type": event.event_type, "payload": event.payload, "created_at": event.created_at}
            for event in events
        ])


class WeighingIngestView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = WeighingIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        created_count = 0
        ignored_count = 0

        for item in serializer.validated_data["records"]:
            customer = None
            customer_code = item.get("customer_code")
            if customer_code:
                customer, _ = Customer.objects.get_or_create(
                    customer_number=customer_code,
                    defaults={"full_name": f"Cliente {customer_code}"},
                )

            source_ref = item.get("source_ref", "")
            gross_kg = Decimal(str(item["net_kg"]))
            provided_tare = item.get("tare_kg")
            weighting_config = WeighingConfiguration.get_current()

            if provided_tare is not None:
                tare_kg = Decimal(str(provided_tare))
            else:
                tare_kg = weighting_config.calculate_tare(gross_kg)

            if tare_kg < 0:
                tare_kg = Decimal("0")

            net_kg = gross_kg - tare_kg
            if net_kg < 0:
                net_kg = Decimal("0")

            defaults = {
                "customer": customer,
                "occurred_at": item["occurred_at"],
                "net_kg": net_kg,
                "tare_kg": tare_kg,
                "movement_type": item.get("movement_type", 1),
                "raw": item.get("raw", {}),
            }

            # ensure applied price is set on ingest if not provided by source
            try:
                config = AppConfiguration.get_current()
                member_price = Decimal(str(getattr(config, "member_price_per_kg", 0) or 0))
                non_member_price = Decimal(str(getattr(config, "non_member_price_per_kg", 0) or 0))
                default_price = member_price if (customer and getattr(customer, "is_member", False)) else non_member_price
                defaults["applied_price_per_kg"] = default_price
            except Exception:
                pass

            if source_ref:
                _, created = Weighing.objects.get_or_create(
                    source=item["source"],
                    source_ref=source_ref,
                    defaults=defaults,
                )
                if created:
                    created_count += 1
                else:
                    ignored_count += 1
            else:
                Weighing.objects.create(source=item["source"], source_ref="", **defaults)
                created_count += 1

        return Response(
            {"created": created_count, "ignored": ignored_count},
            status=status.HTTP_201_CREATED,
        )


class ISTATProvinceListView(APIView):
    """
    List all Italian provinces with their region and autocomplete support.
    Supports filtering by code prefix.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, info in ITALIAN_PROVINCES.items():
            if search and not (code.startswith(search) or info["name"].upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": info["name"],
                "region": info["region"],
            })

        # Sort by code
        results.sort(key=lambda x: x["code"])
        return Response(results)


class ISTATCountryListView(APIView):
    """
    List all countries with ISO 3166-1 alpha-2 codes.
    Supports filtering by code prefix or country name.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, name in COUNTRY_CODES.items():
            if search and not (code.startswith(search) or name.upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": name,
            })

        # Sort by name
        results.sort(key=lambda x: x["name"])
        return Response(results)


class ISTATCommuneListView(APIView):
    """
    List ISTAT communes (municipalities).
    Supports filtering by ISTAT code, name, or province code.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        province = request.query_params.get("province", "").upper()
        results = []

        for code, info in ISTAT_COMMUNES.items():
            name = info.get("name", "")
            prov = info.get("province", "")
            if province and prov != province:
                continue
            if search and not (code.startswith(search) or name.upper().startswith(search) or search in name.upper()):
                continue
            results.append({
                "code": code,
                "name": name,
                "province": prov,
            })

        results.sort(key=lambda x: (x["name"], x["code"]))
        return Response(results[:50])


class ISTATProvinceDetailView(APIView):
    """
    Get detailed information about a specific Italian province.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, code):
        province = get_province_info(code)
        if not province:
            return Response(
                {"detail": "Provincia non trovata"},
                status=status.HTTP_404_NOT_FOUND
            )
        return Response({
            "code": code.upper(),
            "name": province["name"],
            "region": province["region"],
        })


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
                "started_at": t.batch.started_at.isoformat() if t.batch and t.batch.started_at else None,
                "oil_liters": float(t.batch.oil_liters or 0) if t.batch else 0,
                "weighing_id": t.weighing_id,
                "completed_at": t.batch.completed_at.isoformat() if t.batch and t.batch.completed_at else None,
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


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
@ensure_csrf_cookie
def auth_state(request):
    has_users = User.objects.exists()
    config = AppConfiguration.get_current()

    if not request.user.is_authenticated:
        return Response(
            {
                "authenticated": False,
                "has_users": has_users,
                "oidc_enabled": config.oidc_enabled,
                "oidc_allow_local_login": config.oidc_allow_local_login,
            }
        )

    profile = _get_or_create_profile(request.user)

    return Response(
        {
            "authenticated": True,
            "has_users": has_users,
            "oidc_enabled": config.oidc_enabled,
            "oidc_allow_local_login": config.oidc_allow_local_login,
            "user": UserProfileSerializer(profile).data,
        }
    )


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def auth_login(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""

    if not username or not password:
        return Response(
            {"detail": "Username e password sono obbligatori."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = authenticate(request, username=username, password=password)
    if user is None:
        return Response(
            {"detail": "Credenziali non valide."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    login(request, user)
    profile = _get_or_create_profile(user)

    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def bootstrap_first_user(request):
    if User.objects.exists():
        return Response(
            {"detail": "Bootstrap disponibile solo quando non esistono utenti."},
            status=status.HTTP_403_FORBIDDEN,
        )

    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    first_name = (request.data.get("first_name") or "").strip()
    last_name = (request.data.get("last_name") or "").strip()

    if not username or not password:
        return Response(
            {"detail": "Username e password sono obbligatori."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if len(password) < 8:
        return Response(
            {"detail": "La password deve avere almeno 8 caratteri."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=username,
                password=password,
                first_name=first_name,
                last_name=last_name,
                is_staff=True,
                is_superuser=True,
            )
            profile, created = UserProfile.objects.get_or_create(
                user=user,
                defaults={
                    "role": UserProfile.ROLE_SUPERUSER,
                    "is_active": True,
                    "notification_preferences": _get_default_preferences_for_role(UserProfile.ROLE_SUPERUSER),
                },
            )
            if not created:
                profile.role = UserProfile.ROLE_SUPERUSER
                profile.is_active = True
                profile.save(update_fields=["role", "is_active", "updated_at"])
    except IntegrityError:
        return Response(
            {"detail": "Errore durante la creazione del profilo utente. Riprova."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    login(request, user)

    return Response({"user": UserProfileSerializer(profile).data}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def auth_logout(request):
    config = AppConfiguration.get_current()
    # perform local logout
    logout(request)

    if config.oidc_enabled and config.oidc_provider_url:
        try:
            provider_info = _discover_oidc_provider(config.oidc_provider_url)
            end_session = provider_info.get('end_session_endpoint') or provider_info.get('logout_endpoint')
            if end_session:
                # try to redirect user to provider logout
                post_logout = config.oidc_login_redirect_url or '/'
                params = {'post_logout_redirect_uri': post_logout}
                logout_url = f"{end_session}?{urlencode(params)}"
                return JsonResponse({'redirect': logout_url})
        except Exception:
            pass

    return Response({"status": "ok"})


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def dashboard_summary(request):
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
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_OFFICE):
        return _role_forbidden("Solo superuser e ufficio possono visualizzare le statistiche.")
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


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def todays_customer_charges(request):
    # only office staff and admins can access revenue/charges
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_OFFICE):
        return Response({"detail": "Solo superuser e staff d'ufficio possono accedere a questa pagina."}, status=status.HTTP_403_FORBIDDEN)

    today = timezone.now().date()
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

        # list weighings for this customer today
        weighings = Weighing.objects.filter(occurred_at__date=today, customer_id=cust_id, is_validated=True).order_by("occurred_at")
        weighings_list = [
            {
                "id": w.id,
                "occurred_at": w.occurred_at.isoformat(),
                    "net_kg": float(w.net_kg),
                    "price_per_kg": float(w.applied_price_per_kg) if getattr(w, 'applied_price_per_kg', None) is not None else price_per_kg,
                    "estimated_price": round(float(w.net_kg) * (float(w.applied_price_per_kg) if getattr(w, 'applied_price_per_kg', None) is not None else price_per_kg), 2),
            }
            for w in weighings
        ]
        # compute amount due summing per-weighing estimated prices (honours per-weighing discounts)
        amount_due = round(sum(w.get('estimated_price', 0) for w in weighings_list), 2)

        customers_summary.append({
            "customer_id": cust_id,
            "customer_number": customer.customer_number if customer else None,
            "customer_name": customer.full_name if customer else None,
            "total_kg": total_kg,
            "price_per_kg": price_per_kg,
            "amount_due": amount_due,
            "weighings": weighings_list,
        })

    return Response({
        "date": today.isoformat(),
        "customers": customers_summary,
    })


class WeighingSettingsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _require_settings_admin(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Solo superuser, amministratori e ufficio possono gestire le impostazioni operative.")
        return None

    def get(self, request):
        err = self._require_settings_admin(request)
        if err:
            return err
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
    permission_classes = [permissions.AllowAny]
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
            "mill_logo_url": request.build_absolute_uri(config.mill_logo.url) if config.mill_logo else "",
            "oidc_enabled": config.oidc_enabled,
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
    """
    Admin-only endpoint to configure the hardware scale reader.
    GET is open (used by the internal socket-reader service).
    PATCH requires admin authentication.
    """
    permission_classes = [permissions.AllowAny]

    def _require_superuser(self, request):
        if not request.user.is_authenticated:
            return Response({"detail": "Autenticazione richiesta."}, status=status.HTTP_401_UNAUTHORIZED)
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
            return _role_forbidden("Solo i superuser possono gestire la configurazione bilancia.")
        return None

    def get(self, request):
        if request.user.is_authenticated:
            err = self._require_superuser(request)
            if err:
                return err
        config = ScaleConfiguration.get_current()
        return Response(ScaleConfigurationSerializer(config).data)

    def patch(self, request):
        err = self._require_superuser(request)
        if err:
            return err
        config = ScaleConfiguration.get_current()
        serializer = ScaleConfigurationSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def oidc_login(request):
    config = AppConfiguration.get_current()
    if not config.oidc_enabled:
        return Response({"detail": "SSO non è abilitato."}, status=status.HTTP_404_NOT_FOUND)

    if not config.oidc_provider_url or not config.oidc_client_id or not config.oidc_client_secret or not config.oidc_callback_url:
        return Response({"detail": "Configurazione SSO incompleta."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        authorization_url = _build_oidc_authorization_url(request, config)
    except Exception as exc:
        return Response({"detail": f"Errore di configurazione OIDC: {exc}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    return redirect(authorization_url)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def oidc_callback(request):
    config = AppConfiguration.get_current()
    if not config.oidc_enabled:
        return Response({"detail": "SSO non è abilitato."}, status=status.HTTP_404_NOT_FOUND)

    state = request.GET.get("state")
    if state != request.session.get("oidc_state"):
        return Response({"detail": "Stato di autenticazione non valido."}, status=status.HTTP_400_BAD_REQUEST)

    code = request.GET.get("code")
    if not code:
        return Response({"detail": "Codice di autorizzazione mancante."}, status=status.HTTP_400_BAD_REQUEST)

    frontend_base = config.oidc_login_redirect_url or "/"

    try:
        token_data = _exchange_oidc_code(config, code)
        access_token = token_data.get("access_token")
        if not access_token:
            raise ValueError("Nessun access token ricevuto dal provider.")

        userinfo = _fetch_oidc_userinfo(config, access_token)
        claims = _get_oidc_claims(token_data, userinfo, config)
        user, action = _resolve_oidc_user(claims, config, request=request)

        if action == "pending_link":
            # Store the claims in session; redirect browser to the confirm-link page.
            # The session key "pending_oidc_link" was already written by _resolve_oidc_user.
            return redirect("{}#/confirm-oidc-link".format(frontend_base.rstrip("/")))

        login(request, user)
    except PermissionError as exc:
        return redirect("{}#/login?oidc_error={}".format(
            frontend_base.rstrip("/"),
            urlencode({"msg": str(exc)}),
        ))
    except Exception as exc:
        return Response({"detail": f"Errore OIDC: {exc}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    return redirect(frontend_base)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def oidc_pending_link(request):
    """
    Return information about a pending OIDC account-link stored in the session.
    The browser is redirected here after a successful SSO flow when the user's
    email matches an existing local account and the policy is 'link_confirm'.
    """
    data = request.session.get("pending_oidc_link")
    if not data:
        return Response({"pending": False})

    claims = data.get("claims", {})
    try:
        existing = User.objects.get(pk=data["existing_user_id"])
    except User.DoesNotExist:
        del request.session["pending_oidc_link"]
        return Response({"pending": False})

    return Response({
        "pending": True,
        "sso_email": (claims.get("email") or "").strip(),
        "sso_name": "{} {}".format(claims.get("given_name", ""), claims.get("family_name", "")).strip(),
        "existing_username": existing.username,
        "existing_email": existing.email,
    })


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def oidc_confirm_link(request):
    """
    Confirm the pending OIDC account link: set oidc_subject on the existing user,
    then log in.
    """
    data = request.session.get("pending_oidc_link")
    if not data:
        return Response({"detail": "Nessun collegamento SSO in sospeso."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        existing = User.objects.get(pk=data["existing_user_id"])
    except User.DoesNotExist:
        del request.session["pending_oidc_link"]
        return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

    profile = _get_or_create_profile(existing)
    profile.oidc_subject = data["oidc_key"]
    profile.save(update_fields=["oidc_subject", "updated_at"])

    config = AppConfiguration.get_current()
    _sync_oidc_attributes(existing, profile, data["claims"], config)

    del request.session["pending_oidc_link"]
    login(request, existing)

    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def oidc_reject_link(request):
    """
    Reject the pending OIDC account link.
    Depending on oidc_auto_create_users:
      - True  → create a new separate SSO account and log in
      - False → deny access
    """
    data = request.session.get("pending_oidc_link")
    if not data:
        return Response({"detail": "Nessun collegamento SSO in sospeso."}, status=status.HTTP_400_BAD_REQUEST)

    del request.session["pending_oidc_link"]

    config = AppConfiguration.get_current()
    if not getattr(config, "oidc_auto_create_users", True):
        return Response(
            {"detail": "Accesso negato: la creazione automatica di account è disabilitata."},
            status=status.HTTP_403_FORBIDDEN,
        )

    claims = data["claims"]
    username = _get_oidc_username(claims)
    if not username:
        return Response({"detail": "Impossibile determinare username SSO."}, status=status.HTTP_400_BAD_REQUEST)

    user, _ = User.objects.get_or_create(username=username)
    user.is_active = True
    profile = _get_or_create_profile(user)
    profile.oidc_subject = data["oidc_key"]
    profile.save(update_fields=["oidc_subject", "updated_at"])
    _sync_oidc_attributes(user, profile, claims, config)

    login(request, user)
    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def app_settings_sync(request):

    # trigger async task
    task = sync_oidc_groups.delay()
    return Response({"task_id": task.id, "status": "scheduled"})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def oidc_discover(request):
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
        return Response({"detail": "Superuser access required"}, status=status.HTTP_403_FORBIDDEN)

    provider_url = (request.data.get("provider_url") or "").strip()
    if not provider_url:
        return Response({"detail": "provider_url obbligatorio"}, status=status.HTTP_400_BAD_REQUEST)

    config = AppConfiguration.get_current()
    last_error = None
    provider_info = None
    resolved_url = None

    for candidate in _oidc_discovery_candidates(provider_url):
        try:
            provider_info = _discover_oidc_provider(candidate)
            resolved_url = candidate
            break
        except Exception as exc:
            last_error = exc

    if provider_info is None:
        return Response({"detail": f"Discovery OIDC fallita: {last_error}"}, status=status.HTTP_400_BAD_REQUEST)

    claims_supported = provider_info.get("claims_supported") or []
    scopes_supported = provider_info.get("scopes_supported") or []

    preferred_group_attr = "groups"
    if isinstance(claims_supported, list):
        if "groups" in claims_supported:
            preferred_group_attr = "groups"
        elif "roles" in claims_supported:
            preferred_group_attr = "roles"
        elif config.oidc_group_attribute:
            preferred_group_attr = config.oidc_group_attribute

    preferred_scopes = ["openid", "email", "profile", preferred_group_attr]
    if isinstance(scopes_supported, list) and scopes_supported:
        preferred_scopes = [scope for scope in preferred_scopes if scope in scopes_supported]
        if "openid" not in preferred_scopes and "openid" in scopes_supported:
            preferred_scopes.insert(0, "openid")

    callback_url = request.build_absolute_uri("/api/v1/auth/oidc/callback/")

    return Response({
        "resolved_discovery_url": resolved_url,
        "issuer": provider_info.get("issuer", ""),
        "authorization_endpoint": provider_info.get("authorization_endpoint", ""),
        "token_endpoint": provider_info.get("token_endpoint", ""),
        "userinfo_endpoint": provider_info.get("userinfo_endpoint", ""),
        "end_session_endpoint": provider_info.get("end_session_endpoint", ""),
        "jwks_uri": provider_info.get("jwks_uri", ""),
        "scopes_supported": scopes_supported,
        "claims_supported": claims_supported,
        "suggested": {
            "oidc_provider_url": resolved_url or provider_url,
            "oidc_callback_url": callback_url,
            "oidc_group_attribute": preferred_group_attr,
            "oidc_scopes": " ".join(preferred_scopes) if preferred_scopes else (config.oidc_scopes or "openid email profile groups"),
        },
    })


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_and_seed(request):
    # Legacy endpoint kept for compatibility; delegates to rich seed mode.
    return debug_seed_test_data(request)


def _debug_require_superuser(request):
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
        return Response({"detail": "Superuser access required"}, status=status.HTTP_403_FORBIDDEN)
    return None


def _debug_wipe_operational_data():
    TankMovement.objects.all().delete()
    StorageTank.objects.all().delete()
    MillingBatch.objects.all().delete()
    QueueTicket.objects.all().delete()
    Weighing.objects.all().delete()
    Customer.objects.all().delete()
    AuditEvent.objects.all().delete()


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_production_clean(request):
    err = _debug_require_superuser(request)
    if err:
        return err

    _debug_wipe_operational_data()

    app_config = AppConfiguration.get_current()
    app_config.expected_kg_per_hour = Decimal('0.00')
    app_config.expected_kg_per_day = Decimal('0.00')
    app_config.save(update_fields=['expected_kg_per_hour', 'expected_kg_per_day', 'updated_at'])

    return Response({
        "status": "production_reset_complete",
        "message": "Database operativo pulito. Nessun dato di test presente.",
        "customers_created": 0,
        "weighings_created": 0,
        "queue_tickets_created": 0,
        "milling_batches_created": 0,
        "storage_tanks_created": 0,
        "tank_movements_created": 0,
    })


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_seed_test_data(request):
    err = _debug_require_superuser(request)
    if err:
        return err

    _debug_wipe_operational_data()

    rng = random.Random(42)
    now = timezone.now()
    app_config = AppConfiguration.get_current()
    member_price = Decimal(str(getattr(app_config, 'member_price_per_kg', 0) or 0))
    non_member_price = Decimal(str(getattr(app_config, 'non_member_price_per_kg', 0) or 0))

    first_names = [
        "Mario", "Lucia", "Anna", "Paolo", "Giulia", "Marco", "Sara", "Franco", "Elena", "Stefano",
        "Lorenzo", "Chiara", "Davide", "Marta", "Giorgio", "Silvia", "Andrea", "Valeria", "Pietro", "Irene",
    ]
    last_names = [
        "Rossi", "Bianchi", "Verdi", "Russo", "Gallo", "Costa", "Ferrari", "Greco", "Marino", "Esposito",
        "Conti", "De Luca", "Longo", "Sala", "Pellegrini", "Moretti", "Barbieri", "Vitale", "Messina", "Orlando",
    ]

    customers = []
    customer_count = 180
    for i in range(customer_count):
        first = first_names[i % len(first_names)]
        last = last_names[(i * 3) % len(last_names)]
        is_member = (i % 4) != 0
        customer = Customer.objects.create(
            customer_number=f"C{i + 1:04d}",
            first_name=first,
            last_name=last,
            full_name=f"{first} {last}",
            tax_code="" if i % 5 == 0 else f"TAX{i + 1:012d}"[:16],
            vat_number="" if i % 5 != 0 else f"{(i + 1):011d}",
            street_type="Via",
            street_name=f"Frantoio {1 + (i % 35)}",
            street_number=str((i % 120) + 1),
            street_snc=False,
            address=f"Via Frantoio {(i % 35) + 1}",
            city="",
            province="",
            is_member=is_member,
        )
        customers.append(customer)

    historical_days = 270
    weighings = []
    queue_tickets = []
    milling_batches = []
    today = timezone.localdate()

    queue_number = 1
    for offset in range(historical_days):
        day = today - timedelta(days=(historical_days - 1 - offset))
        day_base = datetime(day.year, day.month, day.day, 6, 0, 0, tzinfo=now.tzinfo)
        daily_records = 6 + ((offset * 7) % 9)

        for slot in range(daily_records):
            customer = customers[(offset * 13 + slot * 7) % customer_count]
            net_kg = Decimal(str(round(rng.uniform(90, 420), 3)))
            tare_kg = Decimal(str(round(rng.uniform(4.8, 7.5), 3)))
            occurred_at = day_base + timedelta(minutes=slot * 48 + (offset % 9))
            default_price = member_price if customer.is_member else non_member_price

            weighing = Weighing.objects.create(
                customer=customer,
                source="scale",
                source_ref=f"hist-{offset:03d}-{slot:02d}",
                occurred_at=occurred_at,
                net_kg=net_kg,
                tare_kg=tare_kg,
                movement_type=1,
                applied_price_per_kg=default_price,
                is_validated=True,
                validated_at=occurred_at + timedelta(minutes=5),
                validated_by=request.user,
            )
            weighings.append(weighing)

            if offset >= (historical_days - 45):
                if offset >= (historical_days - 1):
                    status_code = QueueTicket.STATUS_QUEUED if slot < 6 else QueueTicket.STATUS_MILLING if slot < 8 else QueueTicket.STATUS_COMPLETED
                else:
                    status_code = QueueTicket.STATUS_COLLECTED if slot % 4 == 0 else QueueTicket.STATUS_COMPLETED

                ticket = QueueTicket.objects.create(
                    customer=customer,
                    weighing=weighing,
                    queue_number=queue_number,
                    status=status_code,
                    olives_kg=net_kg,
                    milling_due_date=occurred_at + timedelta(days=int(app_config.milling_due_days or 4)),
                )
                queue_tickets.append(ticket)
                queue_number += 1

                if status_code in {QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED}:
                    liters = (net_kg * Decimal(str(round(rng.uniform(0.12, 0.19), 3)))).quantize(Decimal('0.01'))
                    batch = MillingBatch.objects.create(
                        ticket=ticket,
                        started_at=occurred_at + timedelta(hours=2),
                        completed_at=(occurred_at + timedelta(hours=4)) if status_code != QueueTicket.STATUS_MILLING else None,
                        oil_liters=liters,
                        oil_yield_l_per_kg=(liters / net_kg).quantize(Decimal('0.001')) if net_kg > 0 else None,
                        notes="Seed storico validato",
                    )
                    milling_batches.append(batch)

    tanks = [
        StorageTank.objects.create(
            code="T001",
            name="Botte Nord",
            capacity_liters=Decimal("1200.00"),
            material="Acciaio inox",
            location="Magazzino nord",
            status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T002",
            name="Botte Sud",
            capacity_liters=Decimal("900.00"),
            material="Acciaio inox",
            location="Magazzino sud",
            status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T003",
            name="Botte Riserva",
            capacity_liters=Decimal("700.00"),
            material="Acciaio inox",
            location="Magazzino est",
            status=StorageTank.STATUS_AVAILABLE,
        ),
    ]

    tank_movements_created = 0
    for idx, batch in enumerate(milling_batches[:140]):
        tank = tanks[idx % len(tanks)]
        TankMovement.objects.create(
            storage_tank=tank,
            milling_batch=batch,
            movement_type=TankMovement.TYPE_LOAD,
            liters=batch.oil_liters,
            moved_at=batch.completed_at or batch.started_at or now,
            notes="Carico da seed storico",
        )
        tank_movements_created += 1

    if weighings:
        recent_total_kg = sum(float(w.net_kg) for w in weighings[-60:])
        app_config.expected_kg_per_day = Decimal(str(round(recent_total_kg / 60.0, 2)))
        app_config.expected_kg_per_hour = (app_config.expected_kg_per_day / Decimal('12')).quantize(Decimal('0.01'))
    else:
        app_config.expected_kg_per_day = Decimal('0.00')
        app_config.expected_kg_per_hour = Decimal('0.00')
    app_config.save(update_fields=['expected_kg_per_day', 'expected_kg_per_hour', 'updated_at'])

    return Response({
        "status": "seed_complete",
        "mode": "test_extended",
        "message": "Dataset test esteso creato con storico validato.",
        "customers_created": len(customers),
        "weighings_created": len(weighings),
        "validated_weighings_created": len(weighings),
        "queue_tickets_created": len(queue_tickets),
        "milling_batches_created": len(milling_batches),
        "storage_tanks_created": len(tanks),
        "tank_movements_created": tank_movements_created,
        "historical_days": historical_days,
    })


class UserManagementViewSet(viewsets.ViewSet):
    """
    Superuser/admin viewset for listing, creating, updating role/status, and deleting users.
    Admin cannot manage superuser accounts and cannot grant superuser role.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _require_user_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN):
            return _role_forbidden("Solo superuser e administrator possono gestire gli utenti.")
        return None

    def _is_superuser_actor(self, request):
        return _has_any_role(request.user, UserProfile.ROLE_SUPERUSER)

    def _can_manage_target(self, request, target_profile):
        if self._is_superuser_actor(request):
            return True
        return target_profile.role != UserProfile.ROLE_SUPERUSER

    def list(self, request):
        err = self._require_user_manager(request)
        if err:
            return err
        profiles = UserProfile.objects.select_related("user").all().order_by("user__username")
        serializer = UserProfileSerializer(profiles, many=True)
        return Response(serializer.data)

    def create(self, request):
        err = self._require_user_manager(request)
        if err:
            return err

        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        requested_role = data.get("role", UserProfile.ROLE_VIEWER)
        if (not self._is_superuser_actor(request)) and requested_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono creare superuser.")

        if User.objects.filter(username=data["username"]).exists():
            return Response({"detail": "Username già in uso."}, status=status.HTTP_400_BAD_REQUEST)

        new_user = User.objects.create_user(
            username=data["username"],
            password=data["password"],
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        profile, _ = UserProfile.objects.get_or_create(user=new_user, defaults={"role": UserProfile.ROLE_VIEWER})
        profile.role = requested_role
        new_user.is_superuser = profile.role == UserProfile.ROLE_SUPERUSER
        new_user.is_staff = profile.role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
        new_user.save(update_fields=["is_superuser", "is_staff"])
        profile.save(update_fields=["role", "updated_at"])
        _record_audit_event("user.created", {"username": new_user.username, "role": profile.role, "performed_by": _get_request_username(request)})
        return Response(UserProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="update-role")
    def update_role(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        allowed_roles = {choice[0] for choice in UserProfile.ROLE_CHOICES}
        new_role = request.data.get("role", "").strip()
        if new_role and new_role not in allowed_roles:
            return Response({"detail": f"Ruolo non valido. Valori ammessi: {', '.join(sorted(allowed_roles))}"}, status=status.HTTP_400_BAD_REQUEST)

        if (not self._is_superuser_actor(request)) and new_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono assegnare il ruolo superuser.")

        if new_role:
            previous_role = profile.role
            profile.role = new_role
            profile.user.is_superuser = new_role == UserProfile.ROLE_SUPERUSER
            profile.user.is_staff = new_role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
            profile.user.save(update_fields=["is_superuser", "is_staff"])
            _record_audit_event("user.role_changed", {"username": profile.user.username, "previous_role": previous_role, "new_role": new_role, "performed_by": _get_request_username(request)})

        is_active = request.data.get("is_active")
        if is_active is not None:
            previous_active = profile.is_active
            profile.is_active = bool(is_active)
            _record_audit_event("user.active_changed", {"username": profile.user.username, "previous_is_active": previous_active, "new_is_active": profile.is_active, "performed_by": _get_request_username(request)})

        profile.save(update_fields=["role", "is_active", "updated_at"])
        return Response(UserProfileSerializer(profile).data)

    @action(detail=True, methods=["delete"], url_path="delete")
    def delete_user(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono eliminare account superuser.")

        if profile.user == request.user:
            return Response({"detail": "Non puoi eliminare te stesso."}, status=status.HTTP_400_BAD_REQUEST)

        _record_audit_event("user.deleted", {"username": profile.user.username, "role": profile.role, "performed_by": _get_request_username(request)})
        profile.user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        new_password = request.data.get("password", "").strip()
        if len(new_password) < 8:
            return Response({"detail": "La nuova password deve avere almeno 8 caratteri."}, status=status.HTTP_400_BAD_REQUEST)

        profile.user.set_password(new_password)
        profile.user.save(update_fields=["password"])
        _record_audit_event("user.password_reset", {"username": profile.user.username, "performed_by": _get_request_username(request)})
        return Response({"detail": "Password aggiornata."})
