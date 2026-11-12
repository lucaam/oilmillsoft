"""F5, customer portal (WP-PORT): /public/links/<token>/pin/, /portal/, /portal/receipt/
(public, permissions.PortalKeyRequired).

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it
(e.g. ``path("cultivars/", ...)``). Permissions are declarative (oilmill.permissions).
Empty until the owner package adds its views (docs/specs/fase-2-funzioni-competitor.md §5.4).
"""

urlpatterns = []
