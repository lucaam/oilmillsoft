"""Django admin login with the same protections as the API login.

The admin form was a password oracle for the most privileged accounts (superusers and
admins are staff): no throttling and no "SSO only" policy. Mounted in ``config/urls.py``
in front of ``admin.site.urls``.
"""

from django.contrib import admin
from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError
from django.http import HttpResponse

from .login_policy import SSO_ONLY_MESSAGE, is_break_glass_account, spend_password_check_time, sso_only_active
from .throttling import LoginRateThrottle, clear_login_failures, client_ip, reserve_login_attempt


class PolicyAwareAdminAuthenticationForm(AdminAuthenticationForm):
    def clean(self):
        # Decided before authenticate(), and the same error for a superuser's wrong
        # password: the form must not tell which passwords or usernames are right.
        if not sso_only_active():
            return super().clean()
        if not is_break_glass_account(self.cleaned_data.get("username")):
            spend_password_check_time(self.cleaned_data.get("password"))  # no timing oracle
            raise ValidationError(SSO_ONLY_MESSAGE, code="sso_only")
        try:
            return super().clean()
        except ValidationError:
            raise ValidationError(SSO_ONLY_MESSAGE, code="sso_only") from None


def throttled_admin_login(request, extra_context=None):
    if request.method != "POST":
        return admin.site.login(request, extra_context)
    username = request.POST.get("username") or ""
    ip = client_ip(request)
    if not LoginRateThrottle().allow_request(request, None) or not reserve_login_attempt(username, ip):
        return HttpResponse("Troppi tentativi di accesso: riprova più tardi.", status=429, content_type="text/plain; charset=utf-8")
    response = admin.site.login(request, extra_context)
    if response.status_code == 302 and request.user.is_authenticated:
        clear_login_failures(username, ip)
    return response
