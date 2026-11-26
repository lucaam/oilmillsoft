"""The protected archive of the files that may hold personal data (wave G, G0-8;
docs/specs/parere-ondata-g.md §0): quality certificates, FatturaPA XML and SdI receipts, technical
reports of the spreading, FIR, inventory reports, HACCP attachments and compliance documents.

Like ``SianSubmission.content`` the bytes live in the database (``ProtectedFile.content``), never
under MEDIA_ROOT, which config/urls.py serves to anyone. The packages never write a
``ProtectedFile`` themselves:

- ``store(content, *, kind, filename, actor, content_type=None) -> ProtectedFile``: in the caller's
  transaction; the bytes (``bytes``, ``bytearray``, ``memoryview``, an uploaded or an open file)
  up to ``max_bytes()``, the ``sha256`` and the size computed here, the file name reduced to a
  plain name. Only the extensions of ``CONTENT_TYPES``, and only when the bytes are what the
  extension says (``sniff``: the PDF, PNG, JPEG, ZIP, PKCS#7 signatures, an XML that opens with
  ``<``, a text without NUL bytes); a name without an extension takes the one of its bytes. The
  content type stored is the extension's, never the one the client declared (security review of
  wave G, MEDIO 2). Audit ``archive.stored`` with id, kind, size and hash: never the file name,
  which may hold a person's name. 400 ``file_empty``, ``file_too_large``, ``invalid_kind``,
  ``invalid_file``, ``file_type_not_allowed`` (with ``allowed``), ``file_content_mismatch``
  (``ArchiveError``).
- ``download(protected_file, *, actor) -> (filename, bytes, content_type)``: what a download
  serves, audited ``archive.downloaded`` (id, kind, hash).

The HTTP side is in oilmill/views/archive.py: ``file_response`` (an attachment, ``Cache-Control:
no-store``, ``X-Content-Type-Options: nosniff``) and ``ProtectedFileView``, the STAFF base of the
packages' download views. A ``ProtectedFile`` is immutable and PROTECTed by the rows that cite it;
how long it is kept is the packages' retention policy (``quality_document_retention_years``,
``einvoice_retention_years``, ``haccp_retention_years``).
"""

import hashlib
import mimetypes
import re

from django.conf import settings

from ..models import ProtectedFile
from .audit import record as audit

