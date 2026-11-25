"""The protected archive of wave G (G0-8; docs/specs/parere-ondata-g.md §0, Q-18, F-15):
``services.archive.store`` keeps the bytes in the database with their sha256 (never under
MEDIA_ROOT), ``views.archive.ProtectedFileView`` serves them to the STAFF only, as an attachment
that no cache keeps, and the audit never names the file."""

import hashlib

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, models, transaction
from django.db.models import ProtectedError
from rest_framework.test import APIRequestFactory, force_authenticate

from oilmill.models import AuditEvent, OilAnalysis, ProtectedFile
from oilmill.services import archive
from oilmill.tests.factories import OilAnalysisFactory, ProtectedFileFactory, UserFactory
from oilmill.views.archive import ProtectedFileView

pytestmark = pytest.mark.django_db

PDF = b"%PDF-1.4\n% certificato di Mario Rossi, CF RSSMRA80A01H501U\n%%EOF\n"


class CertificateView(ProtectedFileView):
    """A package's download view: the certificate of an analysis."""

    def get_file(self, request, pk):
        analysis = OilAnalysis.objects.select_related("certificate").filter(pk=pk).first()
        return analysis.certificate if analysis is not None else None


def _get(user, pk):
    request = APIRequestFactory().get(f"/api/v1/quality/analyses/{pk}/certificate/")
    if user is not None:
        force_authenticate(request, user=user)
    return CertificateView.as_view()(request, pk=pk)


