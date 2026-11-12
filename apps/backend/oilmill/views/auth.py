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

from ..login_policy import SSO_ONLY_MESSAGE, is_break_glass_account, spend_password_check_time, sso_only_active
from ..models import (
    AppConfiguration,
    UserProfile,
)
from ..serializers import (
    UserProfileSerializer,
)
from ..services import audit
from ..services.accounts import people, setup_code_matches
from ..throttling import LoginRateThrottle, clear_login_failures, client_ip, reserve_login_attempt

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
    # people only: the devices' service users exist from the first start
    has_users = people().exists()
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

    # Per-username failures on top of the per-IP throttle (see oilmill.throttling): the
    # attempt is reserved before the password is checked, so parallel guesses cannot race.
    ip = client_ip(request)
    if not reserve_login_attempt(username, ip):
        return Response(
            {"detail": "Troppi tentativi di accesso: riprova tra qualche minuto."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    # "SSO only": decided from the username before the password, and the same answer for a
    # superuser's wrong password (no password or superuser-name oracle).
    sso_only = sso_only_active()
    if sso_only and not is_break_glass_account(username):
        spend_password_check_time(password)  # same timing as a superuser's wrong password
        return Response({"detail": SSO_ONLY_MESSAGE}, status=status.HTTP_403_FORBIDDEN)

    user = authenticate(request, username=username, password=password)
    if user is None:
        if sso_only:
            return Response({"detail": SSO_ONLY_MESSAGE}, status=status.HTTP_403_FORBIDDEN)
        return Response(
            {"detail": "Credenziali non valide."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    clear_login_failures(username, ip)
    login(request, user)
    profile = _get_or_create_profile(user)

    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([LoginRateThrottle])
def bootstrap_first_user(request):
    """First superuser of a fresh installation: only while no person has an account, and only
    with the setup code printed in the backend log at startup (manage.py first_run_setup)."""
    if people().exists():
        return Response(
            {"detail": "Bootstrap disponibile solo quando non esistono utenti."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not setup_code_matches(request.data.get("setup_code")):
        return Response(
            {"detail": "Codice di configurazione non valido: lo trovi nel log del backend all'avvio "
                       "(docker compose logs backend)."},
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
            # two first-run forms submitted together: the second waits here and is refused
            AppConfiguration.objects.select_for_update().filter(pk=AppConfiguration.get_current().pk).first()
            if people().exists():
                return Response(
                    {"detail": "Bootstrap disponibile solo quando non esistono utenti."},
                    status=status.HTTP_403_FORBIDDEN,
                )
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
            audit.record("user.created", {"username": user.username, "role": UserProfile.ROLE_SUPERUSER, "first_run": True}, actor=user, target=user)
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
    # perform local logout; the user_logged_out receiver (signals.py) closes the sockets of
    # this session only: the same account may stay logged in on other tablets
    logout(request)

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
