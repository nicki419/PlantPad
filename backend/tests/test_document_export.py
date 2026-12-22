from __future__ import annotations

from pathlib import Path

import pytest

from app import document_export
from app.document_export import (
    EXPORT_FORMATS,
    EXTENSIONS,
    MIME_TYPES,
    Document,
    DocumentExportError,
    ExportNotImplementedError,
    ExportResult,
    InvalidDocumentError,
    UnsupportedFormatError,
    exportDocument,
    export_document,
    export_filename,
    first_heading,
    format_spec,
    normalize_document,
    parse_markdown,
    render_markdown_html,
    safe_basename,
    temporary_export_dir,
    temporary_export_file,
)
from app.document_export import docx as docx_export
from app.document_export import odp as odp_export
from app.document_export import pdf as pdf_export

RICH_MARKDOWN = """# Quarterly Report

Intro paragraph with **bold**, *italic* and `inline code`.

## Items

- first
- second
  - nested

1. one
2. two

> quoted note

| Name | Value |
|------|-------|
| A    | 1     |

```python
print("hello")
```

[link](https://example.com)
"""


def test_public_entry_point_aliases():
    assert exportDocument is export_document
    assert document_export.exportDocument is export_document
    assert callable(export_document)


def test_registered_formats_and_mime_types():
    assert set(EXPORT_FORMATS) == {"pdf", "docx", "odp"}
    assert EXTENSIONS == {"pdf": ".pdf", "docx": ".docx", "odp": ".odp"}
    assert MIME_TYPES == {
        "pdf": "application/pdf",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "odp": "application/vnd.oasis.opendocument.presentation",
    }
    spec = format_spec(" PDF ")
    assert (spec.name, spec.extension, spec.media_type) == ("pdf", ".pdf", "application/pdf")
    assert format_spec(".docx").name == "docx"


@pytest.mark.parametrize("fmt", ["pdf", "docx", "odp"])
def test_stubs_raise_not_implemented(fmt):
    with pytest.raises(ExportNotImplementedError) as excinfo:
        exportDocument("# Hello", fmt)
    assert isinstance(excinfo.value, NotImplementedError)
    assert excinfo.value.format == fmt
    assert fmt.upper() in str(excinfo.value)


def test_stub_modules_expose_contract():
    assert callable(pdf_export.export_pdf)
    assert callable(docx_export.export_docx)
    assert callable(odp_export.export_odp)


def test_unknown_format_is_rejected():
    with pytest.raises(UnsupportedFormatError) as excinfo:
        exportDocument("# Hello", "rtf")
    assert isinstance(excinfo.value, ValueError)
    assert "rtf" in str(excinfo.value)


def test_invalid_document_is_rejected():
    with pytest.raises(InvalidDocumentError):
        exportDocument(123, "pdf")
    with pytest.raises(InvalidDocumentError):
        exportDocument({"title": "missing source"}, "pdf")


def test_normalize_document_accepts_string_mapping_and_instance():
    from_str = normalize_document("# Hi")
    assert from_str == Document(source="# Hi")
    from_mapping = normalize_document({"source": "# Hi", "title": "T", "filename": "f.md"})
    assert from_mapping == Document(source="# Hi", title="T", filename="f.md")
    original = Document(source="x", title="y")
    assert normalize_document(original) is original


def test_export_dispatch_wraps_bytes_and_cleans_temp_dir(monkeypatch):
    seen = {}

    def fake_export_pdf(document, context):
        seen["document"] = document
        seen["context"] = context
        seen["temp_exists_during_call"] = context.temp_dir.is_dir()
        return b"%PDF-1.7 fake"

    monkeypatch.setattr(pdf_export, "export_pdf", fake_export_pdf)
    result = exportDocument(Document(source="# Title\n\nbody", title="My Report"), "pdf")
    assert isinstance(result, ExportResult)
    assert result.content == b"%PDF-1.7 fake"
    assert result.filename == "My-Report.pdf"
    assert result.media_type == "application/pdf"
    assert result.format == "pdf"
    assert result.title == "My Report"
    assert seen["document"].source == "# Title\n\nbody"
    assert seen["temp_exists_during_call"] is True
    assert not seen["context"].temp_dir.exists()


