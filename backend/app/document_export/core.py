"""Shared core for exporting markdown documents to other file formats.

Public entry point: :func:`export_document` (exported as ``exportDocument`` too).

Design
------
Every format is described by an :class:`ExportFormat` record (label, file
extension, MIME type) and implemented by a module-local function named
``export_<format>`` that takes ``(Document, ExportContext)`` and returns raw
bytes:

* ``document_export.pdf.export_pdf``   -- PDF  (WeasyPrint 70.0)
* ``document_export.docx.export_docx`` -- DOCX (python-docx 1.2.0)
* ``document_export.odp.export_odp``   -- ODP  (odfdo 3.28.0)

The core normalises the input document, dispatches by format name, runs the
exporter inside a private temporary directory that is always cleaned up, and
returns an :class:`ExportResult` with the bytes plus a sanitised filename and
the correct MIME type.

Library choices and licence audit: ``docs/document-export-libraries.md``.
"""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from importlib import import_module
from pathlib import Path
import re
import tempfile
from typing import Any, Callable, cast

__all__ = [
    "DEFAULT_BASENAME",
    "EXPORT_FORMATS",
    "EXTENSIONS",
    "MAX_FILENAME_STEM",
    "MIME_TYPES",
    "Document",
    "DocumentExportError",
    "ExportContext",
    "ExportFormat",
    "ExportNotImplementedError",
    "ExportResult",
    "ExportTooLargeError",
    "InvalidDocumentError",
    "UnsupportedFormatError",
    "exportDocument",
    "export_document",
    "export_filename",
    "format_spec",
    "normalize_document",
    "safe_basename",
    "temporary_export_dir",
    "temporary_export_file",
]

DEFAULT_BASENAME = "document"
MAX_FILENAME_STEM = 120

# Keep unicode letters and digits (Danish titles survive), drop path separators,
# quotes, control characters and every other punctuation mark.
_UNSAFE_FILENAME_CHARS = re.compile(r"[^\w.-]+", re.UNICODE)
_REPEATED_HYPHEN = re.compile(r"-{2,}")
_TRAILING_EXTENSION = re.compile(r"\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,7}$")


class DocumentExportError(Exception):
    """Base class for every document export failure.

    ``format`` names the requested format when it is known, so API layers can
    map errors to a status code without parsing the message.
    """

    def __init__(self, message: str, *, format: str | None = None) -> None:
        super().__init__(message)
        self.format = format


class UnsupportedFormatError(DocumentExportError, ValueError):
    """The requested export format is not one of the registered formats."""


class InvalidDocumentError(DocumentExportError, ValueError):
    """The supplied document object cannot be coerced into a Document."""


class ExportNotImplementedError(DocumentExportError, NotImplementedError):
    """The format is registered, but its exporter is still a stub."""


class ExportTooLargeError(DocumentExportError):
    """The document exceeds a format exporter's size limit."""


@dataclass(frozen=True)
class Document:
    """Input to every exporter: markdown source plus optional metadata.

    ``title`` wins when generating the download filename, then ``filename``,
    then the first markdown heading, then the generic ``document`` fallback.
    """

    source: str
    title: str | None = None
    filename: str | None = None

    @property
    def byte_size(self) -> int:
        return len(self.source.encode("utf-8"))


@dataclass(frozen=True)
class ExportFormat:
    """Metadata describing one supported export target."""

    name: str
    label: str
    extension: str
    media_type: str


@dataclass(frozen=True)
class ExportContext:
    """Per-export environment handed to an exporter function."""

    format: str
    temp_dir: Path
    options: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ExportResult:
    """Finished export: raw file bytes, download filename and MIME type."""

    content: bytes
    filename: str
    media_type: str
    format: str
    title: str | None = None


Exporter = Callable[[Document, ExportContext], bytes]


EXPORT_FORMATS: dict[str, ExportFormat] = {
    "pdf": ExportFormat(
        name="pdf",
        label="PDF",
        extension=".pdf",
        media_type="application/pdf",
    ),
    "docx": ExportFormat(
        name="docx",
        label="DOCX",
        extension=".docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    "odp": ExportFormat(
        name="odp",
        label="ODP",
        extension=".odp",
        media_type="application/vnd.oasis.opendocument.presentation",
    ),
}

MIME_TYPES: dict[str, str] = {
    spec.name: spec.media_type for spec in EXPORT_FORMATS.values()
}
EXTENSIONS: dict[str, str] = {
    spec.name: spec.extension for spec in EXPORT_FORMATS.values()
}


def format_spec(format: str) -> ExportFormat:
    """Normalise *format* and return its :class:`ExportFormat` record."""

    if not isinstance(format, str):
        raise UnsupportedFormatError(
            f"Unsupported export format {format!r}; expected one of: "
            f"{', '.join(EXPORT_FORMATS)}",
        )
    key = format.strip().lower().lstrip(".")
    try:
        return EXPORT_FORMATS[key]
    except KeyError:
        raise UnsupportedFormatError(
            f"Unsupported export format {format!r}; expected one of: "
            f"{', '.join(EXPORT_FORMATS)}",
            format=key,
        ) from None


