"""Web push: the subscriptions of the signed-in user and the test push (``notifications/push/``).

The logic is in ``push_notifications``: no personal data reaches a push service (RFC 8030).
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
