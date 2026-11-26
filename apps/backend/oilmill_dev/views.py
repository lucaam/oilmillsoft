"""Debug endpoints of the Debug page (development and E2E stacks only, see the package)."""

from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.http import Http404
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from oilmill.models import AppConfiguration, UserProfile
from oilmill.views.common import _has_any_role

from .seeding import seed_extended, wipe_operational_data


def _debug_require_superuser(request):
    # Destructive endpoints: 404 unless enabled, also where the app is installed (the tests).
    if not settings.ENABLE_DEBUG_ENDPOINTS:
        raise Http404
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
        return Response({"detail": "Superuser access required"}, status=status.HTTP_403_FORBIDDEN)
    return None


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_production_clean(request):
    err = _debug_require_superuser(request)
    if err:
        return err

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
@permission_classes([permissions.IsAuthenticated])
def debug_seed_test_data(request):
    err = _debug_require_superuser(request)
    if err:
        return err
    return Response(seed_extended(actor=request.user))


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def debug_booking_code(request):
    """E2E only (WH-B): a fresh verification code of a booking waiting for its contact's code, given
    back in clear: ``{code: "PR-XXXX"}`` -> ``{verification_code}``. In production the code exists only
    in the message the worker sends (services.booking_notices); the E2E stack has no SMS provider."""
    err = _debug_require_superuser(request)
    if err:
        return err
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