def normalize_document(doc: Document | str | Mapping[str, Any]) -> Document:
    """Coerce markdown text, a Document or a mapping into :class:`Document`."""

    if isinstance(doc, Document):
        if not isinstance(doc.source, str):
            raise InvalidDocumentError("Document.source must be a string")
        return doc
    if isinstance(doc, str):
        return Document(source=doc)
    if isinstance(doc, Mapping):
        if "source" not in doc:
            raise InvalidDocumentError("Document mapping must contain a 'source' key")
        source = doc["source"]
        if not isinstance(source, str):
            raise InvalidDocumentError("Document.source must be a string")
        title = doc.get("title")
        filename = doc.get("filename")
        if title is not None and not isinstance(title, str):
            raise InvalidDocumentError("Document.title must be a string or None")
        if filename is not None and not isinstance(filename, str):
            raise InvalidDocumentError("Document.filename must be a string or None")
        return Document(source=source, title=title, filename=filename)
    raise InvalidDocumentError(
        "Document must be a markdown string, Document instance or mapping; "
        f"got {type(doc).__name__}"
    )


def safe_basename(name: str | None, *, fallback: str = DEFAULT_BASENAME) -> str:
    """Turn a title or filename into a safe filename stem without extension.

    Path separators and other unsafe runs collapse into a single hyphen,
    leading/trailing dots and hyphens are removed, and the result is capped at
    :data:`MAX_FILENAME_STEM` characters.  Unicode letters are preserved.
    """

    raw = (name or "").strip()
    # Drop a trailing filename extension (e.g. ``notes.md``) but keep dots that
    # belong to a title such as ``Report 2026.1``.
    stem = _TRAILING_EXTENSION.sub("", raw).replace("\\", "/").replace("/", "-")
    cleaned = _UNSAFE_FILENAME_CHARS.sub("-", stem)
    cleaned = _REPEATED_HYPHEN.sub("-", cleaned).strip(".-")
    if len(cleaned) > MAX_FILENAME_STEM:
        cleaned = cleaned[:MAX_FILENAME_STEM].rstrip(".-")
    return cleaned or fallback


def export_filename(document: Document, extension: str) -> str:
    """Build the download filename for *document* with *extension*."""

    from .markdown import first_heading

    candidates = [document.title, document.filename, first_heading(document.source)]
    for candidate in candidates:
        if candidate and candidate.strip():
            stem = safe_basename(candidate)
            break
    else:
        stem = DEFAULT_BASENAME
    suffix = extension if extension.startswith(".") else f".{extension}"
    return f"{stem}{suffix}"


@contextmanager
def temporary_export_dir(prefix: str = "plantpad-document-export-") -> Iterator[Path]:
    """Yield a private temporary directory, removed on exit."""

    with tempfile.TemporaryDirectory(prefix=prefix) as tmp:
        yield Path(tmp)


@contextmanager
def temporary_export_file(
    data: str | bytes | None = None,
    *,
    suffix: str = "",
    prefix: str = "plantpad-document-export-",
) -> Iterator[Path]:
    """Yield a path inside a private temp dir and clean it up on exit.

    When *data* is supplied the file is written before yielding (UTF-8 for
    text, raw bytes otherwise).  Exporters that shell out or need a real path on
    disk can write to the yielded ``export<suffix>`` path themselves.
    """

    with temporary_export_dir(prefix=prefix) as tmp:
        path = tmp / f"export{suffix}"
        if data is not None:
            if isinstance(data, bytes):
                path.write_bytes(data)
            else:
                path.write_text(data, encoding="utf-8")
        yield path


def _load_exporter(format_name: str) -> Exporter:
    try:
        module = import_module(f".{format_name}", __package__)
    except ImportError as exc:
        raise ExportNotImplementedError(
            f"{format_name.upper()} exporter module could not be imported: {exc}",
            format=format_name,
        ) from exc
    exporter = getattr(module, f"export_{format_name}", None)
    if not callable(exporter):
        raise ExportNotImplementedError(
            f"{format_name.upper()} exporter is not implemented", format=format_name
        )
    return cast(Exporter, exporter)


def export_document(
    doc: Document | str | Mapping[str, Any],
    format: str,
    *,
    options: Mapping[str, Any] | None = None,
) -> ExportResult:
    """Export markdown *doc* to *format* (``pdf``, ``docx`` or ``odp``).

    Returns an :class:`ExportResult` containing the file bytes, a sanitised
    download filename and the correct MIME type.  Raises a
    :class:`DocumentExportError` subclass on bad input or an unimplemented
    format; both are ``ValueError``/``NotImplementedError`` compatible where
    relevant.
    """

    document = normalize_document(doc)
    spec = format_spec(format)
    exporter = _load_exporter(spec.name)
    with temporary_export_dir() as temp_dir:
        context = ExportContext(
            format=spec.name,
            temp_dir=temp_dir,
            options=dict(options or {}),
        )
        content = exporter(document, context)
    if not isinstance(content, (bytes, bytearray, memoryview)):
        raise DocumentExportError(
            f"{spec.label} exporter returned {type(content).__name__}, expected bytes",
            format=spec.name,
        )
    content = bytes(content)
    if not content:
        raise DocumentExportError(
            f"{spec.label} exporter returned an empty file", format=spec.name
        )
    return ExportResult(
        content=content,
        filename=export_filename(document, spec.extension),
        media_type=spec.media_type,
        format=spec.name,
        title=document.title,
    )


# JavaScript/TypeScript-facing spelling used in the export specification.
exportDocument = export_document
