from django.urls import re_path

from .consumers import OperationsEventsConsumer, StaffEventsConsumer

websocket_urlpatterns = [
    re_path(r"ws/operations/$", OperationsEventsConsumer.as_asgi()),
    re_path(r"ws/staff/$", StaffEventsConsumer.as_asgi()),
]
