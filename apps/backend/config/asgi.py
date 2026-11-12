import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

# Initialise Django (apps registry) before importing anything that touches models:
# the websocket consumers import the role permissions, which import the models.
django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from channels.security.websocket import OriginValidator  # noqa: E402
from django.conf import settings  # noqa: E402
from django.contrib.staticfiles.handlers import ASGIStaticFilesHandler  # noqa: E402

from oilmill.realtime import allowed_websocket_origins  # noqa: E402
from oilmill.routing import websocket_urlpatterns  # noqa: E402
from oilmill.ws_auth import SessionAuthMiddlewareStack  # noqa: E402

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
