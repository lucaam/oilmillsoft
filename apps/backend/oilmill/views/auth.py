from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.response import Response

from ..models import (
    AppConfiguration,
    UserProfile,
)
from ..realtime import disconnect_session
from ..serializers import (
    UserProfileSerializer,
)
from ..throttling import LoginRateThrottle, clear_login_failures, login_blocked, record_login_failure

User = get_user_model()
from .common import (
    _discover_oidc_provider,
    _get_default_preferences_for_role,
    _get_or_create_profile,
    sso_active,
    sso_available,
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
                "oidc_enabled": sso_active(config),
                "oidc_allow_local_login": config.oidc_allow_local_login,
            }
        )

    profile = _get_or_create_profile(request.user)

    return Response(
        {
            "authenticated": True,
            "has_users": has_users,
            "oidc_enabled": sso_active(config),
            "oidc_allow_local_login": config.oidc_allow_local_login,
            "user": {
                **UserProfileSerializer(profile).data,
                "debug_endpoints_enabled": settings.ENABLE_DEBUG_ENDPOINTS,
                "sso_available": sso_available(),
            },
        }
    )


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([LoginRateThrottle])
def auth_login(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""

    if not username or not password:
        return Response(
            {"detail": "Username e password sono obbligatori."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Per-username failures, on top of the per-IP throttle: a distributed guess on one
    # account (or a rotated X-Forwarded-For) still hits the limit.
    if login_blocked(username):
        return Response(
            {"detail": "Troppi tentativi di accesso: riprova tra qualche minuto."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    # "SSO only" policy, decided *before* checking the password so the answer is the same
    # for right and wrong passwords (no password oracle). Superusers keep a break-glass
    # local login in case the identity provider is misconfigured.
    config = AppConfiguration.get_current()
    if sso_active(config) and not config.oidc_allow_local_login:
        if not UserProfile.objects.filter(user__username=username, role=UserProfile.ROLE_SUPERUSER).exists():
            return Response({"detail": "Accesso consentito solo tramite SSO."}, status=status.HTTP_403_FORBIDDEN)

    user = authenticate(request, username=username, password=password)
    if user is None:
        record_login_failure(username)
        return Response(
            {"detail": "Credenziali non valide."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    clear_login_failures(username)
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

    try:
        validate_password(password, user=User(username=username, first_name=first_name, last_name=last_name))
    except DjangoValidationError as exc:
        return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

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
    session_key = request.session.session_key if request.user.is_authenticated else None
    # perform local logout
    logout(request)
    if session_key:
        # this session's sockets only: the same account may stay logged in on other tablets
        disconnect_session(session_key)

    if sso_active(config) and config.oidc_provider_url:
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
