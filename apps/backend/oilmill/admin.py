from django.contrib import admin
from django.contrib.auth import get_user_model
from django.contrib.auth.admin import UserAdmin
from django.utils import timezone

from .admin_login import PolicyAwareAdminAuthenticationForm
from .models import (
    AuditEvent,
    Campaign,
    Counter,
    Customer,
    DeviceToken,
    MillingBatch,
    PublicLink,
    QueueTicket,
    SSOIdentity,
    Weighing,
)
from .services.audit import has_regulatory_history
from .services.audit import record as audit

# Same "SSO only" policy as the API login (the throttling is in admin_login).
admin.site.login_form = PolicyAwareAdminAuthenticationForm

User = get_user_model()
admin.site.unregister(User)


@admin.register(User)
class HistoryAwareUserAdmin(UserAdmin):
    """An account with regulatory history is deactivated, never deleted (as the users' API)."""

    def has_delete_permission(self, request, obj=None):
        if obj is not None and has_regulatory_history(obj):
            return False
        return super().has_delete_permission(request, obj)

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)  # the bulk delete does not ask each account
        return actions


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("customer_number", "full_name", "phone", "tax_code", "created_at")
    search_fields = ("customer_number", "full_name", "phone", "tax_code")
    # the If-Match of the app's edits: grown by every save, never typed
    readonly_fields = ("version",)

    def save_model(self, request, obj, form, change):
        """Audited with the admin user, like the app's writes (services.customers): the
        names of the changed fields, never their values."""
        super().save_model(request, obj, form, change)
        payload = {"customer_id": obj.pk, "customer_number": obj.customer_number, "version": obj.version}
        if change:
            payload["fields"] = sorted(form.changed_data)
        audit("customer.updated" if change else "customer.created", payload, actor=request.user, target=obj)


@admin.register(QueueTicket)
class QueueTicketAdmin(admin.ModelAdmin):
    """Read-only: transitions, removals and undo go through the app (services.queue)."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    list_display = ("queue_number", "campaign", "customer", "status", "olives_kg", "updated_at")
    list_filter = ("status", "campaign")
    search_fields = ("customer__full_name", "customer__customer_number")
    # Allocated by services.numbering: editing them by hand would break the sequence.
    readonly_fields = ("queue_number", "position", "campaign")


class _ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Campaign)
class CampaignAdmin(_ReadOnlyAdmin):
    """Campaigns are opened automatically on 1 July (``Campaign.current``)."""

    list_display = ("label", "start_date", "end_date", "is_current")


@admin.register(Counter)
class CounterAdmin(_ReadOnlyAdmin):
    list_display = ("key", "value", "updated_at")


@admin.register(MillingBatch)
class MillingBatchAdmin(admin.ModelAdmin):
    """Read-only: the oil is recorded through the app (services.queue.record_oil, audited)."""

    list_display = ("ticket", "started_at", "completed_at", "oil_liters")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(AuditEvent)
class AuditEventAdmin(_ReadOnlyAdmin):
    """Read-only: the audit trail must not be edited or deleted from the admin."""

    list_display = ("event_type", "actor_username", "target_type", "target_id", "created_at")
    list_filter = ("event_type", "actor_type")
    search_fields = ("event_type", "actor_username", "target_id")


@admin.register(Weighing)
class WeighingAdmin(_ReadOnlyAdmin):
    """Read-only: weighings change through the app, which locks them, keeps the partita
    rules and audits every edit (services.weighings)."""

    list_display = ("occurred_at", "customer", "gross_kg", "tare_kg", "net_kg", "source", "is_validated", "queue_ticket")
    list_filter = ("source", "movement_type", "is_validated")
    search_fields = ("customer__customer_number", "source_ref")


@admin.register(DeviceToken)
class DeviceTokenAdmin(admin.ModelAdmin):
    """Revoke or re-enable a device (``is_active``). Keys are issued by
    ``manage.py ensure_device_tokens`` from the environment, never typed here."""

    list_display = ("name", "key_prefix", "is_active", "last_used_at", "created_at")
    list_filter = ("is_active",)
    fields = ("name", "user", "key_prefix", "allowed_sources", "scopes", "is_active", "last_used_at", "created_at")
    readonly_fields = ("name", "user", "key_prefix", "allowed_sources", "scopes", "last_used_at", "created_at")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False  # deactivate instead: the audit trail references the device user

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if "is_active" in form.changed_data:
            event = "device.activated" if obj.is_active else "device.deactivated"
            audit(event, {"device": obj.name}, actor=request.user, target=obj)


@admin.register(PublicLink)
class PublicLinkAdmin(admin.ModelAdmin):
    """Public QR links: revoke one, or reissue it (new token, lockout cleared) when the
    name unlock was blocked by too many wrong answers."""

    list_display = ("token_prefix", "weighing", "created_at", "revoked_at", "unlock_failures", "unlock_locked_until")
    list_filter = ("revoked_at",)
    fields = ("token_prefix", "weighing", "created_at", "revoked_at", "unlock_failures", "unlock_locked_until")
    readonly_fields = fields
    actions = ["revoke", "reissue"]

    @admin.display(description="token")
    def token_prefix(self, obj):
        return f"{obj.token[:6]}…"  # the full token is a credential (anyone holding it sees the page)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    @admin.action(description="Revoca i link selezionati")
    def revoke(self, request, queryset):
        links = list(queryset.filter(revoked_at__isnull=True))
        for link in links:
            link.revoked_at = timezone.now()
            link.save(update_fields=["revoked_at"])
            audit("public_link.revoked", {"weighing_id": link.weighing_id}, actor=request.user, target=link)
        self.message_user(request, f"Link revocati: {len(links)}")

    @admin.action(description="Rigenera i link selezionati (nuovo QR, sblocco azzerato)")
    def reissue(self, request, queryset):
        links = list(queryset)
        for link in links:
            link.reissue()
            audit("public_link.reissued", {"weighing_id": link.weighing_id}, actor=request.user, target=link)
        self.message_user(request, f"Link rigenerati: {len(links)}")


@admin.register(SSOIdentity)
class SSOIdentityAdmin(admin.ModelAdmin):
    """SSO identities, created only by services.sso. Deleting one unlinks it: at the next SSO
    login that person is offered the link again (verified email and local password)."""

    list_display = ("user", "issuer", "created_at", "last_login_at")
    list_filter = ("issuer",)
    search_fields = ("user__username",)
    fields = ("user", "issuer", "subject", "created_at", "last_login_at")
    readonly_fields = fields

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def delete_model(self, request, obj):
        user, payload = obj.user, {"issuer": obj.issuer, "identity_id": obj.pk}
        super().delete_model(request, obj)
        audit("sso.unlinked", payload, actor=request.user, target=user)

    def delete_queryset(self, request, queryset):
        for identity in list(queryset.select_related("user")):
            self.delete_model(request, identity)

