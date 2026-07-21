from threading import local

_local = local()


def set_current_user(user):
    setattr(_local, "user", user)


def get_current_user():
    return getattr(_local, "user", None)


def clear_current_user():
    if hasattr(_local, "user"):
        delattr(_local, "user")


class CurrentUserMiddleware:
    """Middleware to store the current request user in thread-local storage.

    This allows synchronous code (signals, model hooks) to access the
    user that initiated the request.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        try:
            set_current_user(getattr(request, "user", None))
            response = self.get_response(request)
            return response
        finally:
            clear_current_user()