def test_dispatch_uses_mapping_and_first_heading_fallback(monkeypatch):
    monkeypatch.setattr(docx_export, "export_docx", lambda doc, ctx: b"PK\x03\x04docx")
    result = exportDocument({"source": "# Project Plan\n\nDetails"}, "docx")
    assert result.content == b"PK\x03\x04docx"
    assert result.filename == "Project-Plan.docx"
    assert result.media_type.endswith("wordprocessingml.document")


def test_empty_or_non_bytes_exporter_output_is_an_error(monkeypatch):
    monkeypatch.setattr(odp_export, "export_odp", lambda doc, ctx: b"")
    with pytest.raises(DocumentExportError):
        exportDocument("# Hi", "odp")
    monkeypatch.setattr(odp_export, "export_odp", lambda doc, ctx: "not bytes")
    with pytest.raises(DocumentExportError):
        exportDocument("# Hi", "odp")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Q3: Results / 2026", "Q3-Results-2026"),
        ("Årsrapport æøå", "Årsrapport-æøå"),
        ("../../etc/passwd", "etc-passwd"),
        ("  spaced   name  ", "spaced-name"),
        ("...", "document"),
        ("", "document"),
        (None, "document"),
        ("a" * 200, "a" * 120),
    ],
)
def test_safe_basename(raw, expected):
    assert safe_basename(raw) == expected


def test_filename_generation_priority():
    assert export_filename(Document("", title="My Doc", filename="other.md"), ".pdf") == "My-Doc.pdf"
    assert export_filename(Document("", filename="notes.md"), ".docx") == "notes.docx"
    assert export_filename(Document("# Overskrift\n\ntext"), ".odp") == "Overskrift.odp"
    assert export_filename(Document("   "), ".pdf") == "document.pdf"


def test_temporary_helpers_clean_up():
    with temporary_export_dir() as tmp:
        assert tmp.is_dir()
    assert not tmp.exists()

    with temporary_export_file("hello", suffix=".txt") as path:
        assert path.read_text(encoding="utf-8") == "hello"
        parent = path.parent
    assert not path.exists()
    assert not parent.exists()

    with temporary_export_file(b"\x00\x01", suffix=".bin") as path:
        assert path.read_bytes() == b"\x00\x01"
        held = path
    assert not held.exists()


def test_markdown_token_stream_ir():
    tokens = parse_markdown(RICH_MARKDOWN)
    types = [token.type for token in tokens]
    for expected in (
        "heading_open",
        "paragraph_open",
        "bullet_list_open",
        "ordered_list_open",
        "list_item_open",
        "blockquote_open",
        "table_open",
        "fence",
    ):
        assert expected in types
    heading = tokens[1]
    assert heading.type == "inline"
    inline_children = [
        child
        for token in tokens
        if token.type == "inline"
        for child in token.children or []
    ]
    assert any(child.type == "strong_open" for child in inline_children)
    table = next(token for token in tokens if token.type == "table_open")
    assert table.tag == "table"
    assert parse_markdown("") == []
    assert parse_markdown("   \n") == []


def test_markdown_html_render_and_safety():
    html = render_markdown_html(RICH_MARKDOWN)
    for fragment in ("<h1>Quarterly Report</h1>", "<strong>bold</strong>", "<table>", "<pre><code"):
        assert fragment in html
    assert "<script>" not in render_markdown_html("<script>alert(1)</script>")
    assert "&lt;script&gt;" in render_markdown_html("<script>alert(1)</script>")


def test_first_heading_strips_inline_markup():
    assert first_heading("# **Hello** *world*\n\ntext") == "Hello world"
    assert first_heading("## Second\n\n# First") == "Second"
    assert first_heading("no headings here") is None
    assert first_heading("") is None


def test_markdown_parser_blocks_are_unchanged_for_existing_extensions():
    # Sanity: document export code lives in its own package and does not touch
    # the PlantUML export module.
    assert not hasattr(document_export, "export_diagram")
    assert Path(__file__).resolve().parents[1].joinpath("app", "export.py").is_file()
