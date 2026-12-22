"""End-to-end integration tests for markdown document export.

One rich fixture document (headings, nested lists, table, code block, link,
image) is exported through the public ``exportDocument`` entry point to PDF,
DOCX and ODP.  Each output is checked for its binary container (magic bytes /
ZIP layout) and reopened with the matching parser/library:

* PDF   - pure-Python classic xref/trailer validation, plus poppler
          ``pdftotext`` for the text layer when installed (CI installs
          poppler-utils).
* DOCX  - ZIP/OPC structure, lxml XML parsing and ``python-docx``.
* ODP   - ZIP/ODF structure, lxml XML parsing and ``odfdo``.
"""

from __future__ import annotations

import io
import re
import shutil
import subprocess
import zipfile
from base64 import b64decode
from xml.etree import ElementTree as ET

import pytest
from docx import Document as WordDocument
from lxml import etree
import odfdo

from app.document_export import Document, ExportResult, exportDocument

PNG_BASE64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQaLgAAAI0AXFUk8N2AAAAAElFTkSuQmCC"
)

RICH_MARKDOWN = f"""# Quarterly Report

Intro paragraph with **bold**, *italic*, ~~old~~ and `inline code`. Dansk: æøå ÆØÅ.

## Work

- Parent bullet
  - Nested bullet
    - Deep bullet

1. First step
2. Second step

### Notes

> Quoted note

| Name | Value |
| :--- | ---: |
| Æble | Grøn |

```python
def hello():
    print("hej")
```

[Project link](https://example.com/project)

![Pixel](data:image/png;base64,{PNG_BASE64})
"""

TITLE = "Quarterly Report"

EXPECTED_MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "odp": "application/vnd.oasis.opendocument.presentation",
}

ODP_MIMETYPE = "application/vnd.oasis.opendocument.presentation"

NS = {
    "office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
    "draw": "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0",
    "text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
    "dc": "http://purl.org/dc/elements/1.1/",
    "manifest": "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0",
    "xlink": "http://www.w3.org/1999/xlink",
}

needs_pdftotext = pytest.mark.skipif(
    shutil.which("pdftotext") is None,
    reason="poppler-utils (pdftotext) is needed to inspect the PDF text layer",
)


def _export(fmt: str) -> ExportResult:
    return exportDocument(Document(RICH_MARKDOWN, title=TITLE), fmt)


def _assert_common(result: ExportResult, fmt: str, extension: str) -> None:
    assert isinstance(result, ExportResult)
    assert result.format == fmt
    assert result.media_type == EXPECTED_MEDIA_TYPES[fmt]
    assert result.filename == f"Quarterly-Report.{extension}"
    assert result.title == TITLE
    assert len(result.content) > 1000, f"{fmt} output is unexpectedly small"


def _validate_pdf_xref(content: bytes) -> int:
    """Validate the classic xref table/trailer and return the page count."""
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
            assert status == b"n" and generation == b"00000"
            position = int(offset)
            assert 0 < position < xref_offset
            assert content.startswith(f"{number} 0 obj\n".encode(), position)
            objects[number] = position

    root = re.search(rb"/Root\s+(\d+) 0 R\b", trailer)
    assert root is not None and int(root[1]) in objects
    sizes = sorted(objects.values()) + [xref_offset]
    page_count = 0
    for start, end in zip(sizes, sizes[1:]):
        dictionary = content[start:end].split(b"\nstream\n", 1)[0]
        if re.search(rb"/Type\s*/Page\b", dictionary):
            page_count += 1
    assert page_count >= 1
    return page_count


def _parse_docx(content: bytes) -> WordDocument:
    assert content.startswith(b"PK\x03\x04")
    assert zipfile.is_zipfile(io.BytesIO(content))
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        assert archive.testzip() is None
        names = set(archive.namelist())
        for required in (
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
            "word/styles.xml",
            "word/_rels/document.xml.rels",
        ):
            assert required in names, f"DOCX package is missing {required}"
        assert "word/media/image1.png" in names
        for xml_part in (
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
            "word/styles.xml",
            "word/_rels/document.xml.rels",
        ):
            etree.fromstring(archive.read(xml_part))
        assert archive.read("word/media/image1.png") == b64decode(PNG_BASE64)
    return WordDocument(io.BytesIO(content))


