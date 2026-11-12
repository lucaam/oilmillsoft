# Re-exports so existing imports (e.g. `from oilmill.views import X` in config/urls.py)
# keep working after the split of the former monolithic views.py into this package.
from .auth import auth_login, auth_logout, auth_state, bootstrap_first_user
from .common import health, home
from .customers import CustomerViewSet
from .debug_admin import (
    UserManagementViewSet,
    debug_reset_and_seed,
    debug_reset_production_clean,
    debug_seed_test_data,
)
from .oidc_views import (
    app_settings_sync,
    oidc_callback,
    oidc_confirm_link,
    oidc_discover,
    oidc_login,
    oidc_pending_link,
    oidc_reject_link,
)
from .profile_public import (
    current_user,
    public_link_detail,
    public_link_qr,
    public_link_unlock,
    public_queue,
    push_subscription,
    send_customer_notification,
)
from .queue import (
    MillingBatchViewSet,
    QueueTicketViewSet,
    StorageTankViewSet,
    TankMovementViewSet,
)
from .reference import (
    ISTATCommuneListView,
    ISTATCountryListView,
    ISTATProvinceDetailView,
    ISTATProvinceListView,
    address_suggestions,
)
from .settings_dashboard import (
    AppSettingsView,
    DeviceHeartbeatView,
    ScaleConfigurationView,
    TodaysCustomerChargeDetailView,
    WeighingSettingsView,
    dashboard_summary,
    operations_insights,
    todays_customer_charges,
)
from .weighings import AuditEventsView, WeighingIngestView, WeighingViewSet

__all__ = [
    "health",
    "home",
    "CustomerViewSet",
    "QueueTicketViewSet",
    "MillingBatchViewSet",
    "StorageTankViewSet",
    "TankMovementViewSet",
    "WeighingViewSet",
    "AuditEventsView",
    "WeighingIngestView",
    "ISTATProvinceListView",
    "ISTATCountryListView",
    "ISTATCommuneListView",
    "address_suggestions",
    "ISTATProvinceDetailView",
    "current_user",
    "public_queue",
    "push_subscription",
    "send_customer_notification",
    "public_link_detail",
    "public_link_qr",
    "public_link_unlock",
    "auth_state",
    "auth_login",
    "bootstrap_first_user",
    "auth_logout",
    "dashboard_summary",
    "operations_insights",
    "todays_customer_charges",
    "TodaysCustomerChargeDetailView",
    "WeighingSettingsView",
    "AppSettingsView",
    "DeviceHeartbeatView",
    "ScaleConfigurationView",
    "oidc_login",
    "oidc_callback",
    "oidc_pending_link",
    "oidc_confirm_link",
    "oidc_reject_link",
    "app_settings_sync",
    "oidc_discover",
    "debug_reset_and_seed",
    "debug_reset_production_clean",
    "debug_seed_test_data",
    "UserManagementViewSet",
]
