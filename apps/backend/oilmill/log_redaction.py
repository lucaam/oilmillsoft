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


class RedactPublicTokens(logging.Filter):
    def filter(self, record):
        # the message as it will be written, whatever its arguments are (an exception, an object with a path in its
        # repr): masked, then frozen without arguments
        try:
            message = record.getMessage()
        except Exception:  # a broken record is the logging module's to report
            return True
        record.msg, record.args = redact(message), ()
        if record.exc_info and not record.exc_text:
            record.exc_text = redact(logging.Formatter().formatException(record.exc_info))
        return True
