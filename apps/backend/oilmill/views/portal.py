"""F5, customer portal (WP-PORT): the receipt's PIN opens the partita of the QR's weighing
(services.portal; docs/specs/fase-2-funzioni-competitor.md §4 F5, amministrazione-sian-
pacchetti.md §6).

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it.

- ``POST public/links/<token>/pin/`` ``{pin}``: public, with the per-IP throttle of the public
  unlock. 200 ``{portal_key, expires_in}``; 400 ``invalid_pin``; 403 ``pin_invalid``
  ``{attempts_left}``; 409 ``no_pin``; 410 ``link_gone``; 429 ``pin_locked`` (``Retry-After``
  while the lockout lasts) or ``throttled``; 404 ``not_found``.
- ``GET public/links/<token>/portal/``: ``permissions.PortalKeyRequired`` (header
  ``X-Portal-Key``): the portal payload; 401 ``pin_required`` without a valid key (a reprint
  with a new PIN or a reissued link ends every key), 410 ``link_gone`` whatever the key.
- ``GET public/links/<token>/portal/receipt/?fmt=a4|t80|t58&lang=it|en`` (default a4, it):
  the receipt's portal copy as PDF (masked name, no PIN); 400 ``invalid_format`` /
  ``invalid_lang``. ``fmt``, not ``format``: DRF reads ``?format=`` as the renderer to use.

Anonymous on purpose: no authentication class runs (a staff session in the same browser
changes nothing, and the audit actor is always anonymous), the credential is the PIN, then
the key. Every answer, refusals included, carries ``Cache-Control: no-store`` and a stable
``code``.
"""

from io import BytesIO

import qrcode
from django.http import HttpResponse
from django.urls import path
from qrcode.image.svg import SvgPathImage
from rest_framework.exceptions import APIException, NotFound
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import PublicLink
from ..permissions import PortalKeyRequired, PortalLinkGone
from ..public_payloads import public_absolute_url
from ..services import portal
from ..throttling import PublicUnlockRateThrottle


class PortalLinkValid(BasePermission):
    """The PIN endpoint: public, for a link that exists (404) and is still valid (410), as the
    portal itself (``PortalKeyRequired``) answers. The link is left on
    ``request.portal_link``."""

    def has_permission(self, request, view):
        token = (getattr(view, "kwargs", None) or {}).get("token")
        link = PublicLink.objects.select_related("weighing__queue_ticket").filter(token=token).first() if token else None
        if link is None:
            raise NotFound("Link non trovato.")
        if not link.is_valid():
            raise PortalLinkGone()
        request.portal_link = link
        return True


class PortalView(APIView):
    authentication_classes = []

    def handle_exception(self, exc):
        if isinstance(exc, portal.PortalError):
            response = Response(exc.as_dict(), status=exc.status)
            if exc.extra.get("retry_after"):
                response["Retry-After"] = str(exc.extra["retry_after"])
            return response
        response = super().handle_exception(exc)
        if isinstance(exc, APIException) and isinstance(response.data, dict):
            response.data.setdefault("code", exc.default_code)  # pin_required, link_gone, not_found, throttled
        return response

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


class PortalPinView(PortalView):
    permission_classes = [PortalLinkValid]
    throttle_classes = [PublicUnlockRateThrottle]

    def post(self, request, token):
        data = request.data if isinstance(request.data, dict) else {}
        return Response(portal.unlock(request.portal_link, data.get("pin"), actor=request.user))


class PortalDetailView(PortalView):
    permission_classes = [PortalKeyRequired]

    def get(self, request, token):
        return Response(portal.portal_data(request.portal_link, request=request))


class PortalReceiptView(PortalView):
    permission_classes = [PortalKeyRequired]

    def get(self, request, token):
        pdf, filename = portal.receipt_pdf(
            request.portal_link,
            fmt=str(request.query_params.get("fmt") or portal.DEFAULT_RECEIPT_FORMAT),
            lang=str(request.query_params.get("lang") or "it"),
        )
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


def display_url(request, token):
    """The page the TV's QR opens."""
    return public_absolute_url(request, f"/public/partita?t={token}")


class PortalDisplayView(PortalView):
    """The page of the TV's QR (public): the partita, never a receipt's link or PIN."""

    permission_classes = []

    def get(self, request, token):
        return Response(portal.display_data(token, request=request))


class PortalDisplayQrView(PortalView):
    permission_classes = []

    def get(self, request, token):
        portal.display_data(token, request=request)  # 404, 410
        output = BytesIO()
        qrcode.make(display_url(request, token), image_factory=SvgPathImage).save(output)
        return HttpResponse(output.getvalue(), content_type="image/svg+xml")

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if response.status_code == 200:  # the encoded URL depends on the public host: cached, not immutable
            response["Cache-Control"] = "public, max-age=3600"
            response["Vary"] = "Host, X-Forwarded-Host"
        return response


urlpatterns = [
    path("public/partite/<str:token>/", PortalDisplayView.as_view(), name="portal-display"),
    path("public/partite/<str:token>/qr/", PortalDisplayQrView.as_view(), name="portal-display-qr"),
    path("public/links/<str:token>/pin/", PortalPinView.as_view(), name="portal-pin"),
    path("public/links/<str:token>/portal/", PortalDetailView.as_view(), name="portal"),
    path("public/links/<str:token>/portal/receipt/", PortalReceiptView.as_view(), name="portal-receipt"),
]
