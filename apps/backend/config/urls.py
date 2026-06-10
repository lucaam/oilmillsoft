from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from oilmill.views import (
    CustomerViewSet,
    QueueTicketViewSet,
    MillingBatchViewSet,
    WeighingViewSet,
    WeighingIngestView,
    health,
    home,
)

router = DefaultRouter()
router.register("customers", CustomerViewSet, basename="customer")
router.register("queue-tickets", QueueTicketViewSet, basename="queue-ticket")
router.register("milling-batches", MillingBatchViewSet, basename="milling-batch")
router.register("weighings", WeighingViewSet, basename="weighing")

urlpatterns = [
    path("", home),
    path("admin/", admin.site.urls),
    path("healthz", health),
    path("api/v1/weighings/ingest/", WeighingIngestView.as_view()),
    path("api/v1/", include(router.urls)),
]
