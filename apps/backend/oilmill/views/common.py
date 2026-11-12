import logging
import math
import re
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import requests
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Max
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from ..customer_quality import customer_quality_issues
from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    QueueTicket,
    UserProfile,
    Weighing,
)

User = get_user_model()
logger = logging.getLogger(__name__)


def _get_app_config():
    return AppConfiguration.get_current()


def _record_audit_event(event_type, payload):
    # Savepoint: inside an atomic block a failed INSERT must not doom the caller's
    # transaction (it silently rolled back whole queue operations answered with 200).
    try:
        with transaction.atomic():
            AuditEvent.objects.create(event_type=event_type, payload=payload)
    except Exception:
        logger.exception("Audit write failed for %s", event_type)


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
    # Never re-enable an account an administrator disabled (the login path rejects it).
    if changed_user:
        user.save()

    groups = _extract_groups(claims.get(config.oidc_group_attribute, []))
    role = _map_groups_to_role(groups, config)
    profile_fields = []
    if profile.role != role:
        profile.role = role
        profile_fields.append("role")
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


# ── Throttles (rates in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]) ──────
from rest_framework.throttling import AnonRateThrottle  # noqa: E402


class LoginRateThrottle(AnonRateThrottle):
    """Brute-force protection for the username/password login."""

    scope = "login"


class PublicUnlockRateThrottle(AnonRateThrottle):
    """The public unlock reveals a name from a birth year: ~100 plausible values per ticket."""

    scope = "public_unlock"


# ── SSO kill switch ─────────────────────────────────────────────────────────────
import functools  # noqa: E402

from django.conf import settings as django_settings  # noqa: E402
from django.http import Http404  # noqa: E402


def sso_available():
    """SSO can be used only when enabled for the installation (OILMILL_OIDC_ENABLED)."""
    return bool(getattr(django_settings, "OIDC_ENABLED", False))


def sso_active(config=None):
    config = config or AppConfiguration.get_current()
    return sso_available() and bool(config.oidc_enabled)


def require_sso(view_func):
    """Hide OIDC endpoints (404) unless SSO is enabled for the installation."""

    @functools.wraps(view_func)
    def wrapper(request, *args, **kwargs):
        if not sso_available():
            raise Http404
        return view_func(request, *args, **kwargs)

    return wrapper

