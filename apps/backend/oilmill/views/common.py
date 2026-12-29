import logging

from django.contrib.auth import get_user_model
from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from ..customer_quality import customer_quality_issues
from ..errors import DomainError
from ..models import (
    UserProfile,
)
from ..notification_prefs import NOTIFICATION_TYPES, default_preferences_for  # noqa: F401 (re-exported)
from ..pagination import StandardPagination
from ..services.common import as_id

User = get_user_model()
logger = logging.getLogger(__name__)


# --- request and response helpers of the feature views -------------------------------------------


def request_body(request) -> dict:
    """The request's JSON object; {} for anything else."""
    return request.data if isinstance(request.data, dict) else {}


def acknowledged(data) -> list:
    """The ``acknowledge`` codes of a body as strings; [] when it is not a list."""
    value = data.get("acknowledge") or []
    return [str(code) for code in value] if isinstance(value, list) else []


def flag(request, name, default=False) -> bool:
    """A boolean query parameter (``1``, ``true``, ``yes``, ``on``); ``default`` when missing or empty."""
    value = request.query_params.get(name)
    if value in (None, ""):
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def int_param(request, name):
    """An integer query parameter; None when missing or empty, else 400 ``invalid_parameter``."""
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise DomainError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def id_param(request, name):
    """A positive id query parameter; None when missing or empty, else 400 ``invalid_parameter``."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    value = as_id(raw)
    if value is None:
        raise DomainError(400, "invalid_parameter", f"{name}: un id.", field=name)
    return value


def paginate(view, request, queryset, serialize):
    """A page of ``queryset`` (``?page=&page_size=``), its rows given by ``serialize(rows)``."""
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response(serialize(page))


def paginate_rows(view, request, queryset, serialize_row):
    """``paginate`` with ``serialize_row(row)`` for each row."""
    return paginate(view, request, queryset, lambda rows: [serialize_row(row) for row in rows])


def error_response(detail, code, http_status=status.HTTP_400_BAD_REQUEST, **extra):
    """A refusal answered by the view itself: ``{"detail", "code", **extra}``."""
    return Response({"detail": detail, "code": code, **extra}, status=http_status)


def file_ref(protected):
    """A protected file as the payloads show it (never its path); None when missing."""
    if protected is None:
        return None
    return {"id": protected.id, "filename": protected.filename, "content_type": protected.content_type,
            "size_bytes": protected.size_bytes}


# --- legacy helpers of the core views -------------------------------------------------------------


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
    return Response({"detail": detail, "code": "permission_denied"}, status=status.HTTP_403_FORBIDDEN)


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
    """The container's healthcheck: 503 while Postgres does not answer."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        logger.warning("Health check: the database does not answer", exc_info=True)
        return JsonResponse({"status": "unavailable", "database": "down", "timestamp": timezone.now().isoformat()},
                            status=503)
    return JsonResponse({"status": "ok", "database": "ok", "timestamp": timezone.now().isoformat()})


def home(request):
    return JsonResponse(
        {
            "name": "Oil Mill Backend",
            "health": "/healthz",
            "api": "/api/v1/",
            "admin": "/admin/",
        }
    )


def form_body(request) -> dict:
    """The request's fields: a JSON object, or the single values of a multipart form; {} for anything else."""
    data = request.data
    if hasattr(data, "getlist"):
        return {key: data.get(key) for key in data.keys()}
    return data if isinstance(data, dict) else {}
