# Re-exports so existing imports (e.g. `from oilmill.views import X` in config/urls.py)
# keep working after the split of the former monolithic views.py into this package.
from .common import health, home

from .customers import CustomerViewSet
from .queue import (
    QueueTicketViewSet,
    MillingBatchViewSet,
    StorageTankViewSet,
    TankMovementViewSet,
)
from .weighings import WeighingViewSet, AuditEventsView, WeighingIngestView
from .reference import (
    ISTATProvinceListView,
    ISTATCountryListView,
    ISTATCommuneListView,
    ISTATProvinceDetailView,
    address_suggestions,
)
from .profile_public import (
    current_user,
    public_queue,
    push_subscription,
    send_customer_notification,
    public_unlock,
    public_weighing,
    public_weighing_qr,
)
from .auth import auth_state, auth_login, bootstrap_first_user, auth_logout
from .settings_dashboard import (
    dashboard_summary,
    operations_insights,
    todays_customer_charges,
    TodaysCustomerChargeDetailView,
    WeighingSettingsView,
    AppSettingsView,
    ScaleConfigurationView,
)
from .oidc_views import (
    oidc_login,
    oidc_callback,
    oidc_pending_link,
    oidc_confirm_link,
    oidc_reject_link,
    app_settings_sync,
    oidc_discover,
)
from .debug_admin import (
    debug_reset_and_seed,
    debug_reset_production_clean,
    debug_seed_test_data,
    UserManagementViewSet,
)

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
    "public_unlock",
    "public_weighing",
    "public_weighing_qr",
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
