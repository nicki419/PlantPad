"""ODP export stub for markdown documents.

Approved library: odfdo 3.28.0 (Apache-2.0).  See
``docs/document-export-libraries.md`` for the licence audit and rejected
commercial candidates.

Implementation contract
-----------------------
``export_odp(document, context) -> bytes``
  * Map the shared markdown token stream
    (:func:`app.document_export.markdown.parse_markdown`) to slides: a new
    ``odfdo.DrawPage`` per top-level heading, sub-headings as slide titles or
    bullet groups, bullet lists as slide bullet points, code blocks as
    monospace content, and overflow content split onto continuation slides.
  * Use ``odfdo.Document.new("presentation")`` (or ``odfdo.Document("presentation")``)
    and save to an ``io.BytesIO`` buffer.  The ODP zip must contain the
    ``mimetype`` entry first with
    ``application/vnd.oasis.opendocument.presentation``.
  * ``context.temp_dir`` is a private directory cleaned up by the core.
  * Return non-empty bytes; the core wraps them in an ``ExportResult`` with the
    ``.odp`` filename and presentation MIME type.
"""

from __future__ import annotations

from .core import Document, ExportContext, ExportNotImplementedError


def export_odp(document: Document, context: ExportContext) -> bytes:
    """Render *document* to ODP bytes (not implemented yet)."""

    raise ExportNotImplementedError(
        "ODP export is not implemented yet", format="odp"
    )
