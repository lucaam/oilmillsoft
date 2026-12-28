"""Domain errors and their rendering in the API.

A service refuses an operation by raising a ``DomainError`` subclass: the API answers
``{"detail", "code", **extra}`` with its ``status`` (``exception_handler``, registered in
``REST_FRAMEWORK["EXCEPTION_HANDLER"]``). ``extra`` holds only server-made data (ids, states,
codes, amounts as strings), never personal data.
"""

import math

from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler


class DomainError(Exception):
    """A refused operation: HTTP ``status``, a stable ``code`` (the client translates it), a
    user-facing ``detail`` (``default_detail`` when not given) and ``extra`` data.

    ``status``, ``code`` and ``detail`` are positional only: a ``status`` keyword is extra data
    (the state of a record), never the HTTP status."""

    default_detail = "Operazione non consentita."

    def __init__(self, status, code, detail=None, /, **extra):
        super().__init__(detail or self.default_detail)
        self.status = status
        self.code = code
        self.extra = extra

    @property
    def detail(self):
        return str(self)

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def exception_handler(exc, context):
    """DRF's handler, with a ``DomainError`` answered as ``as_dict()`` with its status and a
    ``code`` added to DRF's own errors (``not_found``, ``permission_denied``, ``throttled``...).
    Validation errors keep their field messages as they are."""
    if isinstance(exc, DomainError):
        return Response(exc.as_dict(), status=exc.status)
    response = drf_exception_handler(exc, context)
    if response is None or isinstance(exc, ValidationError) or not isinstance(response.data, dict):
        return response
    detail = response.data.get("detail")
    if detail is not None and "code" not in response.data:
        response.data["code"] = getattr(detail, "code", None) or getattr(exc, "default_code", "error")
    if isinstance(exc, Throttled):  # DRF's Italian text leaves the wait in English
        response.data["detail"] = _throttled_detail(exc.wait)
    return response


def _throttled_detail(wait):
    if wait is None:
        return "Troppe richieste: riprova più tardi."
    seconds = max(1, math.ceil(wait))
    return f"Troppe richieste: riprova tra {seconds} {'secondo' if seconds == 1 else 'secondi'}."