def test_store_keeps_the_bytes_in_the_database_with_their_hash(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    actor = UserFactory(role="office")
    stored = archive.store(PDF, kind=ProtectedFile.KIND_QUALITY_CERTIFICATE, filename="../../RdP Rossi\x00 12.pdf",
                           actor=actor)
    row = ProtectedFile.objects.get(pk=stored.pk)
    assert bytes(row.content) == PDF
    assert (row.sha256, row.size_bytes) == (hashlib.sha256(PDF).hexdigest(), len(PDF))
    assert (row.filename, row.content_type, row.kind, row.created_by) == (
        "RdP Rossi 12.pdf", "application/pdf", "quality_certificate", actor)
    # nothing on the disk: MEDIA_ROOT is served without authentication
    assert list(tmp_path.rglob("*")) == []
    assert not any(isinstance(field, models.FileField) for field in ProtectedFile._meta.get_fields())
    event = AuditEvent.objects.get(event_type="archive.stored")
    assert event.payload == {"file_id": row.id, "kind": "quality_certificate", "size_bytes": len(PDF), "sha256": row.sha256}
    assert (event.actor, event.target_type, event.target_id) == (actor, "protectedfile", str(row.id))
    assert "Rossi" not in str(event.payload) and "RdP" not in str(event.payload)


def test_store_takes_an_uploaded_file_and_allows_only_safe_types():
    actor = UserFactory(role="office")
    upload = SimpleUploadedFile("ricevuta.xml", b"<RicevutaConsegna/>", content_type="text/xml; charset=utf-8")
    receipt = archive.store(upload, kind=ProtectedFile.KIND_SDI_RECEIPT, filename=None, actor=actor)
    assert (receipt.filename, receipt.content_type, bytes(receipt.content)) == ("ricevuta.xml", "text/xml", b"<RicevutaConsegna/>")
    # a type that a browser would run is never stored as such
    page = archive.store(b"<script>alert(1)</script>", kind=ProtectedFile.KIND_OTHER, filename="pagina.html",
                         content_type="text/html", actor=actor)
    assert page.content_type == "application/octet-stream"
    svg = archive.store(b"<svg/>", kind=ProtectedFile.KIND_OTHER, filename="logo.svg", content_type="image/svg+xml", actor=actor)
    assert svg.content_type == "application/octet-stream"
    assert archive.store(b"x", kind=ProtectedFile.KIND_FIR, filename="FIR.PDF", actor=actor).content_type == "application/pdf"
    assert archive.store(b"x", kind=ProtectedFile.KIND_FIR, filename="", actor=actor).filename == "file"
    long_name = "a" * 300 + ".pdf"
    assert archive.clean_filename(long_name) == "a" * 196 + ".pdf"
    assert archive.clean_filename('nome"; filename="altro.exe') == "nome filename= altro.exe"


def test_store_refuses_empty_oversized_unknown_and_unreadable_files(settings):
    actor = UserFactory(role="office")
    settings.PROTECTED_FILE_MAX_BYTES = 10
    for content, kind, code in (
        (b"", ProtectedFile.KIND_FIR, "file_empty"),
        (b"12345678901", ProtectedFile.KIND_FIR, "file_too_large"),
        (b"ok", "photos", "invalid_kind"),
        (12345, ProtectedFile.KIND_FIR, "invalid_file"),
    ):
        with pytest.raises(archive.ArchiveError) as refused:
            archive.store(content, kind=kind, filename="f.pdf", actor=actor)
        assert (refused.value.status, refused.value.code) == (400, code)
    assert archive.store(b"1234567890", kind=ProtectedFile.KIND_FIR, filename="f.pdf", actor=actor).size_bytes == 10
    big = SimpleUploadedFile("grande.pdf", b"x" * 25)
    with pytest.raises(archive.ArchiveError) as refused:
        archive.store(big, kind=ProtectedFile.KIND_FIR, filename=None, actor=actor)
    assert refused.value.as_dict() == {"detail": "File troppo grande.", "code": "file_too_large", "max_bytes": 10}
    assert ProtectedFile.objects.count() == 1
    assert not AuditEvent.objects.filter(event_type="archive.stored", payload__kind="photos").exists()


def test_the_database_refuses_a_file_without_bytes_name_or_a_real_hash():
    for fields in ({"size_bytes": 0}, {"sha256": "abc"}, {"sha256": "A" * 64}, {"filename": ""}):
        with pytest.raises(IntegrityError), transaction.atomic():
            ProtectedFileFactory(**fields)
    certificate = ProtectedFileFactory()
    OilAnalysisFactory(certificate=certificate)
    with pytest.raises(ProtectedError):
        certificate.delete()  # a file in use is never deleted


def test_the_download_is_for_the_staff_only_and_never_cached():
    certificate = archive.store(PDF, kind=ProtectedFile.KIND_QUALITY_CERTIFICATE, filename="Certificato Rossi è.pdf",
                                actor=UserFactory(role="office"))
    analysis = OilAnalysisFactory(certificate=certificate)
    for role in ("tablet", "forklift", "viewer"):
        assert _get(UserFactory(role=role), analysis.pk).status_code == 403, role
    assert _get(None, analysis.pk).status_code == 403  # anonymous: session authentication only
    assert not AuditEvent.objects.filter(event_type="archive.downloaded").exists()
    for role in ("office", "admin", "superuser"):
        user = UserFactory(role=role)
        response = _get(user, analysis.pk)
        assert response.status_code == 200, role
        assert response.content == PDF
        assert response["Content-Type"] == "application/pdf"
        assert response["Cache-Control"] == "no-store" and response["Pragma"] == "no-cache"
        assert response["X-Content-Type-Options"] == "nosniff"
        assert response["Content-Length"] == str(len(PDF))
        assert response["Content-Disposition"] == (
            "attachment; filename*=utf-8''Certificato%20Rossi%20%C3%A8.pdf")
        event = AuditEvent.objects.filter(event_type="archive.downloaded").latest("id")
        assert event.payload == {"file_id": certificate.id, "kind": "quality_certificate", "sha256": certificate.sha256}
        assert event.actor == user


def test_a_missing_file_is_a_404_that_no_cache_keeps():
    response = _get(UserFactory(role="office"), 999999)
    response.render()
    assert (response.status_code, response["Cache-Control"]) == (404, "no-store")
    assert response.data == {"detail": "File non trovato.", "code": "not_found"}
    without_certificate = OilAnalysisFactory(certificate=None)
    assert _get(UserFactory(role="office"), without_certificate.pk).status_code == 404


def test_a_package_may_narrow_the_download_to_the_administrators():
    from oilmill.permissions import ADMINS, roles_required

    class TrainingCertificateView(CertificateView):
        permission_classes = [roles_required(*ADMINS)]

    analysis = OilAnalysisFactory(certificate=ProtectedFileFactory())

    def get(role):
        request = APIRequestFactory().get("/")
        force_authenticate(request, user=UserFactory(role=role))
        return TrainingCertificateView.as_view()(request, pk=analysis.pk).status_code

    assert (get("office"), get("admin")) == (403, 200)
