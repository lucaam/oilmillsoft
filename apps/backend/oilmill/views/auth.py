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
    _discover_oidc_provider,
    _get_default_preferences_for_role,
    _get_or_create_profile,
)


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
