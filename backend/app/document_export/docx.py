"""DOCX export stub for markdown documents.

Approved library: python-docx 1.2.0 (MIT).  See
``docs/document-export-libraries.md`` for the licence audit and rejected
commercial candidates.

Implementation contract
-----------------------
``export_docx(document, context) -> bytes``
  * Map the shared markdown token stream
    (:func:`app.document_export.markdown.parse_markdown`) to native Word
    constructs: Heading 1..N, runs for bold/italic, real bullet/numbered list
    styles, monospace style for code, indented blockquotes, Word tables,
    hyperlinks and embedded images.
  * Set document metadata (title from ``document.title`` or the first heading)
    and sensible page setup.
  * ``context.temp_dir`` is a private directory cleaned up by the core.
  * Return non-empty bytes (serialise into ``io.BytesIO``); the core wraps them
    in an ``ExportResult`` with the ``.docx`` filename and Word MIME type.
"""

from __future__ import annotations

from .core import Document, ExportContext, ExportNotImplementedError


def export_docx(document: Document, context: ExportContext) -> bytes:
    """Render *document* to DOCX bytes (not implemented yet)."""

    raise ExportNotImplementedError(
        "DOCX export is not implemented yet", format="docx"
    )
