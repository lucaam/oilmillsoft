"""The HTTP side of the protected archive (wave G, G0-8; services/archive.py): not a URL module.

- ``file_response(protected_file, *, actor) -> HttpResponse``: the download through
  ``archive.download`` (audited), always an attachment (the name RFC 6266/5987 encoded), with
  ``Cache-Control: no-store``, ``Pragma: no-cache`` and ``X-Content-Type-Options: nosniff``.
- ``ProtectedFileView``: the base of the packages' download views (e.g. the certificate of an
  analysis, the XML of an e-invoice). GET for the STAFF only (``roles_required(*STAFF)``); a
  subclass may narrow ``permission_classes`` (ADMINS for a training certificate) and implements
  ``get_file(request, **kwargs)``: the ``ProtectedFile`` to serve, or None (404, ``no-store`` too).
"""

from django.http import HttpResponse
from django.utils.http import content_disposition_header
from rest_framework.response import Response
from rest_framework.views import APIView

from ..permissions import STAFF, roles_required
from ..services import archive


def no_store(response):
    response["Cache-Control"] = "no-store"
    response["Pragma"] = "no-cache"
    return response


def file_response(protected_file, *, actor) -> HttpResponse:
    filename, data, content_type = archive.download(protected_file, actor=actor)
    response = HttpResponse(data, content_type=content_type)
    response["Content-Disposition"] = content_disposition_header(True, filename)
    response["Content-Length"] = str(len(data))
    response["X-Content-Type-Options"] = "nosniff"
    return no_store(response)


class ProtectedFileView(APIView):
    """GET (STAFF): a file of the protected archive (see the module)."""

    permission_classes = [roles_required(*STAFF)]

    def get_file(self, request, **kwargs):
        raise NotImplementedError("ProtectedFileView.get_file")

    def get(self, request, **kwargs):
        protected_file = self.get_file(request, **kwargs)
        if protected_file is None:
            return no_store(Response({"detail": "File non trovato.", "code": "not_found"}, status=404))
        return file_response(protected_file, actor=request.user)
