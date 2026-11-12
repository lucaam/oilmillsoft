"""Websocket authentication from the Django session, without side effects on the session.

channels' own ``get_user`` ignores ``SECRET_KEY_FALLBACKS`` and *flushes* the session when
the auth hash does not match the current key: during a key rotation the first socket would
log the user out of the HTTP app too. Here a mismatch only makes the socket anonymous (the
consumer closes it with 4401); the HTTP side keeps owning the session lifecycle (Django
re-hashes the session with the new key on the next request).
"""

from channels.auth import AuthMiddleware
from channels.db import database_sync_to_async
from channels.sessions import SessionMiddlewareStack
from django.conf import settings
from django.utils.crypto import constant_time_compare


@database_sync_to_async
def get_session_user(scope):
    from django.contrib.auth import BACKEND_SESSION_KEY, HASH_SESSION_KEY, SESSION_KEY, get_user_model, load_backend
    from django.contrib.auth.models import AnonymousUser

    session = scope.get("session")
    if session is None:
        return AnonymousUser()
    try:
        user_id = get_user_model()._meta.pk.to_python(session[SESSION_KEY])
        backend_path = session[BACKEND_SESSION_KEY]
    except KeyError:
        return AnonymousUser()
    if backend_path not in settings.AUTHENTICATION_BACKENDS:
        return AnonymousUser()
    user = load_backend(backend_path).get_user(user_id)  # None for inactive accounts
    if user is None:
        return AnonymousUser()
    session_hash = session.get(HASH_SESSION_KEY) or ""
    candidates = [user.get_session_auth_hash(), *user.get_session_auth_fallback_hash()]
    if not session_hash or not any(constant_time_compare(session_hash, candidate) for candidate in candidates):
        return AnonymousUser()
    return user


class SessionUserAuthMiddleware(AuthMiddleware):
    async def resolve_scope(self, scope):
        scope["user"]._wrapped = await get_session_user(scope)


def SessionAuthMiddlewareStack(inner):  # noqa: N802 - mirrors channels.auth.AuthMiddlewareStack
    return SessionMiddlewareStack(SessionUserAuthMiddleware(inner))
