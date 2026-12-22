"""PDF export stub for markdown documents.

Approved library: WeasyPrint 70.0 (BSD-3-Clause, free for personal and
commercial use).  See ``docs/document-export-libraries.md`` for the licence
audit and the rejected candidates.

Implementation contract
-----------------------
``export_pdf(document, context) -> bytes``
  * Render ``document.source`` (markdown) to PDF bytes.
  * Use :func:`app.document_export.markdown.render_markdown_html` (or
    :func:`parse_markdown` if a custom renderer is built) so PDF output agrees
    with the other formats.
  * ``context.temp_dir`` is a private directory cleaned up by the core; put any
    generated HTML/CSS or downloaded image assets there.
  * Return non-empty bytes; the core wraps them in an ``ExportResult`` with the
    ``.pdf`` filename and ``application/pdf`` MIME type.
  * Handle empty documents, oversized documents and missing image assets by
    degrading gracefully or raising a ``DocumentExportError`` subclass.
"""

from __future__ import annotations

from .core import Document, ExportContext, ExportNotImplementedError


def export_pdf(document: Document, context: ExportContext) -> bytes:
    """Render *document* to PDF bytes (not implemented yet)."""

    raise ExportNotImplementedError(
        "PDF export is not implemented yet", format="pdf"
    )
