from django.apps import apps
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.decorators import api_view, parser_classes, permission_classes, throttle_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from ..login_policy import SSO_ONLY_MESSAGE, is_break_glass_account, spend_password_check_time, sso_only_active
from ..models import (
    AppConfiguration,
    UserProfile,
)
from ..notification_prefs import default_preferences_for
from ..permissions import ALL_ROLES, roles_required
from ..serializers import (
    UserProfileSerializer,
)
from ..services import audit
from ..services.accounts import people, setup_code_matches
from ..services.profiles import _get_or_create_profile, record_seen_version
from ..services.sso import sso_active, sso_available
from ..throttling import LoginRateThrottle, clear_login_failures, client_ip, reserve_login_attempt

User = get_user_model()
from .common import (
    error_response,
)

CREDENTIALS_REQUIRED = "Username e password sono obbligatori."
BOOTSTRAP_CLOSED = "Il primo account esiste già: accedi con le tue credenziali."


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
                # the Debug page (oilmill_dev): development and E2E stacks only
                "debug_endpoints_enabled": settings.ENABLE_DEBUG_ENDPOINTS and apps.is_installed("oilmill_dev"),
                "sso_available": sso_available(),
            },
            "app": {
                "version": settings.OILMILL_VERSION,
                "commit": settings.OILMILL_COMMIT,
                "seen_version": profile.seen_version,
            },
        }
    )


@api_view(["POST"])
@permission_classes([roles_required(*ALL_ROLES)])
def auth_seen_version(request):
    body = request.data if isinstance(request.data, dict) else {}
    record_seen_version(request.user, body.get("version"))
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([LoginRateThrottle])
# JSON only: a form of another site posts urlencoded or multipart, never JSON without a CORS preflight (login CSRF)
@parser_classes([JSONParser])
def auth_login(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""

    if not username or not password:
        return error_response(CREDENTIALS_REQUIRED, "credentials_required")

    # Per-username failures on top of the per-IP throttle (see oilmill.throttling): the
    # attempt is reserved before the password is checked, so parallel guesses cannot race.
    ip = client_ip(request)
    if not reserve_login_attempt(username, ip):
        return error_response("Troppi tentativi di accesso: riprova tra qualche minuto.", "too_many_attempts",
                              status.HTTP_429_TOO_MANY_REQUESTS)

    # "SSO only": decided from the username before the password, and the same answer for a
    # superuser's wrong password (no password or superuser-name oracle).
    sso_only = sso_only_active()
    if sso_only and not is_break_glass_account(username):
        spend_password_check_time(password)  # same timing as a superuser's wrong password
        return error_response(SSO_ONLY_MESSAGE, "sso_only", status.HTTP_403_FORBIDDEN)

    user = authenticate(request, username=username, password=password)
    if user is None:
        if sso_only:
            return error_response(SSO_ONLY_MESSAGE, "sso_only", status.HTTP_403_FORBIDDEN)
        return error_response("Credenziali non valide.", "invalid_credentials", status.HTTP_401_UNAUTHORIZED)

    clear_login_failures(username, ip)
    login(request, user)
    profile = _get_or_create_profile(user)

    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([LoginRateThrottle])
@parser_classes([JSONParser])
def bootstrap_first_user(request):
    """The first superuser: only while no person has an account, with the setup code of the startup log."""
    if people().exists():
        return error_response(BOOTSTRAP_CLOSED, "bootstrap_closed", status.HTTP_403_FORBIDDEN)
    if not setup_code_matches(request.data.get("setup_code")):
        return error_response("Codice di configurazione non valido: lo trovi nel log del backend all'avvio.",
                              "invalid_setup_code", status.HTTP_403_FORBIDDEN, field="setup_code")

    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    first_name = (request.data.get("first_name") or "").strip()
    last_name = (request.data.get("last_name") or "").strip()

    if not username or not password:
        return error_response(CREDENTIALS_REQUIRED, "credentials_required")

    try:
        validate_password(password, user=User(username=username, first_name=first_name, last_name=last_name))
    except DjangoValidationError as exc:
        return error_response(" ".join(exc.messages), "invalid_password", field="password")

    try:
        with transaction.atomic():
            # two first-run forms submitted together: the second waits here and is refused
            AppConfiguration.objects.select_for_update().filter(pk=AppConfiguration.get_current().pk).first()
            if people().exists():
                return error_response(BOOTSTRAP_CLOSED, "bootstrap_closed", status.HTTP_403_FORBIDDEN)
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
                    "notification_preferences": default_preferences_for(UserProfile.ROLE_SUPERUSER),
                },
            )
            if not created:
                profile.role = UserProfile.ROLE_SUPERUSER
                profile.is_active = True
                profile.save(update_fields=["role", "is_active", "updated_at"])
            audit.record("user.created", {"username": user.username, "role": UserProfile.ROLE_SUPERUSER, "first_run": True}, actor=user, target=user)
    except IntegrityError:
        return error_response("Errore durante la creazione del profilo utente: riprova.", "bootstrap_failed",
                              status.HTTP_500_INTERNAL_SERVER_ERROR)

    login(request, user)

    return Response({"user": UserProfileSerializer(profile).data}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def auth_logout(request):
    # the provider's own SSO session is not ended; the sockets closed are this session's only
    # (signals.py): the same account may stay logged in on other tablets
    logout(request)
    return Response({"status": "ok"})
