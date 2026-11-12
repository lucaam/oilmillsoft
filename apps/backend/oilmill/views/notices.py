"""F8, "olio pronto" notices (WP-AVV): /notification-templates/..., /notifications/...,
/customer-notifications/, /customers/{id}/notification-consent/.

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it
(e.g. ``path("cultivars/", ...)``). Permissions are declarative (oilmill.permissions).
Empty until the owner package adds its views (docs/specs/fase-2-funzioni-competitor.md §5.4).
"""

urlpatterns = []
