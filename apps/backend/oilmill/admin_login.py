"""Django admin login with the same protections as the API login.

The admin form was a password oracle for the most privileged accounts (superusers and
admins are staff): no throttling and no "SSO only" policy. Mounted in ``config/urls.py``
in front of ``admin.site.urls``.
"""

from django.contrib import admin
from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError
from django.http import HttpResponse

from .models import AppConfiguration, UserProfile
from .permissions import user_role
from .throttling import LoginRateThrottle, clear_login_failures, login_blocked, record_login_failure


class PolicyAwareAdminAuthenticationForm(AdminAuthenticationForm):
    def confirm_login_allowed(self, user):
        super().confirm_login_allowed(user)
        from .views.common import sso_active  # local import: views import the admin site

        config = AppConfiguration.get_current()
        if sso_active(config) and not config.oidc_allow_local_login and user_role(user) != UserProfile.ROLE_SUPERUSER:
            raise ValidationError("Accesso consentito solo tramite SSO.", code="sso_only")


def throttled_admin_login(request, extra_context=None):
    if request.method != "POST":
        return admin.site.login(request, extra_context)
    username = (request.POST.get("username") or "").strip()
    if not LoginRateThrottle().allow_request(request, None) or login_blocked(username):
        return HttpResponse("Troppi tentativi di accesso: riprova più tardi.", status=429, content_type="text/plain; charset=utf-8")
    response = admin.site.login(request, extra_context)
    if response.status_code == 302 and request.user.is_authenticated:
        clear_login_failures(username)
    else:
        record_login_failure(username)
    return response
