"""A logging filter that masks the credentials of the public pages before a record is written: the token in the
path of a receipt's link, of the TV's QR and of a booking, and the ``t``/``token`` parameters of a query string.
Django logs every 4xx/5xx with its path (``django.request``), the development server every request."""

import logging
import re

MASK = "***"
TOKEN_SEGMENT = re.compile(r"(/public/(?:links|partite|booking)/)(?!availability(?:/|\s|$))[^/?#\s\"']+")
TOKEN_PARAMETER = re.compile(r"([?&](?:t|token)=)[^&#\s\"']+")


def redact(text: str) -> str:
    return TOKEN_PARAMETER.sub(rf"\g<1>{MASK}", TOKEN_SEGMENT.sub(rf"\g<1>{MASK}", text))


def _redacted(value):
    return redact(value) if isinstance(value, str) else value


class RedactPublicTokens(logging.Filter):
    def filter(self, record):
        record.msg = _redacted(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(_redacted(arg) for arg in record.args)
        elif isinstance(record.args, dict):
            record.args = {key: _redacted(value) for key, value in record.args.items()}
        return True
