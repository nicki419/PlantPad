from __future__ import annotations

import re
import sys
from time import perf_counter
from urllib.error import URLError
from urllib.request import HTTPSHandler

import pytest

from app.document_export import (
    Document,
    DocumentExportError,
    ExportResult,
    ExportTooLargeError,
    exportDocument,
)
from app.document_export import pdf as pdf_export

RICH_MARKDOWN = """# Quarterly Report

Paragraph with **bold**, *italic*, ~~old~~ and `inline code`. Dansk: æøå ÆØÅ.

## Items

- first bullet
- second bullet
  - nested bullet

1. first step
2. second step

### Details

[Project link](https://example.invalid/project)

> quoted note

| Name | Value |
|------|-------|
| Æble | Grøn  |

```python
print("hej")
```

---
"""


def _validate_pdf(content: bytes) -> int:
    """Check the classic xref entries and return the validated page count."""
    assert re.match(rb"%PDF-1\.\d\r?\n", content)
    startxref = re.search(rb"startxref\s+(\d+)\s+%%EOF\s*\Z", content)
    assert startxref is not None
    xref_offset = int(startxref[1])
    xref, trailer = content[xref_offset : startxref.start()].split(b"trailer", 1)
    label, *lines = xref.splitlines()
    assert label == b"xref"

    objects = {}
    entries = iter(lines)
    for section in entries:
        start, count = map(int, section.split())
        for number in range(start, start + count):
            offset, generation, status = next(entries).split()
            if status == b"f":
                continue
            assert status == b"n"
            assert generation == b"00000"
            position = int(offset)
            assert 0 < position < xref_offset
            assert content.startswith(f"{number} 0 obj\n".encode(), position)
            objects[number] = position

    root = re.search(rb"/Root\s+(\d+) 0 R\b", trailer)
    assert root is not None
    assert int(root[1]) in objects
    sizes = sorted(objects.values()) + [xref_offset]
    page_count = 0
    for start, end in zip(sizes, sizes[1:]):
        # Only inspect object dictionaries, not compressed stream data.
        dictionary = content[start:end].split(b"\nstream\n", 1)[0]
        if re.search(rb"/Type\s*/Page\b", dictionary):
            page_count += 1
    assert page_count >= 1
    return page_count


def test_export_rich_markdown_as_pdf():
    result = exportDocument(Document(RICH_MARKDOWN, title="Project Notes"), "pdf")

    assert isinstance(result, ExportResult)
    assert result.media_type == "application/pdf"
    assert result.filename == "Project-Notes.pdf"
    assert len(result.content) > 1000
    _validate_pdf(result.content)


def test_build_pdf_html_escapes_title_and_raw_html():
    document = Document(RICH_MARKDOWN + "\n<script>alert(1)</script>", title='Notes <Q> & "A"')
    html = pdf_export.build_pdf_html(document)

    assert html.startswith('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">')
    assert "<title>Notes &lt;Q&gt; &amp; &quot;A&quot;</title>" in html
    assert f"<style>{pdf_export.PDF_STYLESHEET}</style>" in html
    assert '<main class="markdown-body">' in html
    for fragment in (
        "<h1>Quarterly Report</h1>",
        "<h2>Items</h2>",
        "<h3>Details</h3>",
        "<strong>bold</strong>",
        "<em>italic</em>",
        "<s>old</s>",
        "<code>inline code</code>",
        "<ul>",
        "<ol>",
        "<table>",
        "<thead>",
        "<blockquote>",
        "<pre><code",
        '<a href="https://example.invalid/project">',
        "&lt;script&gt;alert(1)&lt;/script&gt;",
    ):
        assert fragment in html
    assert html.count("<ul>") == 2
    assert "<script>" not in html
    for rule in (
        "@page",
        "counter(page)",
        "counter(pages)",
        "size: A4",
        "DejaVu Sans",
        "break-inside: avoid",
        "display: table-header-group",
    ):
        assert rule in pdf_export.PDF_STYLESHEET


