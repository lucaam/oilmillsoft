from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve
from rest_framework.routers import DefaultRouter

from oilmill.views import (
    CustomerViewSet,
    ISTATCountryListView,
    ISTATCommuneListView,
    ISTATProvinceDetailView,
    ISTATProvinceListView,
    address_suggestions,
    MillingBatchViewSet,
    QueueTicketViewSet,
    StorageTankViewSet,
    TankMovementViewSet,
    UserManagementViewSet,
    AuditEventsView,
    WeighingIngestView,
    WeighingViewSet,
    ScaleConfigurationView,
    auth_login,
    auth_logout,
    auth_state,
    bootstrap_first_user,
    current_user,
    dashboard_summary,
    debug_reset_and_seed,
    debug_reset_production_clean,
    debug_seed_test_data,
    operations_insights,
    health,
    home,
    WeighingSettingsView,
    AppSettingsView,
    oidc_login,
    oidc_callback,
    oidc_discover,
    oidc_pending_link,
    oidc_confirm_link,
    oidc_reject_link,
    app_settings_sync,
    todays_customer_charges,
    TodaysCustomerChargeDetailView,
    public_queue,
    public_weighing,
    public_weighing_qr,
    public_unlock,
    push_subscription,
    send_customer_notification,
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
    path("api/v1/app-settings/sync/", app_settings_sync, name="app-settings-sync"),
    path("api/v1/operations/insights/", operations_insights, name="operations-insights"),
    path("api/v1/revenue/today-customers/", todays_customer_charges, name="revenue-today-customers"),
    path("api/v1/revenue/today-customers/<int:customer_id>/", TodaysCustomerChargeDetailView.as_view(), name="revenue-today-customer-detail"),
    path("api/v1/debug/reset-and-seed/", debug_reset_and_seed, name="debug-reset-seed"),
    path("api/v1/debug/reset-production-clean/", debug_reset_production_clean, name="debug-reset-production-clean"),
    path("api/v1/debug/seed-test-data/", debug_seed_test_data, name="debug-seed-test-data"),
    path("api/v1/weighings/ingest/", WeighingIngestView.as_view()),
    path("api/v1/public-queue/", public_queue),
    path("api/v1/public-weighings/<int:weighing_id>/", public_weighing),
    path("api/v1/public-weighings/<int:weighing_id>/qr/", public_weighing_qr),
    path("api/v1/public-queue/unlock/", public_unlock),
    path("api/v1/audit-events/", AuditEventsView.as_view()),
    path("api/v1/istat/provinces/", ISTATProvinceListView.as_view(), name="istat-provinces"),
    path("api/v1/istat/provinces/<str:code>/", ISTATProvinceDetailView.as_view(), name="istat-province-detail"),
    path("api/v1/istat/countries/", ISTATCountryListView.as_view(), name="istat-countries"),
    path("api/v1/istat/communes/", ISTATCommuneListView.as_view(), name="istat-communes"),
    path("api/v1/address/suggestions/", address_suggestions, name="address-suggestions"),
    path("api/v1/weighing-settings/", WeighingSettingsView.as_view(), name="weighing-settings"),
    path("api/v1/admin/scale-config/", ScaleConfigurationView.as_view(), name="scale-config"),
    path("api/v1/", include(router.urls)),
]

urlpatterns += [
    re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
]