def _open_odp(content: bytes) -> zipfile.ZipFile:
    assert content.startswith(b"PK\x03\x04")
    assert zipfile.is_zipfile(io.BytesIO(content))
    archive = zipfile.ZipFile(io.BytesIO(content))
    assert archive.testzip() is None
    first = archive.infolist()[0]
    assert first.filename == "mimetype"
    assert first.compress_type == zipfile.ZIP_STORED
    assert first.extra == b""
    assert archive.read("mimetype") == ODP_MIMETYPE.encode("ascii")
    names = set(archive.namelist())
    for required in (
        "mimetype",
        "content.xml",
        "styles.xml",
        "meta.xml",
        "settings.xml",
        "META-INF/manifest.xml",
    ):
        assert required in names, f"ODP package is missing {required}"
    for xml_part in ("content.xml", "styles.xml", "meta.xml", "settings.xml", "META-INF/manifest.xml"):
        etree.fromstring(archive.read(xml_part))
    manifest = ET.fromstring(archive.read("META-INF/manifest.xml"))
    listed = {
        entry.get(f"{{{NS['manifest']}}}full-path")
        for entry in manifest.findall("manifest:file-entry", NS)
    }
    assert {"content.xml", "styles.xml", "meta.xml", "settings.xml"} <= listed
    return archive


def test_pdf_export_end_to_end():
    result = _export("pdf")
    _assert_common(result, "pdf", "pdf")
    content = result.content

    assert content.startswith(b"%PDF-1.")
    assert content.rstrip().endswith(b"%%EOF")
    page_count = _validate_pdf_xref(content)
    assert page_count == 1
    # The data-URI image is embedded as an XObject, and the external link as
    # an annotation.
    assert re.search(rb"/Subtype\s*/Image\b", content)
    assert re.search(rb"/Subtype\s*/Link\b", content)


@needs_pdftotext
def test_pdf_opens_in_poppler_and_keeps_rich_content(tmp_path):
    result = _export("pdf")
    pdf_path = tmp_path / result.filename
    pdf_path.write_bytes(result.content)

    info = subprocess.run(
        ["pdfinfo", str(pdf_path)], capture_output=True, text=True, timeout=60, check=True
    ).stdout
    assert f"Title:           {TITLE}" in info or f"Title: {TITLE}" in info
    assert "WeasyPrint" in info

    text = subprocess.run(
        ["pdftotext", str(pdf_path), "-"], capture_output=True, text=True, timeout=60, check=True
    ).stdout
    for expected in (
        TITLE,
        "Intro paragraph with bold, italic, old and inline code",
        "Dansk: æøå ÆØÅ.",
        "Work",
        "Parent bullet",
        "Nested bullet",
        "Deep bullet",
        "First step",
        "Second step",
        "Notes",
        "Quoted note",
        "Name",
        "Value",
        "Æble",
        "Grøn",
        "def hello():",
        'print("hej")',
        "Project link",
        "https://example.com/project",
    ):
        assert expected in text, f"PDF text layer is missing {expected!r}"


