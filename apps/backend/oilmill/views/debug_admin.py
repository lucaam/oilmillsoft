from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import ProtectedError
from django.http import Http404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from ..consumers import CLOSE_RECONNECT
from ..models import (
    AppConfiguration,
    UserProfile,
)
from ..notification_prefs import default_preferences_for
from ..realtime import disconnect_user
from ..seeding import seed_extended, wipe_operational_data
from ..serializers import (
    CreateUserSerializer,
    UserProfileSerializer,
)

User = get_user_model()
from .common import (
    _get_request_username,
    _has_any_role,
    _record_audit_event,
    _role_forbidden,
)


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_and_seed(request):
    # Legacy endpoint kept for compatibility; same behaviour as seed-test-data.
    # (Calling the other @api_view with a DRF Request used to crash with a 500.)
    return _seed_test_data_response(request)


def _debug_require_superuser(request):
    # Destructive endpoints: invisible unless explicitly enabled (dev/E2E stacks only).
    if not settings.ENABLE_DEBUG_ENDPOINTS:
        raise Http404
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
        return Response({"detail": "Superuser access required"}, status=status.HTTP_403_FORBIDDEN)
    return None


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_production_clean(request):
    err = _debug_require_superuser(request)
    if err:
        return err

    with transaction.atomic():
        wipe_operational_data()

    app_config = AppConfiguration.get_current()
    app_config.expected_kg_per_hour = Decimal('0.00')
    app_config.expected_kg_per_day = Decimal('0.00')
    app_config.save(update_fields=['expected_kg_per_hour', 'expected_kg_per_day', 'updated_at'])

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


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_seed_test_data(request):
    return _seed_test_data_response(request)


def _seed_test_data_response(request):
    err = _debug_require_superuser(request)
    if err:
        return err
    return Response(seed_extended(actor=request.user))


def _manageable_profiles():
    """People only: device service users (scale, forklift daemon) are managed through their
    DeviceToken; deleting one failed with a 500 and a reset turned it into a login account."""
    return UserProfile.objects.select_related("user").filter(user__device_token__isnull=True)


