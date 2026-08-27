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
    _build_oidc_authorization_url,
    _discover_oidc_provider,
    _exchange_oidc_code,
    _fetch_oidc_userinfo,
    _get_oidc_claims,
    _get_oidc_username,
    _get_or_create_profile,
    _has_any_role,
    _oidc_discovery_candidates,
    _resolve_oidc_user,
    _sync_oidc_attributes,
)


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
