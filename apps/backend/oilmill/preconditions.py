"""``If-Match`` preconditions on ``version`` (models.VersionedModel), for concurrent and
offline edits of customers, weighings and milling batches (docs/architecture.md, "Contratto
offline").

- ``expected_version(request)`` reads ``If-Match`` as ``"7"``, ``W/"7"`` or ``7``; no header
  (or ``*``) means "no precondition". Anything else: 400 ``invalid_precondition``.
- ``check_version(instance, expected)``: 412 ``version_mismatch`` with ``current_version``.
  Call it on the row locked with select_for_update(), inside the transaction that writes it:
  the 412 rolls the transaction back, so nothing is written and nothing is audited.
- Detail and write responses carry ``ETag: "<version>"`` (``with_etag``).
"""

import re

from rest_framework import status
from rest_framework.exceptions import APIException, ErrorDetail

IF_MATCH = re.compile(r'^\s*(?:W/)?"?(\d{1,10})"?\s*$')


class PreconditionFailed(APIException):
    """412 ``{"detail", "code": "version_mismatch", "current_version"}``."""

    status_code = status.HTTP_412_PRECONDITION_FAILED
    default_code = "version_mismatch"
    default_detail = "I dati sono stati modificati nel frattempo: ricarica e riprova."

    def __init__(self, current_version):
        super().__init__()
        self.current_version = current_version
        # set after __init__: APIException would turn the integer into a string
        self.detail = {
            "detail": ErrorDetail(self.default_detail, code=self.default_code),
            "code": self.default_code,
            "current_version": current_version,
        }


class InvalidPrecondition(APIException):
    """400 ``{"detail", "code": "invalid_precondition"}``: an If-Match that is not a version."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "invalid_precondition"
    default_detail = 'If-Match non valido: atteso il numero di versione, ad esempio "7".'

    def __init__(self):
        super().__init__()
        self.detail = {"detail": ErrorDetail(self.default_detail, code=self.default_code), "code": self.default_code}


def parse_if_match(value):
    """The version of an If-Match value; None when absent or ``*``."""
    if value is None or not value.strip() or value.strip() == "*":
        return None
    match = IF_MATCH.match(value)
    if match is None:
        raise InvalidPrecondition()
    return int(match.group(1))


def expected_version(request):
    return parse_if_match(request.headers.get("If-Match"))


def check_version(instance, expected):
    """Raise PreconditionFailed unless ``instance`` (locked) is at version ``expected``
    (None: no precondition)."""
    if expected is not None and instance.version != expected:
        raise PreconditionFailed(instance.version)


def etag(version) -> str:
    return f'"{version}"'


def with_etag(response, instance):
    """``response`` with the ETag of ``instance`` (a VersionedModel)."""
    if instance is not None and getattr(instance, "version", None) is not None:
        response["ETag"] = etag(instance.version)
    return response