@pytest.mark.parametrize("source", ["", "  \t\n\n"])
def test_empty_document_produces_one_page(source):
    result = exportDocument(source, "pdf")

    assert _validate_pdf(result.content) == 1
    assert b"/Title (Document)" in result.content


def test_pdf_size_limit_checks_utf8_bytes(monkeypatch):
    monkeypatch.setattr(pdf_export, "MAX_SOURCE_BYTES", 4)

    with pytest.raises(ExportTooLargeError, match=r"\(6 bytes; limit 4 bytes\)") as excinfo:
        exportDocument("æøå", "pdf")

    assert excinfo.value.format == "pdf"


def test_normal_document_exports_with_default_limit_and_heading_title():
    assert pdf_export.MAX_SOURCE_BYTES == 2 * 1024 * 1024
    result = exportDocument("# Heading Title\n\nSome text.", "pdf")

    assert result.filename == "Heading-Title.pdf"
    assert b"/Title (Heading Title)" in result.content


def test_explicit_title_is_used_for_pdf_metadata():
    result = exportDocument(Document("# Different Heading", title="PDF Title"), "pdf")

    assert b"/Title (PDF Title)" in result.content


def test_missing_images_are_skipped(monkeypatch, caplog):
    def unreachable(_handler, request):
        assert request.full_url == "https://example.invalid/missing.png"
        raise URLError("offline test")

    # Exercise the real WeasyPrint fetcher without opening a network connection.
    monkeypatch.setattr(HTTPSHandler, "https_open", unreachable)
    source = """# Image test

![missing](https://example.invalid/missing.png)

![rel](missing.png)

![secret](file:///etc/passwd)
"""
    result = exportDocument(source, "pdf")

    assert _validate_pdf(result.content) == 1
    assert "offline test" in caplog.text
    assert "without a base URI: missing.png" in caplog.text


def test_pdf_fetcher_blocks_local_image_urls(monkeypatch, tmp_path, caplog):
    image = tmp_path / "private.svg"
    image.write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">'
        '<rect width="10" height="10"/></svg>',
        encoding="utf-8",
    )
    uri = image.as_uri()
    # The Markdown parser also blocks file URLs. Bypass it for this test so
    # that the URL fetcher itself has to reject an otherwise valid image.
    monkeypatch.setattr(pdf_export, "render_markdown_html", lambda _: f'<img src="{uri}">')

    result = exportDocument("# Local image test", "pdf")

    assert _validate_pdf(result.content) == 1
    assert f"URI uses disallowed protocol: {uri}" in caplog.text


def test_long_document_paginates():
    source = "\n".join(
        f"## Section {number}\n\n" + "A paragraph testing page layout in the exported PDF. " * 8 + "\n"
        for number in range(1, 101)
    )
    start = perf_counter()
    result = exportDocument(source, "pdf")
    elapsed = perf_counter() - start

    assert _validate_pdf(result.content) > 1
    assert elapsed < 15


def test_missing_weasyprint_raises_export_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "weasyprint", None)

    with pytest.raises(DocumentExportError, match="requires the WeasyPrint package") as excinfo:
        exportDocument("# Title", "pdf")

    assert excinfo.value.format == "pdf"
    assert isinstance(excinfo.value.__cause__, ImportError)


@pytest.mark.parametrize("error", [RuntimeError("layout error"), DocumentExportError("layout error")])
def test_rendering_errors_are_wrapped_unless_already_export_errors(monkeypatch, error):
    from weasyprint import HTML

    def fail(_html, **_options):
        raise error

    monkeypatch.setattr(HTML, "write_pdf", fail)
    with pytest.raises(DocumentExportError, match="layout error") as excinfo:
        exportDocument("# Title", "pdf")

    if isinstance(error, DocumentExportError):
        assert excinfo.value is error
    else:
        assert str(excinfo.value) == "PDF rendering failed: layout error"
        assert excinfo.value.format == "pdf"
        assert excinfo.value.__cause__ is error
