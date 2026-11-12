"""Realtime channels (/ws/customers/, /ws/operations/).

Events carry ids and non-personal fields only: clients refetch the details through the
API, which applies the usual role checks. Connections are accepted and then immediately
closed with an explicit code when not allowed, so the browser sees why (a rejected
handshake surfaces as an opaque 1006 and makes clients retry forever):

    4000  please reconnect (permissions changed)
    4401  not authenticated / session ended (logout, account disabled)
    4403  role not allowed on this channel
"""

import json

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer

from .permissions import ALL_ROLES, CUSTOMER_READERS, user_role

CLOSE_RECONNECT = 4000
CLOSE_UNAUTHENTICATED = 4401
CLOSE_FORBIDDEN = 4403


def user_group(user_id) -> str:
    """Per-user group used to force-close every socket of a user (logout/deactivation)."""
    return f"user-{user_id}"


class RealtimeConsumer(AsyncWebsocketConsumer):
    group_name = ""
    allowed_roles: tuple = ()

    async def connect(self):
        user = self.scope.get("user")
        role = await database_sync_to_async(user_role)(user) if user is not None else None
        await self.accept()
        if role is None:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        if role not in self.allowed_roles:
            await self.close(code=CLOSE_FORBIDDEN)
            return
        self.user_id = user.id
        self.groups_joined = [self.group_name, user_group(user.id)]
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)

    async def disconnect(self, close_code):
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def event_message(self, event):
        payload = event.get("payload", {})
        actor_id = payload.get("actor_id")
        if actor_id and actor_id == getattr(self, "user_id", None):
            return  # don't notify the user that caused the event
        await self.send(text_data=json.dumps(payload))

    async def force_disconnect(self, event):
        # 4401: session gone (client goes back to login); 4000: reconnect (e.g. role changed)
        await self.close(code=event.get("code", CLOSE_UNAUTHENTICATED))


class CustomerEventsConsumer(RealtimeConsumer):
    group_name = "customers"
    allowed_roles = CUSTOMER_READERS


class OperationsEventsConsumer(RealtimeConsumer):
    group_name = "operations"
    allowed_roles = ALL_ROLES
