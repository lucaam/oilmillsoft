# Re-exports so existing imports (e.g. `from oilmill.views import X` in config/urls.py)
# keep working after the split of the former monolithic views.py into this package.
from .auth import auth_login, auth_logout, auth_seen_version, auth_state, bootstrap_first_user
from .common import health, home
from .customers import CustomerViewSet
from .oidc_views import (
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
    send_customer_notification,
)
from .queue import (
    MillingBatchViewSet,
    QueueTicketViewSet,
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
from .tanks import StorageTankViewSet, TankMovementViewSet
from .users import UserManagementViewSet
from .weighings import AuditEventsView, AuditEventTypesView, WeighingIngestView, WeighingViewSet

__all__ = [
    "health",
    "home",
    "CustomerViewSet",
    "QueueTicketViewSet",
    "MillingBatchViewSet",
    "StorageTankViewSet",
    "TankMovementViewSet",
    "WeighingViewSet",
    "AuditEventTypesView",
    "AuditEventsView",
    "WeighingIngestView",
    "ISTATProvinceListView",
    "ISTATCountryListView",
    "ISTATCommuneListView",
    "address_suggestions",
    "ISTATProvinceDetailView",
    "current_user",
    "public_queue",
    "send_customer_notification",
    "public_link_detail",
    "public_link_qr",
    "public_link_unlock",
    "auth_state",
    "auth_login",
    "bootstrap_first_user",
    "auth_logout",
    "auth_seen_version",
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
    "oidc_discover",
    "UserManagementViewSet",
]
