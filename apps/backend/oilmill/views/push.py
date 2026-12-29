"""Web push: the subscriptions of the signed-in user and the test push.

Paths relative to /api/v1/ (included by config/urls.py before the router). Permissions in
``permissions.PushRoles`` (the capability ``notifications.push``), the logic in
``push_notifications``. Errors are ``{detail, code}``.

- ``GET notifications/push/`` (every role) -> ``{public_key, enabled, push_events}``: ``enabled``
  false, ``public_key`` empty and ``push_events`` empty without both VAPID keys, with the outbound
  switch or the administrator's general switch (``AdminPolicy.push_enabled``) off, or for a role
  that receives no push (viewer); ``push_events`` lists the events the server may push to this
  user (``push_notifications.push_state``).
- ``POST notifications/push/`` (``notifications.push``) ``{subscription: {endpoint, keys: {p256dh, auth}}}``
  -> ``{subscribed: true}``: upsert by the endpoint normalized, the row passes to the current user;
  another user's row only with the same keys, else 409 ``push_subscription_conflict``; at most 10
  per user, the least recent replaced. Accepted also while the server does not push (no keys, a
  switch off): the row waits for the push to be on again. 400 ``push_subscription_invalid`` or
  ``push_endpoint_not_allowed``, 429 ``throttled`` (scope ``push_subscribe``).
- ``DELETE notifications/push/`` (every role) ``{endpoint}`` -> 204: the user's row of that endpoint.
- ``POST notifications/push/test/`` (``notifications.push``) ``{endpoint?}`` -> ``{sent, failed}``: the
  test push to the user's 5 most recent devices (only ``endpoint``'s when given), sent from the request. 409
  ``push_not_configured`` while the server does not push (``push_notifications.push_active``), 404
  ``push_no_subscription``, 429 ``throttled`` (scope ``push_test``).
"""

from django.urls import path
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import push_notifications as push
from ..permissions import PushRoles
from ..throttling import PushSubscribeRateThrottle, PushTestRateThrottle


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


class PushApiView(APIView):
    permission_classes = [PushRoles]

    def handle_exception(self, exc):
        if isinstance(exc, push.PushError):
            return Response(exc.as_dict(), status=exc.status)
        response = super().handle_exception(exc)
        if isinstance(exc, APIException) and isinstance(response.data, dict):
            response.data.setdefault("code", exc.default_code)  # not_authenticated, permission_denied, throttled
        return response


class PushSubscriptionView(PushApiView):
    def get_throttles(self):
        return [PushSubscribeRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        return Response(push.push_state(request.user))

    def post(self, request):
        push.subscribe(request.user, request.data)
        return Response({"subscribed": True})

    def delete(self, request):
        push.unsubscribe(request.user, _body(request).get("endpoint"))
        return Response(status=status.HTTP_204_NO_CONTENT)


class PushTestView(PushApiView):
    throttle_classes = [PushTestRateThrottle]

    def post(self, request):
        return Response(push.send_test_push(request.user, _body(request).get("endpoint")))


urlpatterns = [
    path("notifications/push/", PushSubscriptionView.as_view(), name="push-subscription"),
    path("notifications/push/test/", PushTestView.as_view(), name="push-test"),
]
