"""Render PlantPad markdown as a paginated PDF with WeasyPrint."""

from __future__ import annotations

from html import escape

from .core import Document, DocumentExportError, ExportContext, ExportTooLargeError
from .markdown import first_heading, render_markdown_html

MAX_SOURCE_BYTES = 2 * 1024 * 1024
PDF_STYLESHEET = """
@page {
    size: A4;
    margin: 22mm 18mm 20mm 18mm;

    @bottom-center {
        content: counter(page) " / " counter(pages);
        font-size: 9pt;
        color: #666;
        font-family: "DejaVu Sans", sans-serif;
    }
}

body {
    margin: 0;
    font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #1a1a1a;
    overflow-wrap: break-word;
}

h1, h2, h3, h4, h5, h6 {
    margin: 1.3em 0 0.4em;
    font-weight: bold;
    line-height: 1.2;
    break-after: avoid;
}
h1 { font-size: 24pt; border-bottom: 1px solid #d0d7de; padding-bottom: 0.2em; }
h2 { font-size: 19pt; }
h3 { font-size: 15pt; }
h4 { font-size: 13pt; }
h5, h6 { font-size: 11pt; }
.markdown-body > :first-child { margin-top: 0; }

p { margin: 0 0 0.8em; }
strong { font-weight: bold; }
em { font-style: italic; }
del, s { text-decoration: line-through; }

ul, ol { margin: 0 0 0.8em; padding-left: 1.6em; }
li { margin: 0.2em 0; }
li > ul, li > ol { margin: 0.2em 0 0; }

code {
    font-family: "DejaVu Sans Mono", monospace;
    font-size: 0.9em;
    background: #f2f2f2;
    padding: 0.1em 0.25em;
}
pre {
    margin: 0 0 1em;
    background: #f6f8fa;
    border: 1px solid #d0d7de;
    padding: 10px 12px;
    font-size: 9.5pt;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    break-inside: avoid;
}
pre code { font-size: inherit; background: transparent; padding: 0; }

blockquote {
    margin: 0 0 1em;
    border-left: 4px solid #d0d7de;
    background: #f6f8fa;
    color: #505962;
    padding: 0.5em 0.9em;
    break-inside: avoid;
}
blockquote > :last-child { margin-bottom: 0; }

table { width: 100%; margin: 0 0 1em; border-collapse: collapse; }
th, td { border: 1px solid #c8c8c8; padding: 6px 8px; }
th { background: #f0f2f4; font-weight: bold; text-align: left; }
thead { display: table-header-group; }
tr { break-inside: avoid; }

a { color: #0b5cad; text-decoration: underline; }
a[href^="http"]::after {
    content: " (" attr(href) ")";
    font-size: 8.5pt;
    color: #666;
    word-break: break-all;
}
img { max-width: 100%; height: auto; break-inside: avoid; }
hr { margin: 1.4em 0; border: 0; border-top: 1px solid #d0d7de; }
"""


def build_pdf_html(document: Document) -> str:
    """Build a standalone HTML document using the shared markdown renderer."""
    title = document.title or first_heading(document.source) or "Document"
    body = render_markdown_html(document.source)
    return (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        f"<title>{escape(title)}</title><style>{PDF_STYLESHEET}</style>"
        f'</head><body><main class="markdown-body">{body}</main></body></html>'
    )


def export_pdf(document: Document, context: ExportContext) -> bytes:
    """Render markdown to PDF bytes in memory."""
    source_size = document.byte_size
    if source_size > MAX_SOURCE_BYTES:
        raise ExportTooLargeError(
            f"Document is too large to export as PDF "
            f"({source_size} bytes; limit {MAX_SOURCE_BYTES} bytes)",
            format="pdf",
        )

    try:
        try:
            from weasyprint import HTML
            from weasyprint.urls import URLFetcher
        except ImportError as exc:
            raise DocumentExportError(
                "PDF export requires the WeasyPrint package (see backend/requirements.txt)",
                format="pdf",
            ) from exc

        # No base URL: relative image paths must not resolve against the server.
        url_fetcher = URLFetcher(
            allowed_protocols={"http", "https", "data"}, timeout=5, fail_on_errors=False
        )
        html = HTML(string=build_pdf_html(document), url_fetcher=url_fetcher)
        # PDF 1.4 keeps a classic xref table while allowing compressed streams.
        return html.write_pdf(pdf_version="1.4")
    except DocumentExportError:
        raise
    except Exception as exc:
        raise DocumentExportError(f"PDF rendering failed: {exc}", format="pdf") from exc