DEFAULT_MAX_BYTES = 10 * 1024 * 1024
CHUNK = 64 * 1024
OCTET_STREAM = "application/octet-stream"
# the types a stored file may be served as: never HTML, SVG or a script
CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".xml": "application/xml",
    ".p7m": "application/pkcs7-mime",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".csv": "text/csv",
    ".txt": "text/plain",
    ".zip": "application/zip",
}
ALLOWED_TYPES = frozenset(CONTENT_TYPES.values()) | {"text/xml", OCTET_STREAM}
MAX_NAME = 200
SNIFF_BYTES = 8 * 1024
_BOMS = (b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")
_UNSAFE = re.compile(r"[\x00-\x1f\x7f\"\\;]+")


class ArchiveError(Exception):
    """A file refused by the archive: HTTP ``status`` and a stable ``code``; the views answer
    ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "File non accettato.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def max_bytes() -> int:
    """The largest file accepted (``PROTECTED_FILE_MAX_BYTES``, env ``OILMILL_PROTECTED_FILE_MAX_BYTES``,
    default 10 MiB)."""
    return int(getattr(settings, "PROTECTED_FILE_MAX_BYTES", DEFAULT_MAX_BYTES))


def clean_filename(filename) -> str:
    """A plain file name: the last path component, without control characters, quotes,
    backslashes or semicolons, at most 200 characters (the extension kept); "file" when nothing is
    left."""
    name = str(filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    name = " ".join(_UNSAFE.sub(" ", name).split()).strip(" .")
    if len(name) > MAX_NAME:
        stem, dot, extension = name.rpartition(".")
        if dot and 0 < len(extension) <= 10:
            name = f"{stem[:MAX_NAME - len(extension) - 1]}.{extension}"
        else:
            name = name[:MAX_NAME]
    return name or "file"


def content_type_for(filename, given=None) -> str:
    """The type a file is stored and served as: ``given`` when it is in the allow list, else the
    one of the extension in the allow list, else ``application/octet-stream``."""
    given = (given or "").split(";", 1)[0].strip().lower()
    if given in ALLOWED_TYPES and given != OCTET_STREAM:
        return given
    extension = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
    if extension in CONTENT_TYPES:
        return CONTENT_TYPES[extension]
    guessed = mimetypes.guess_type(filename)[0]
    return guessed if guessed in ALLOWED_TYPES else OCTET_STREAM


def extension_of(filename) -> str:
    """The lowercase extension of ``filename`` with its dot (``".pdf"``), ``""`` without one."""
    stem, dot, extension = str(filename or "").rpartition(".")
    return f".{extension.lower()}" if dot and stem and extension else ""


def _text_start(data):
    """The first bytes of a text with its byte order mark and the leading blanks removed, as
    ASCII-compatible bytes (UTF-16 decoded), or ``None`` when they are not a text."""
    head = data[:SNIFF_BYTES]
    if head.startswith((b"\xff\xfe", b"\xfe\xff")):
        head = head[2:].decode("utf-16-le" if head.startswith(b"\xff\xfe") else "utf-16-be", errors="ignore").encode("utf-8")
    elif head.startswith(_BOMS[0]):
        head = head[3:]
    if b"\x00" in head:
        return None
    return head.lstrip()


def _is_pkcs7(data):
    """A CAdES/PKCS#7 envelope: DER (a SEQUENCE, ``0x30``), or its base64/PEM form."""
    if data[:1] == b"\x30":
        return True
    start = _text_start(data)
    return start is not None and start.startswith((b"MI", b"-----BEGIN"))


# what the bytes of each extension must look like
_SIGNATURES = {
    ".pdf": lambda data: b"%PDF" in data[:1024],
    ".png": lambda data: data.startswith(b"\x89PNG\r\n\x1a\n"),
    ".jpg": lambda data: data.startswith(b"\xff\xd8\xff"),
    ".jpeg": lambda data: data.startswith(b"\xff\xd8\xff"),
    ".zip": lambda data: data.startswith((b"PK\x03\x04", b"PK\x05\x06")),
    ".p7m": _is_pkcs7,
    ".xml": lambda data: (_text_start(data) or b"").startswith(b"<"),
    ".csv": lambda data: _text_start(data) is not None,
    ".txt": lambda data: _text_start(data) is not None,
}
# the order a name without an extension is recognised in: the binary signatures first
_SNIFF_ORDER = (".pdf", ".png", ".jpg", ".zip", ".xml")


def sniff(data) -> str:
    """The extension the bytes look like (``_SNIFF_ORDER``), ``""`` when none."""
    return next((extension for extension in _SNIFF_ORDER if _SIGNATURES[extension](data)), "")


def _checked_name(name, data):
    """``name`` with an allowed extension that its bytes match; a name without one takes the
    extension of its bytes."""
    extension = extension_of(name)
    if not extension:
        extension = sniff(data)
        if not extension:
            raise ArchiveError(400, "file_type_not_allowed", "Tipo di file non ammesso.", allowed=sorted(CONTENT_TYPES))
        name = clean_filename(f"{name}{extension}")
    if extension not in CONTENT_TYPES:
        raise ArchiveError(400, "file_type_not_allowed", "Tipo di file non ammesso.", allowed=sorted(CONTENT_TYPES))
    if not _SIGNATURES[extension](data):
        raise ArchiveError(400, "file_content_mismatch", "Il contenuto del file non corrisponde alla sua estensione.",
                           extension=extension)
    return name, CONTENT_TYPES[extension]


def _read(content, limit):
    """The bytes of ``content``, at most ``limit`` + 1 of them (to tell an oversized file)."""
    if isinstance(content, (bytes, bytearray, memoryview)):
        return bytes(content[: limit + 1])
    if hasattr(content, "chunks"):  # an UploadedFile
        data = bytearray()
        for chunk in content.chunks(CHUNK):
            data.extend(chunk)
            if len(data) > limit:
                break
        return bytes(data[: limit + 1])
    if hasattr(content, "read"):
        data = content.read(limit + 1)
        if isinstance(data, (bytes, bytearray)):
            return bytes(data)
    raise ArchiveError(400, "invalid_file", "File non leggibile.")


def store(content, *, kind, filename, actor, content_type=None) -> ProtectedFile:
    """Keep ``content`` in the protected archive (see the module): the new ``ProtectedFile``.
    ``content_type`` is accepted for the callers' sake and ignored: the type is the extension's."""
    if kind not in dict(ProtectedFile.KIND_CHOICES):
        raise ArchiveError(400, "invalid_kind", "Tipo di file non previsto.")
    limit = max_bytes()
    data = _read(content, limit)
    if not data:
        raise ArchiveError(400, "file_empty", "Il file è vuoto.")
    if len(data) > limit:
        raise ArchiveError(400, "file_too_large", "File troppo grande.", max_bytes=limit)
    name, stored_type = _checked_name(clean_filename(filename or getattr(content, "name", "")), data)
    # the type the client declared (``content_type``, the upload's) is never trusted: the extension's
    row = ProtectedFile.objects.create(
        kind=kind, content=data, filename=name, content_type=stored_type,
        size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
        created_by=actor if getattr(actor, "pk", None) else None,
    )
    audit("archive.stored", {"file_id": row.id, "kind": row.kind, "size_bytes": row.size_bytes, "sha256": row.sha256},
          actor=actor, target=row)
    return row


def download(protected_file, *, actor):
    """``(filename, bytes, content_type)`` of a download of ``protected_file``, audited without the
    name nor the content."""
    audit("archive.downloaded", {"file_id": protected_file.id, "kind": protected_file.kind, "sha256": protected_file.sha256},
          actor=actor, target=protected_file)
    return (protected_file.filename, bytes(protected_file.content),
            content_type_for(protected_file.filename, protected_file.content_type))
