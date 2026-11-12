"""OIDC endpoints; the flow is in services.sso.

With the installation's kill switch off (OILMILL_OIDC_ENABLED) every endpoint answers 404,
and the login steps also while SSO is not enabled in the settings. The browser steps (start
and callback) always end with a redirect to the UI: ``/?sso_error=<code>`` on a refusal, the
link page when an existing account must be proved first. Clients only ever get an error
code and its message, never an exception's text.
"""

import functools
from urllib.parse import urlencode

from django.http import Http404, HttpResponseRedirect
from django.utils.http import url_has_allowed_host_and_scheme
from rest_framework import permissions
from rest_framework.authentication import CSRFCheck
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from ..models import AppConfiguration
from ..permissions import SUPERUSER, roles_required
from ..serializers import UserProfileSerializer
from ..services import sso
from ..throttling import LoginRateThrottle, SSORateThrottle
from .common import _get_or_create_profile

LINK_PAGE = "/confirm-oidc-link"


def require_sso(view_func):
    """404 for every OIDC endpoint unless SSO is enabled for the installation. Outside the
    DRF view, so neither authentication nor throttling runs first."""

    @functools.wraps(view_func)
    def wrapper(request, *args, **kwargs):
        if not sso.sso_available():
            raise Http404
        return view_func(request, *args, **kwargs)

    return wrapper


def _active_config():
    config = AppConfiguration.get_current()
    if not sso.sso_active(config):
        raise Http404
    return config


def _enforce_csrf(request):
    """CSRF on the link steps although nobody is logged in yet: DRF checks it only for
    authenticated sessions, and these POSTs act on this browser's pending link (the token
    comes from the cookie of /auth/state/, sent back as X-CSRFToken). Same check as DRF's
    SessionAuthentication.enforce_csrf."""
    check = CSRFCheck(lambda _request: None)
    check.process_request(request._request)  # reads the CSRF cookie into the request
    reason = check.process_view(request._request, None, (), {})
    if reason:
        raise PermissionDenied(f"CSRF Failed: {reason}")


def _ui_redirect(path, **params):
    return HttpResponseRedirect(f"{path}?{urlencode(params)}" if params else path)


def _after_login_path(config):
    """A path of this application only: the setting must never become an open redirect."""
    target = (config.oidc_login_redirect_url or "/").strip()
    if not target.startswith("/") or not url_has_allowed_host_and_scheme(target, allowed_hosts=set()):
        return "/"
    return target


@require_sso
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
@throttle_classes([SSORateThrottle])
def oidc_login(request):
    config = _active_config()
    try:
        url = sso.start_login(request, config)
    except sso.SSOError as error:
        return _ui_redirect("/", sso_error=error.code)
    return HttpResponseRedirect(url)


@require_sso
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
@throttle_classes([SSORateThrottle])
def oidc_callback(request):
    config = _active_config()
    try:
        outcome = sso.complete_login(request, config)
    except sso.SSOError as error:
        sso.record_refusal(request, error, config)
        return _ui_redirect("/", sso_error=error.code)
    if outcome.pending_link:
        return _ui_redirect(LINK_PAGE)
    return _ui_redirect(_after_login_path(config))


@require_sso
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def oidc_pending_link(request):
    """Whether this browser has an SSO identity waiting to be linked. Nothing about the
    account it would be linked to (username, email) is ever returned."""
    _active_config()
    return Response({"pending": sso.pending_link(request) is not None})


@require_sso
@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([LoginRateThrottle])
def oidc_confirm_link(request):
    """``{"password"}`` of the existing account: the identity is linked and logged in."""
    config = _active_config()
    _enforce_csrf(request)
    password = request.data.get("password")
    try:
        user = sso.confirm_link(request, password if isinstance(password, str) else "", config)
    except sso.SSOError as error:
        sso.record_refusal(request, error, config)
        return Response({"detail": error.message, "code": error.code}, status=error.status)
    return Response({"user": UserProfileSerializer(_get_or_create_profile(user)).data})


@require_sso
@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def oidc_reject_link(request):
    """The person does not link: the pending identity is dropped (no account is created)."""
    _active_config()
    _enforce_csrf(request)
    sso.cancel_link(request)
    return Response({"status": "cancelled"})


@require_sso
@api_view(["POST"])
@permission_classes([roles_required(SUPERUSER)])
def oidc_discover(request):
    """Superusers: read a provider's discovery document and suggest the settings."""
    config = AppConfiguration.get_current()
    try:
        result = sso.discover(request.data.get("provider_url"), request, config)
    except sso.SSOError as error:
        return Response({"detail": error.message, "code": error.code}, status=400)
    return Response(result)