def test_docx_export_end_to_end():
    result = _export("docx")
    _assert_common(result, "docx", "docx")

    document = _parse_docx(result.content)
    paragraphs = {p.text: p for p in document.paragraphs if p.text}
    assert document.core_properties.title == TITLE
    assert paragraphs[TITLE].style.name == "Heading 1"
    assert paragraphs["Work"].style.name == "Heading 2"
    assert paragraphs["Notes"].style.name == "Heading 3"
    assert paragraphs["Intro paragraph with bold, italic, old and inline code. Dansk: æøå ÆØÅ."].style.name == "Normal"
    assert paragraphs["Parent bullet"].style.name == "List Bullet"
    assert paragraphs["Nested bullet"].style.name == "List Bullet 2"
    assert paragraphs["Deep bullet"].style.name == "List Bullet 3"
    assert paragraphs["First step"].style.name == "List Number"
    assert paragraphs["Second step"].style.name == "List Number"
    assert paragraphs["Quoted note"].style.name == "Quote"
    code = paragraphs['def hello():\n    print("hej")']
    assert code.style.name == "Code Block"
    assert paragraphs["Project link"].hyperlinks[0].url == "https://example.com/project"

    table, = document.tables
    assert table.cell(0, 0).text == "Name"
    assert table.cell(1, 0).text == "Æble"
    assert table.cell(1, 1).text == "Grøn"
    assert len(document.inline_shapes) == 1
    # Explicit cell padding keeps text off the table borders in Word and Writer.
    table_xml = table._tbl.xml
    assert "<w:tblCellMar>" in table_xml
    assert '<w:left w:w="108" w:type="dxa"/>' in table_xml


def test_odp_export_end_to_end():
    result = _export("odp")
    _assert_common(result, "odp", "odp")

    with _open_odp(result.content) as archive:
        content_xml = archive.read("content.xml")
        meta_xml = archive.read("meta.xml")
        content = etree.fromstring(content_xml)
        meta = etree.fromstring(meta_xml)

        assert meta.findtext(".//dc:title", namespaces=NS) == TITLE
        pages = content.findall(".//draw:page", NS)
        assert len(pages) >= 2
        page_texts = [
            "\n".join("".join(p.itertext()) for p in page.findall(".//text:p", NS))
            for page in pages
        ]
        # Title slide, then the `# Quarterly Report` content slide, then a
        # continuation slide because the rich fixture overflows one slide.
        assert page_texts[0].strip() == TITLE
        assert TITLE in page_texts[1]
        assert any(text.splitlines()[0].strip() == f"{TITLE} (continued)" for text in page_texts)
        combined = "\n".join(page_texts)
        for expected in (
            "Intro paragraph with",
            "Dansk: æøå ÆØÅ.",
            "Work",
            "Parent bullet",
            "Nested bullet",
            "Deep bullet",
            "1. First step",
            "2. Second step",
            "Notes",
            "Quoted note",
            "Name | Value",
            "Æble | Grøn",
            "def hello():",
            'print("hej")',
            "Project link",
            "[image: Pixel]",
        ):
            assert expected in combined, f"ODP slide text is missing {expected!r}"
        assert "https://example.com/project" in content_xml.decode("utf-8")

    # Reopen the package with the odfdo library that produced it.
    reopened = odfdo.Document(io.BytesIO(result.content))
    assert reopened.mimetype == ODP_MIMETYPE
    assert len(reopened.body.get_draw_pages()) == len(pages)


def test_all_formats_share_filename_contract_and_content():
    pdf = _export("pdf")
    docx = _export("docx")
    odp = _export("odp")

    assert pdf.filename == "Quarterly-Report.pdf"
    assert docx.filename == "Quarterly-Report.docx"
    assert odp.filename == "Quarterly-Report.odp"
    assert {pdf.media_type, docx.media_type, odp.media_type} == set(EXPECTED_MEDIA_TYPES.values())

    # Every format carries the same visible text markers in its own container.
    text_docx = "\n".join(p.text for p in _parse_docx(docx.content).paragraphs)
    for marker in ("Quarterly Report", "Parent bullet", "Nested bullet", 'print("hej")', "Project link"):
        assert marker in text_docx

    with _open_odp(odp.content) as archive:
        odp_xml = archive.read("content.xml").decode("utf-8")
    for marker in ("Quarterly Report", "Parent bullet", "Nested bullet", 'print("hej")', "Project link"):
        assert marker in odp_xml

    pdf_bytes = pdf.content
    assert b"%PDF-1." in pdf_bytes and b"%%EOF" in pdf_bytes
