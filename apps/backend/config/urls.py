from django.apps import apps
from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve
from rest_framework.routers import DefaultRouter

from oilmill.admin_login import throttled_admin_login
from oilmill.views import (
    AppSettingsView,
    AuditEventsView,
    CustomerViewSet,
    DeviceHeartbeatView,
    ISTATCommuneListView,
    ISTATCountryListView,
    ISTATProvinceDetailView,
    ISTATProvinceListView,
    MillingBatchViewSet,
    QueueTicketViewSet,
    ScaleConfigurationView,
    TodaysCustomerChargeDetailView,
    UserManagementViewSet,
    WeighingIngestView,
    WeighingSettingsView,
    WeighingViewSet,
    address_suggestions,
    auth_login,
    auth_logout,
    auth_state,
    bootstrap_first_user,
    current_user,
    dashboard_summary,
    health,
    home,
    oidc_callback,
    oidc_confirm_link,
    oidc_discover,
    oidc_login,
    oidc_pending_link,
    oidc_reject_link,
    operations_insights,
    public_link_detail,
    public_link_qr,
    public_link_unlock,
    public_queue,
    push_subscription,
    send_customer_notification,
    todays_customer_charges,
)
from oilmill.views.tanks import StorageTankViewSet, TankMovementViewSet

FEATURE_URL_MODULES = (
    "provenance", "pricing", "receipts", "portal", "molenda", "campaign_stats", "notices",
    # wave E (docs/specs/amministrazione-sian-pacchetti.md §2 E0): empty until their package fills them
    "compliance", "stock", "credits", "reconciliation", "reminders", "tanks",
    # wave F (§2 F0): ADM-3, ADM-4, ADM-6, empty until their package fills them
    "bottling", "sian", "byproducts",
    # wave G (docs/specs/parere-ondata-g.md §0): WG-Q, WG-S, WG-F, WG-H; only their policy section
    # until their package fills them
    "quality", "pomace", "einvoicing", "haccp",
    # wave H (docs/specs/parere-ondata-h.md §0): WH-P, WH-C, WH-B, WH-E, WH-R, WH-I; only their policy
    # section until their package fills them
    "purchases", "cooperative", "booking", "labels", "retail", "plant",
)

router = DefaultRouter()
router.register("customers", CustomerViewSet, basename="customer")
router.register("queue-tickets", QueueTicketViewSet, basename="queue-ticket")
router.register("milling-batches", MillingBatchViewSet, basename="milling-batch")
router.register("storage-tanks", StorageTankViewSet, basename="storage-tank")
router.register("tank-movements", TankMovementViewSet, basename="tank-movement")
router.register("weighings", WeighingViewSet, basename="weighing")
router.register("users", UserManagementViewSet, basename="user-management")

urlpatterns = [
    path("", home),
    # before admin.site.urls: throttled login + "SSO only" policy (oilmill.admin_login)
    path("admin/login/", throttled_admin_login, name="admin-login"),
    path("admin/", admin.site.urls),
    path("healthz", health),
    path("api/v1/auth/state/", auth_state, name="auth-state"),
    path("api/v1/auth/login/", auth_login, name="auth-login"),
    path("api/v1/auth/bootstrap-first-user/", bootstrap_first_user, name="bootstrap-first-user"),
    path("api/v1/auth/logout/", auth_logout, name="auth-logout"),
    path("api/v1/auth/oidc/login/", oidc_login, name="oidc-login"),
    path("api/v1/auth/oidc/callback/", oidc_callback, name="oidc-callback"),
    path("api/v1/auth/oidc/discover/", oidc_discover, name="oidc-discover"),
    path("api/v1/auth/oidc/pending-link/", oidc_pending_link, name="oidc-pending-link"),
    path("api/v1/auth/oidc/confirm-link/", oidc_confirm_link, name="oidc-confirm-link"),
    path("api/v1/auth/oidc/reject-link/", oidc_reject_link, name="oidc-reject-link"),
    path("api/v1/notifications/push/", push_subscription, name="push-subscription"),
    path("api/v1/notifications/customer/", send_customer_notification, name="send-customer-notification"),
    path("api/v1/me/", current_user, name="current-user"),
    path("api/v1/dashboard/summary/", dashboard_summary, name="dashboard-summary"),
    path("api/v1/app-settings/", AppSettingsView.as_view(), name="app-settings"),
    path("api/v1/operations/insights/", operations_insights, name="operations-insights"),
    # ?date_from=&date_to= (default today); the "today-" paths are the former names
    path("api/v1/revenue/customers/", todays_customer_charges, name="revenue-customers"),
    path("api/v1/revenue/customers/<int:customer_id>/", TodaysCustomerChargeDetailView.as_view(), name="revenue-customer-detail"),
    path("api/v1/revenue/today-customers/", todays_customer_charges, name="revenue-today-customers"),
    path("api/v1/revenue/today-customers/<int:customer_id>/", TodaysCustomerChargeDetailView.as_view(), name="revenue-today-customer-detail"),
    path("api/v1/weighings/ingest/", WeighingIngestView.as_view()),
    path("api/v1/public-queue/", public_queue),
    # Public links use unguessable tokens (the old id-based URLs were enumerable).
    path("api/v1/public/links/<str:token>/", public_link_detail, name="public-link"),
    path("api/v1/public/links/<str:token>/qr/", public_link_qr, name="public-link-qr"),
    path("api/v1/public/links/<str:token>/unlock/", public_link_unlock, name="public-link-unlock"),
    path("api/v1/audit-events/", AuditEventsView.as_view()),
    path("api/v1/istat/provinces/", ISTATProvinceListView.as_view(), name="istat-provinces"),
    path("api/v1/istat/provinces/<str:code>/", ISTATProvinceDetailView.as_view(), name="istat-province-detail"),
    path("api/v1/istat/countries/", ISTATCountryListView.as_view(), name="istat-countries"),
    path("api/v1/istat/communes/", ISTATCommuneListView.as_view(), name="istat-communes"),
    path("api/v1/address/suggestions/", address_suggestions, name="address-suggestions"),
    path("api/v1/weighing-settings/", WeighingSettingsView.as_view(), name="weighing-settings"),
    path("api/v1/admin/scale-config/", ScaleConfigurationView.as_view(), name="scale-config"),
    path("api/v1/devices/heartbeat/", DeviceHeartbeatView.as_view(), name="device-heartbeat"),
    # Phase 2 features (docs/specs/fase-2-funzioni-competitor.md §3.2): each module owns its
    # urlpatterns, relative to /api/v1/, matched before the router.
    *(path("api/v1/", include(f"oilmill.views.{module}")) for module in FEATURE_URL_MODULES),
    # Development tools (debug reset and seed): only where the oilmill_dev app is installed,
    # never in production (config.settings, OILMILL_ENABLE_DEBUG_ENDPOINTS).
    *([path("api/v1/", include("oilmill_dev.urls"))] if apps.is_installed("oilmill_dev") else []),
    path("api/v1/", include(router.urls)),
]

urlpatterns += [
    re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
]
