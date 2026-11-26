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
    # the type stored is the extension's, never the one the client declared
    assert (receipt.filename, receipt.content_type, bytes(receipt.content)) == (
        "ricevuta.xml", "application/xml", b"<RicevutaConsegna/>")
    assert archive.store(PDF, kind=ProtectedFile.KIND_FIR, filename="FIR.PDF", actor=actor).content_type == "application/pdf"
    long_name = "a" * 300 + ".pdf"
    assert archive.clean_filename(long_name) == "a" * 196 + ".pdf"
    assert archive.clean_filename('nome"; filename="altro.exe') == "nome filename= altro.exe"


# the signatures of the allowed types (security review of wave G, MEDIO 2)
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 16
ZIP = b"PK\x03\x04" + b"\x00" * 26
P7M_DER = b"\x30\x82\x01\x00" + b"\x00" * 16
XML_UTF16 = "\ufeff<?xml version=\"1.0\" encoding=\"UTF-16\"?><Ricevuta/>".encode("utf-16-le")


@pytest.mark.parametrize(("filename", "content", "content_type"), [
    ("rdp.pdf", PDF, "application/pdf"),
    ("foto.png", PNG, "image/png"),
    ("foto.JPG", JPEG, "image/jpeg"),
    ("foto.jpeg", JPEG, "image/jpeg"),
    ("documenti.zip", ZIP, "application/zip"),
    ("IT01234567890_00001.xml.p7m", P7M_DER, "application/pkcs7-mime"),
    ("firmato.p7m", b"MIIBAAYJKoZIhvcNAQcCoIIB", "application/pkcs7-mime"),
    ("ricevuta.xml", b"\xef\xbb\xbf\n  <?xml version=\"1.0\"?><R/>", "application/xml"),
    ("ricevuta.xml", XML_UTF16, "application/xml"),
    ("letture.csv", b"data;temperatura\n2026-11-26;18,5\n", "text/csv"),
    ("note.txt", "nota è".encode(), "text/plain"),
])
def test_store_takes_the_allowed_types_when_their_bytes_match(filename, content, content_type):
    stored = archive.store(content, kind=ProtectedFile.KIND_OTHER, filename=filename, actor=UserFactory(role="office"),
                           content_type="text/html")
    assert (stored.filename, stored.content_type, bytes(stored.content)) == (filename, content_type, content)


@pytest.mark.parametrize(("filename", "content", "code"), [
    ("pagina.html", b"<script>alert(1)</script>", "file_type_not_allowed"),
    ("logo.svg", b"<svg/>", "file_type_not_allowed"),
    ("setup.exe", b"MZ\x90\x00", "file_type_not_allowed"),
    ("relazione.pdf.html", PDF, "file_type_not_allowed"),
    # a page renamed as a PDF, a script as a picture, a binary as a text
    ("report.pdf", b"<html><script>alert(1)</script></html>", "file_content_mismatch"),
    ("foto.png", b"<svg onload=alert(1)/>", "file_content_mismatch"),
    ("foto.jpg", PNG, "file_content_mismatch"),
    ("ricevuta.xml", b"MZ\x90\x00", "file_content_mismatch"),
    ("letture.csv", b"MZ\x90\x00\x03\x00", "file_content_mismatch"),
    ("firmato.p7m", b"<html/>", "file_content_mismatch"),
    ("FIR.PDF", b"x", "file_content_mismatch"),
    # without an extension: only bytes the archive recognises
    ("", b"x", "file_type_not_allowed"),
])
def test_store_refuses_other_types_and_bytes_that_are_not_what_the_name_says(filename, content, code):
    actor = UserFactory(role="office")
    with pytest.raises(archive.ArchiveError) as refused:
        archive.store(content, kind=ProtectedFile.KIND_OTHER, filename=filename, actor=actor, content_type="application/pdf")
    assert (refused.value.status, refused.value.code) == (400, code)
    if code == "file_type_not_allowed":
        assert refused.value.extra == {"allowed": sorted(archive.CONTENT_TYPES)}
    assert not ProtectedFile.objects.exists()
    assert not AuditEvent.objects.filter(event_type="archive.stored").exists()


def test_a_name_without_an_extension_takes_the_one_of_its_bytes():
    actor = UserFactory(role="office")
    upload = SimpleUploadedFile("ricevuta", b"<RicevutaConsegna/>", content_type="application/octet-stream")
    assert (archive.store(upload, kind=ProtectedFile.KIND_SDI_RECEIPT, filename=None, actor=actor).filename) == "ricevuta.xml"
    stored = archive.store(PDF, kind=ProtectedFile.KIND_FIR, filename="", actor=actor)
    assert (stored.filename, stored.content_type) == ("file.pdf", "application/pdf")
    assert archive.sniff(PNG) == ".png" and archive.sniff(b"plain") == ""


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
    assert archive.store(b"%PDF-1.4\n\n", kind=ProtectedFile.KIND_FIR, filename="f.pdf", actor=actor).size_bytes == 10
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
