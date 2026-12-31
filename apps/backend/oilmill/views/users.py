"""User management (superuser and admin): the people's accounts, their roles and passwords."""

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from ..consumers import CLOSE_RECONNECT
from ..models import UserProfile
from ..notification_prefs import default_preferences_for
from ..permissions import ManagesAccounts
from ..realtime import disconnect_user
from ..serializers import (
    CreateUserSerializer,
    UserProfileSerializer,
)
from ..services import audit
from .common import (
    _record_audit_event,
    error_response,
)

NOT_FOUND = "Utente non trovato."
USERNAME_TAKEN = "Username già in uso."
LAST_SUPERUSER = "Deve restare almeno un superuser attivo."

User = get_user_model()


def _manageable_profiles():
    """People only: the devices' service users are managed through their DeviceToken."""
    return UserProfile.objects.select_related("user").filter(user__device_token__isnull=True)


class UserManagementViewSet(viewsets.ViewSet):
    permission_classes = [ManagesAccounts]

    def _target(self, pk):
        """The person ``pk``, after the object permission (an admin never manages a superuser)."""
        profile = _manageable_profiles().filter(pk=pk).first()
        if profile is not None:
            self.check_object_permissions(self.request, profile)
        return profile

    def list(self, request):
        profiles = _manageable_profiles().order_by("user__username")
        serializer = UserProfileSerializer(profiles, many=True)
        return Response(serializer.data)

    def create(self, request):
        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        requested_role = data.get("role", UserProfile.ROLE_VIEWER)
        if User.objects.filter(username=data["username"]).exists():
            return _username_taken()

        with transaction.atomic():
            try:
                # two creations of one username can both pass the check above: the unique index decides
                with transaction.atomic():
                    new_user = User.objects.create_user(
                        username=data["username"],
                        password=data["password"],
                        first_name=data.get("first_name", ""),
                        last_name=data.get("last_name", ""),
                        email=data.get("email", ""),
                    )
            except IntegrityError:
                return _username_taken()
            profile = new_user.profile  # created as a viewer by the post_save signal
            profile.role = requested_role
            profile.notification_preferences = default_preferences_for(requested_role)
            new_user.is_superuser = profile.role == UserProfile.ROLE_SUPERUSER
            new_user.is_staff = profile.role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
            new_user.save(update_fields=["is_superuser", "is_staff"])
            profile.save(update_fields=["role", "notification_preferences", "updated_at"])
            _record_audit_event("user.created", {"username": new_user.username, "role": profile.role, "performed_by": request.user.username}, actor=request.user)
        return Response(UserProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="update-role")
    def update_role(self, request, pk=None):
        profile = self._target(pk)
        if profile is None:
            return error_response(NOT_FOUND, "not_found", status.HTTP_404_NOT_FOUND)

        allowed_roles = {choice[0] for choice in UserProfile.ROLE_CHOICES}
        new_role = request.data.get("role", "").strip()
        if new_role and new_role not in allowed_roles:
            return error_response(f"Ruolo non valido. Valori ammessi: {', '.join(sorted(allowed_roles))}.", "invalid_role", field="role")

        is_active = _parse_bool(request.data.get("is_active"))
        demoting = bool(new_role) and new_role != profile.role and profile.role == UserProfile.ROLE_SUPERUSER
        deactivating = is_active is False and profile.user.is_active
        if profile.user == request.user and (deactivating or (new_role and new_role != profile.role)):
            return error_response("Non puoi cambiare ruolo o disattivare il tuo stesso account.", "own_account")
        if profile.role == UserProfile.ROLE_SUPERUSER and (demoting or deactivating) and _is_last_active_superuser(profile):
            return error_response(LAST_SUPERUSER, "last_superuser")

        if new_role:
            previous_role = profile.role
            profile.role = new_role
            profile.user.is_superuser = new_role == UserProfile.ROLE_SUPERUSER
            profile.user.is_staff = new_role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
            profile.user.save(update_fields=["is_superuser", "is_staff"])
            _record_audit_event("user.role_changed", {"username": profile.user.username, "previous_role": previous_role, "new_role": new_role, "performed_by": request.user.username}, actor=request.user)
            disconnect_user(profile.user.id, code=CLOSE_RECONNECT)  # channel permissions re-evaluated

        if is_active is not None:
            previous_active = profile.user.is_active
            # Django enforces User.is_active (login and open sessions); the profile's flag mirrors it
            profile.is_active = is_active
            profile.user.is_active = is_active
            profile.user.save(update_fields=["is_active"])
            _record_audit_event("user.active_changed", {"username": profile.user.username, "previous_is_active": previous_active, "new_is_active": is_active, "performed_by": request.user.username}, actor=request.user)
            if not is_active:
                disconnect_user(profile.user.id)

        profile.save(update_fields=["role", "is_active", "updated_at"])
        return Response(UserProfileSerializer(profile).data)

    @action(detail=True, methods=["delete"], url_path="delete")
    def delete_user(self, request, pk=None):
        profile = self._target(pk)
        if profile is None:
            return error_response(NOT_FOUND, "not_found", status.HTTP_404_NOT_FOUND)

        if profile.user == request.user:
            return error_response("Non puoi eliminare te stesso.", "own_account")
        if profile.role == UserProfile.ROLE_SUPERUSER and _is_last_active_superuser(profile):
            return error_response(LAST_SUPERUSER, "last_superuser")

        audit.refuse_deleting_history(profile.user)
        username, role, user_id = profile.user.username, profile.role, profile.user.id
        try:
            with transaction.atomic():
                profile.user.delete()
                _record_audit_event("user.deleted", {"username": username, "role": role, "performed_by": request.user.username}, actor=request.user)
        except ProtectedError:
            return error_response("Utente collegato a dati che non possono essere eliminati: disattivalo invece.",
                                  "user_in_use", status.HTTP_409_CONFLICT)
        disconnect_user(user_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        profile = self._target(pk)
        if profile is None:
            return error_response(NOT_FOUND, "not_found", status.HTTP_404_NOT_FOUND)

        new_password = request.data.get("password", "").strip()
        try:
            validate_password(new_password, user=profile.user)
        except DjangoValidationError as exc:
            return error_response(" ".join(exc.messages), "invalid_password", field="password")

        profile.user.set_password(new_password)
        profile.user.save(update_fields=["password"])
        # HTTP sessions die with the old password hash; open sockets must be closed too.
        disconnect_user(profile.user.id)
        _record_audit_event("user.password_reset", {"username": profile.user.username, "performed_by": request.user.username}, actor=request.user)
        return Response({"detail": "Password aggiornata."})


def _parse_bool(value):
    """None when not given; any text but the usual true values is false."""
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _username_taken():
    return error_response(USERNAME_TAKEN, "username_taken", status.HTTP_409_CONFLICT, field="username")


def _is_last_active_superuser(profile):
    return not UserProfile.objects.filter(role=UserProfile.ROLE_SUPERUSER, user__is_active=True).exclude(pk=profile.pk).exists()
