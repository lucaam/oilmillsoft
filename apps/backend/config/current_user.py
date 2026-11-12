"""The request being served by this thread, for code that has no ``request`` argument
(model signals). Views pass the actor to the audit explicitly; signals read it from here.

The middleware stores the *request*, and the user is read lazily: DRF assigns the user it
authenticated (session or device token) back to the Django request, so signals see devices
too, and nothing outside a request (shell, Celery, tests calling code directly) can inherit
a previous request's user.
"""

from threading import local

_local = local()


def get_current_request():
    return getattr(_local, "request", None)


def get_current_user():
    request = get_current_request()
    return getattr(request, "user", None) if request is not None else None


class CurrentUserMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        _local.request = request
        try:
            return self.get_response(request)
        finally:
            _local.request = None
