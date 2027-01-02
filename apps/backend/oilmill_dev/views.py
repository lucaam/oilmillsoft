"""Debug endpoints of the Debug page (development and E2E stacks only, see the package)."""

from decimal import Decimal

from django.conf import settings
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from oilmill.models import AppConfiguration
from oilmill.permissions import SUPERUSER, roles_required

from .seeding import seed_extended, wipe_operational_data


class DebugEndpointsEnabled(BasePermission):
    """Destructive endpoints: 404 for anybody unless enabled, also where the app is installed (the tests)."""

    def has_permission(self, request, view):
        if not settings.ENABLE_DEBUG_ENDPOINTS:
            raise NotFound()
        return True


DEBUG_PERMISSIONS = [DebugEndpointsEnabled, roles_required(SUPERUSER)]


@api_view(["POST"])
@permission_classes(DEBUG_PERMISSIONS)
def debug_reset_production_clean(request):
    with transaction.atomic():
        wipe_operational_data()

    app_config = AppConfiguration.get_current()
    app_config.expected_kg_per_hour = Decimal("0.00")
    app_config.expected_kg_per_day = Decimal("0.00")
    app_config.save(update_fields=["expected_kg_per_hour", "expected_kg_per_day", "updated_at"])

    return Response({
        "status": "production_reset_complete",
        "message": "Database operativo pulito. Nessun dato di test presente.",
        "customers_created": 0,
        "weighings_created": 0,
        "queue_tickets_created": 0,
        "milling_batches_created": 0,
        "storage_tanks_created": 0,
        "tank_movements_created": 0,
    })


@api_view(["POST"])
@permission_classes(DEBUG_PERMISSIONS)
def debug_seed_test_data(request):
    return Response(seed_extended(actor=request.user))


@api_view(["GET"])
@permission_classes(DEBUG_PERMISSIONS)
def debug_client_ip(request):
    """E2E only: the client IP the rate limits and the login counters see
    (``oilmill.throttling.client_ip``), with what it comes from: ``{ip, remote_addr, forwarded_for}``.
    Proves the proxy chain in front of the backend (OILMILL_NUM_PROXIES) against a client that forges
    X-Forwarded-For."""
    from oilmill.throttling import client_ip

    return Response({
        "ip": client_ip(request),
        "remote_addr": request.META.get("REMOTE_ADDR", ""),
        "forwarded_for": request.META.get("HTTP_X_FORWARDED_FOR", ""),
    })


@api_view(["POST"])
@permission_classes(DEBUG_PERMISSIONS)
def debug_booking_code(request):
    """E2E only: a fresh verification code of a booking waiting for its contact's code, given
    back in clear: ``{code: "PR-XXXX"}`` -> ``{verification_code}``. In production the code exists only
    in the message the worker sends (services.booking_notices); the E2E stack has no SMS provider."""
    from oilmill.models import Booking, BookingVerification
    from oilmill.services.booking import issue_verification_code

    code = str((request.data or {}).get("code") or "") if isinstance(request.data, dict) else ""
    with transaction.atomic():
        booking = Booking.objects.select_for_update().filter(code=code).first()
        if booking is None:
            return Response({"detail": "Prenotazione non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        verification = (BookingVerification.objects.select_for_update()
                        .filter(booking=booking, superseded_at__isnull=True).order_by("-created_at", "-id").first())
        if verification is None:
            return Response({"detail": "La prenotazione non attende un codice.", "code": "booking_invalid_status"},
                            status=status.HTTP_409_CONFLICT)
        value = issue_verification_code(verification)
    return Response({"verification_code": value})
