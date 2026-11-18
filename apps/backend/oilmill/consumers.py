"""Realtime channels (/ws/customers/, /ws/operations/, /ws/staff/).

Events carry ids and non-personal fields only: clients refetch the details through the
API, which applies the usual role checks. Connections are accepted and then immediately
closed with an explicit code when not allowed, so the browser sees why (a rejected
handshake surfaces as an opaque 1006 and makes clients retry forever):

    4000  please reconnect (permissions changed)
    4401  not authenticated / session ended (logout, account disabled)
    4403  role not allowed on this channel
"""

import hashlib
import json

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer

from .permissions import ALL_ROLES, CUSTOMER_READERS, STAFF, user_role

CLOSE_RECONNECT = 4000
CLOSE_UNAUTHENTICATED = 4401
CLOSE_FORBIDDEN = 4403


def user_group(user_id) -> str:
    """Per-user group: force-close every socket of a user (account disabled, role changed,
    password reset)."""
    return f"user-{user_id}"


def session_group(session_key) -> str:
    """Per-session group: a logout closes the sockets of that session only (the same account
    can be open on several tablets). Hashed: the session key is a credential."""
    return "session-" + hashlib.sha256(str(session_key).encode("utf-8")).hexdigest()[:32]


def _socket_id(session):
    from .realtime import session_socket_id  # realtime imports this module

    return session_socket_id(session)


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
        session = self.scope.get("session")
        socket_id = await database_sync_to_async(_socket_id)(session) if session is not None else None
        if socket_id:
            self.groups_joined.append(session_group(socket_id))
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)

    async def disconnect(self, close_code):
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def event_message(self, event):
        # Every event goes to every connection, the actor's included: another tablet logged
        # in with the same account must refresh too. The client skips the toast for its own
        # actions (payload ``actor_id``).
        await self.send(text_data=json.dumps(event.get("payload", {})))

    async def force_disconnect(self, event):
        # 4401: session gone (client goes back to login); 4000: reconnect (e.g. role changed)
        await self.close(code=event.get("code", CLOSE_UNAUTHENTICATED))


class CustomerEventsConsumer(RealtimeConsumer):
    group_name = "customers"
    allowed_roles = CUSTOMER_READERS


class OperationsEventsConsumer(RealtimeConsumer):
    group_name = "operations"
    allowed_roles = ALL_ROLES


class StaffEventsConsumer(RealtimeConsumer):
    """The office's own events (wave E, docs/specs/amministrazione-sian-pacchetti.md §1.4): only
    superuser, admin and office join the group ``staff`` (4403 for tablet, forklift and viewer).
    Published with ``services.staff_alerts.publish``: ids, states and counts only (credits,
    corrections, reconciliation, compliance overrides), never names or amounts."""

    group_name = "staff"
    allowed_roles = STAFF
