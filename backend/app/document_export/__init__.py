"""Shared document export core: markdown -> PDF / DOCX / ODP.

Import from here::

    from app.document_export import Document, exportDocument, export_document

``exportDocument(doc, format)`` and ``export_document(doc, format)`` are the
same function.  ``doc`` may be a markdown string, a :class:`Document`, or a
mapping with a ``source`` key; ``format`` is one of ``pdf``, ``docx``, ``odp``.
The result is an :class:`ExportResult` (bytes + sanitised filename + MIME type).

The markdown intermediate representation helpers live in
:mod:`app.document_export.markdown`.
"""

from __future__ import annotations

from .core import (
    DEFAULT_BASENAME,
    EXPORT_FORMATS,
    EXTENSIONS,
    MAX_FILENAME_STEM,
    MIME_TYPES,
    Document,
    DocumentExportError,
    ExportContext,
    ExportFormat,
    ExportNotImplementedError,
    ExportResult,
    ExportTooLargeError,
    InvalidDocumentError,
    UnsupportedFormatError,
    exportDocument,
    export_document,
    export_filename,
    format_spec,
    normalize_document,
    safe_basename,
    temporary_export_dir,
    temporary_export_file,
)
from .markdown import first_heading, parse_markdown, render_markdown_html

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
    "first_heading",
    "format_spec",
    "normalize_document",
    "parse_markdown",
    "render_markdown_html",
    "safe_basename",
    "temporary_export_dir",
    "temporary_export_file",
]
