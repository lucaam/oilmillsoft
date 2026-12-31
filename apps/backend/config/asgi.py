import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

# Initialise Django (apps registry) before importing anything that touches models:
# the websocket consumers import the role permissions, which import the models.
django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter
from channels.security.websocket import OriginValidator
from django.conf import settings
from django.contrib.staticfiles.handlers import ASGIStaticFilesHandler

from oilmill.realtime import allowed_websocket_origins
from oilmill.routing import websocket_urlpatterns
from oilmill.ws_auth import SessionAuthMiddlewareStack

if settings.DEBUG:
    django_asgi_app = ASGIStaticFilesHandler(django_asgi_app)

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        # Explicit origins (CSRF-trusted): blocks cross-site WebSocket hijacking.
        "websocket": OriginValidator(
            # session auth that honours SECRET_KEY_FALLBACKS and never flushes the session
            SessionAuthMiddlewareStack(URLRouter(websocket_urlpatterns)),
            allowed_websocket_origins(),
        ),
    }
)
