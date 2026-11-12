import logging

from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from ..customer_quality import customer_quality_issues
from ..models import (
    AppConfiguration,
    UserProfile,
)
from ..notification_prefs import NOTIFICATION_TYPES, default_preferences_for  # noqa: F401 (re-exported)

User = get_user_model()
logger = logging.getLogger(__name__)


def _get_app_config():
    return AppConfiguration.get_current()


def _record_audit_event(event_type, payload, *, actor, **kwargs):
    """Audit from a view: ``actor`` is mandatory (``request.user``). Savepoint inside
    services.audit: a failed INSERT must not doom the caller's transaction (it silently
    rolled back whole queue operations answered with 200)."""
    from ..services.audit import record

    return record(event_type, payload, actor=actor, **kwargs)


def _get_request_username(request):
    if request.user.is_authenticated:
        return getattr(request.user, 'username', None)
    return None


def _get_default_preferences_for_role(role):
    return default_preferences_for(role)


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