class UserManagementViewSet(viewsets.ViewSet):
    """
    Superuser/admin viewset for listing, creating, updating role/status, and deleting users.
    Admin cannot manage superuser accounts and cannot grant superuser role.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _require_user_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN):
            return _role_forbidden("Solo superuser e administrator possono gestire gli utenti.")
        return None

    def _is_superuser_actor(self, request):
        return _has_any_role(request.user, UserProfile.ROLE_SUPERUSER)

    def _can_manage_target(self, request, target_profile):
        if self._is_superuser_actor(request):
            return True
        return target_profile.role != UserProfile.ROLE_SUPERUSER

    def list(self, request):
        err = self._require_user_manager(request)
        if err:
            return err
        profiles = _manageable_profiles().order_by("user__username")
        serializer = UserProfileSerializer(profiles, many=True)
        return Response(serializer.data)

    def create(self, request):
        err = self._require_user_manager(request)
        if err:
            return err

        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        requested_role = data.get("role", UserProfile.ROLE_VIEWER)
        if (not self._is_superuser_actor(request)) and requested_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono creare superuser.")

        if User.objects.filter(username=data["username"]).exists():
            return Response({"detail": "Username già in uso."}, status=status.HTTP_400_BAD_REQUEST)

        new_user = User.objects.create_user(
            username=data["username"],
            password=data["password"],
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        profile, _ = UserProfile.objects.get_or_create(user=new_user, defaults={"role": UserProfile.ROLE_VIEWER})
        profile.role = requested_role
        # a new account starts with its role's notifications (it got the viewer's, or none)
        profile.notification_preferences = default_preferences_for(requested_role)
        new_user.is_superuser = profile.role == UserProfile.ROLE_SUPERUSER
        new_user.is_staff = profile.role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
        new_user.save(update_fields=["is_superuser", "is_staff"])
        profile.save(update_fields=["role", "notification_preferences", "updated_at"])
        _record_audit_event("user.created", {"username": new_user.username, "role": profile.role, "performed_by": _get_request_username(request)}, actor=request.user)
        return Response(UserProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="update-role")
    def update_role(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = _manageable_profiles().get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        allowed_roles = {choice[0] for choice in UserProfile.ROLE_CHOICES}
        new_role = request.data.get("role", "").strip()
        if new_role and new_role not in allowed_roles:
            return Response({"detail": f"Ruolo non valido. Valori ammessi: {', '.join(sorted(allowed_roles))}"}, status=status.HTTP_400_BAD_REQUEST)

        if (not self._is_superuser_actor(request)) and new_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono assegnare il ruolo superuser.")

        is_active = _parse_bool(request.data.get("is_active"))
        demoting = bool(new_role) and new_role != profile.role and profile.role == UserProfile.ROLE_SUPERUSER
        deactivating = is_active is False and profile.user.is_active
        if profile.user == request.user and (deactivating or (new_role and new_role != profile.role)):
            return Response(
                {"detail": "Non puoi cambiare ruolo o disattivare il tuo stesso account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if profile.role == UserProfile.ROLE_SUPERUSER and (demoting or deactivating) and _is_last_active_superuser(profile):
            return Response(
                {"detail": "Deve restare almeno un superuser attivo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if new_role:
            previous_role = profile.role
            profile.role = new_role
            profile.user.is_superuser = new_role == UserProfile.ROLE_SUPERUSER
            profile.user.is_staff = new_role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
            profile.user.save(update_fields=["is_superuser", "is_staff"])
            _record_audit_event("user.role_changed", {"username": profile.user.username, "previous_role": previous_role, "new_role": new_role, "performed_by": _get_request_username(request)}, actor=request.user)
            disconnect_user(profile.user.id, code=CLOSE_RECONNECT)  # channel permissions re-evaluated

        if is_active is not None:
            previous_active = profile.user.is_active
            # User.is_active is what Django enforces (login and existing sessions);
            # the profile flag is kept as a mirror for the API.
            profile.is_active = is_active
            profile.user.is_active = is_active
            profile.user.save(update_fields=["is_active"])
            _record_audit_event("user.active_changed", {"username": profile.user.username, "previous_is_active": previous_active, "new_is_active": is_active, "performed_by": _get_request_username(request)}, actor=request.user)
            if not is_active:
                disconnect_user(profile.user.id)

        profile.save(update_fields=["role", "is_active", "updated_at"])
        return Response(UserProfileSerializer(profile).data)

    @action(detail=True, methods=["delete"], url_path="delete")
    def delete_user(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = _manageable_profiles().get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono eliminare account superuser.")

        if profile.user == request.user:
            return Response({"detail": "Non puoi eliminare te stesso."}, status=status.HTTP_400_BAD_REQUEST)
        if profile.role == UserProfile.ROLE_SUPERUSER and _is_last_active_superuser(profile):
            return Response({"detail": "Deve restare almeno un superuser attivo."}, status=status.HTTP_400_BAD_REQUEST)

        username, role, user_id = profile.user.username, profile.role, profile.user.id
        try:
            with transaction.atomic():
                profile.user.delete()
                # audited only once the delete succeeded (it was written before a failing one)
                _record_audit_event("user.deleted", {"username": username, "role": role, "performed_by": _get_request_username(request)}, actor=request.user)
        except ProtectedError:
            return Response(
                {"detail": "Utente collegato a dati che non possono essere eliminati: disattivalo invece."},
                status=status.HTTP_409_CONFLICT,
            )
        disconnect_user(user_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = _manageable_profiles().get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        new_password = request.data.get("password", "").strip()
        try:
            validate_password(new_password, user=profile.user)
        except DjangoValidationError as exc:
            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        profile.user.set_password(new_password)
        profile.user.save(update_fields=["password"])
        # HTTP sessions die with the old password hash; open sockets must be closed too.
        disconnect_user(profile.user.id)
        _record_audit_event("user.password_reset", {"username": profile.user.username, "performed_by": _get_request_username(request)}, actor=request.user)
        return Response({"detail": "Password aggiornata."})


def _parse_bool(value):
    """Accept JSON booleans and the usual form strings; None when not provided.
    (bool("false") is True, so the raw value cannot be used directly.)"""
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _is_last_active_superuser(profile):
    return not UserProfile.objects.filter(role=UserProfile.ROLE_SUPERUSER, user__is_active=True).exclude(pk=profile.pk).exists()
