"""The HTTP side of the protected archive: ``file_response`` (an attachment, ``no-store``, ``nosniff``) and
``ProtectedFileView``, the STAFF base of the download views (``get_file`` returns the file or None: 404)."""

from django.http import HttpResponse
from django.utils.http import content_disposition_header
from rest_framework.views import APIView

from ..permissions import STAFF, roles_required
from ..services import archive
from .common import error_response


def no_store(response):
    response["Cache-Control"] = "no-store"
    response["Pragma"] = "no-cache"
    return response


class NoStoreMixin:
    """``Cache-Control: no-store`` on every answer of the view, replays and refusals included."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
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
            return no_store(error_response("File non trovato.", code="not_found", http_status=404))
        return file_response(protected_file, actor=request.user)
