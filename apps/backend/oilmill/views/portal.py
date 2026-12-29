"""Customer portal (the receipt's PIN, the partita, the receipt's PDF) and the page of the TV's QR. Anonymous
on purpose: no authentication runs, the credential is the PIN, then the key; every answer carries
``Cache-Control: no-store`` and a stable ``code``.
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
from ..permissions import DisplayTokenRequired, PortalKeyRequired, PortalLinkGone
from ..public_payloads import public_absolute_url
from ..services import portal
from ..throttling import PublicUnlockRateThrottle, ThrottleFirstMixin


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


class PortalView(ThrottleFirstMixin, APIView):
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

    permission_classes = [DisplayTokenRequired]

    def get(self, request, token):
        return Response(portal.display_data(request.display_ticket, request=request))


class PortalDisplayQrView(PortalView):
    permission_classes = [DisplayTokenRequired]

    def get(self, request, token):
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
