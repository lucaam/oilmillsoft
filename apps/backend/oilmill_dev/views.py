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
