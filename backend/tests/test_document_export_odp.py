from __future__ import annotations

import io
from pathlib import Path
import shutil
import subprocess
import zipfile

from lxml import etree
import pytest

from app.document_export import (
    Document,
    DocumentExportError,
    ExportResult,
    ExportTooLargeError,
    exportDocument,
)
from app.document_export.odp import (
    MAX_MARKDOWN_CHARS,
    MAX_SLIDES,
    ODP_MIMETYPE,
    SLIDE_CAPACITY,
    EmptyDocumentError,
    build_odp_slides,
    export_odp,
)

NS = {
    "office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
    "draw": "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0",
    "text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
    "style": "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
    "fo": "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
    "dc": "http://purl.org/dc/elements/1.1/",
    "xlink": "http://www.w3.org/1999/xlink",
    "presentation": "urn:oasis:names:tc:opendocument:xmlns:presentation:1.0",
}

MULTI_HEADING = """# Intro

Lead paragraph with **bold**, *italic*, `inline code`, ~~strike~~ and [link](https://example.com).
Also [bad link](javascript:alert(1)) and <b>raw html</b>.

## Details

- first bullet
- second bullet
  - nested bullet

1. ordered one
2. ordered two

> quoted note

| Name | Value |
|------|-------|
| A    | 1     |

```python
def hello():
    print("hi")
```

![Chart](chart.png)

---

# Next

- [ ] todo item
- [x] done item
"""


def _export(markdown: str, title: str | None = None) -> ExportResult:
    return exportDocument(Document(source=markdown, title=title), "odp")


def _archive(result: ExportResult) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(result.content))


def _part(result: ExportResult, name: str) -> bytes:
    with _archive(result) as archive:
        return archive.read(name)


def _xml(result: ExportResult, name: str):
    return etree.fromstring(_part(result, name))


def _slides(result: ExportResult):
    root = _xml(result, "content.xml")
    return root.findall(".//draw:page", NS)


def _page_text(page) -> str:
    return "\n".join("".join(p.itertext()) for p in page.findall(".//text:p", NS))


def _page_title(page) -> str:
    paragraphs = page.findall(".//text:p", NS)
    return "".join(paragraphs[0].itertext()) if paragraphs else ""


def test_odp_package_structure_and_metadata():
    result = _export(MULTI_HEADING, title="Quarterly Report")

    assert result.format == "odp"
    assert result.filename == "Quarterly-Report.odp"
    assert result.media_type == ODP_MIMETYPE
    assert result.content.startswith(b"PK\x03\x04")

    with _archive(result) as archive:
        names = archive.namelist()
        first = archive.infolist()[0]
        assert first.filename == "mimetype"
        assert first.compress_type == zipfile.ZIP_STORED
        assert first.extra == b""
        assert archive.read("mimetype") == ODP_MIMETYPE.encode("ascii")
        for part in ("content.xml", "styles.xml", "meta.xml", "META-INF/manifest.xml"):
            assert part in names

    for part in ("content.xml", "styles.xml", "meta.xml", "META-INF/manifest.xml"):
        etree.fromstring(_part(result, part))

    styles = _xml(result, "styles.xml")
    layouts = styles.findall(".//style:page-layout", NS)
    layout_props = [el for el in styles.iter() if el.get(f"{{{NS['style']}}}name") == "PlantPadPageLayout"]
    assert layout_props
    props = layout_props[0].find("style:page-layout-properties", NS)
    assert props.get(f"{{{NS['fo']}}}page-width") == "33.867cm"
    assert props.get(f"{{{NS['fo']}}}page-height") == "19.05cm"
    assert layouts

    masters = styles.findall(".//style:master-page", NS)
    assert any(m.get(f"{{{NS['style']}}}name") == "PlantPadMaster" for m in masters)

    content_text = _part(result, "content.xml").decode("utf-8")
    for style_name in ("PP-Title", "PP-TitleSlide", "PP-List", "PP-Code", "PP-Quote"):
        assert style_name in content_text
    assert "PP-Bold" in content_text and "PP-Italic" in content_text

    meta = _xml(result, "meta.xml")
    title = meta.find(".//dc:title", NS)
    assert title is not None and title.text == "Quarterly Report"


def test_multi_heading_document_slide_mapping():
    result = _export(MULTI_HEADING, title="Quarterly Report")
    pages = _slides(result)

    titles = [_page_title(page) for page in pages]
    assert titles == ["Quarterly Report", "Intro", "Next"]

    # Title slide only has the title.
    assert _page_text(pages[0]).strip() == "Quarterly Report"

    intro_page = pages[1]
    intro_xml = etree.tostring(intro_page, encoding="unicode")
    intro_text = _page_text(intro_page)
    assert "Details" in intro_text
    assert "first bullet" in intro_text
    assert "second bullet" in intro_text
    assert "nested bullet" in intro_text
    assert "1. ordered one" in intro_text
    assert "2. ordered two" in intro_text
    assert "quoted note" in intro_text
    assert "Name | Value" in intro_text
    assert "A | 1" in intro_text
    assert "def hello():" in intro_text
    assert "print(\"hi\")" in intro_text
    assert "[image: Chart]" in intro_text
    assert "bad link" in intro_text
    assert "raw html" in intro_text

    # Sub-heading is a group label, bullets are nested ODF lists, code is
    # monospace and quotes/links/formatting use their own styles.
    assert "PP-GroupLabel" in intro_xml
    lists = intro_page.findall(".//text:list", NS)
    assert lists and lists[0].get(f"{{{NS['text']}}}style-name") == "PP-List"
    assert any(nested is not lists[0] for nested in intro_page.findall(".//text:list", NS))
    assert "PP-Code" in intro_xml
    assert "PP-Quote" in intro_xml
    assert "PP-Bold" in intro_xml
    assert "PP-Italic" in intro_xml
    assert "PP-CodeInline" in intro_xml
    assert "PP-Strike" in intro_xml
    links = intro_page.findall(".//text:a", NS)
    assert [link.get(f"{{{NS['xlink']}}}href") for link in links] == ["https://example.com"]

    next_text = _page_text(pages[2])
    assert "☐ todo item" in next_text
    assert "☑ done item" in next_text


def test_no_headings_and_leading_content_mapping():
    with_title = build_odp_slides(Document(source="Just a paragraph.\n\n- item", title="My Deck"))
    assert [(s.title, s.kind) for s in with_title] == [("My Deck", "title"), ("Overview", "content")]
    assert all(b.kind == "bullet" for b in with_title[1].blocks)

    without_title = build_odp_slides(Document(source="Just a paragraph.\n\n- item"))
    assert [(s.title, s.kind) for s in without_title] == [("Slide 1", "content")]

    leading = build_odp_slides(Document(source="Lead paragraph.\n\n# Section\n\n- point"))
    assert [s.title for s in leading] == ["Overview", "Section"]

    duplicate = build_odp_slides(Document(source="# Deck\n\n- point", title="Deck"))
    assert [s.title for s in duplicate] == ["Deck", "Deck"]


def test_empty_document_raises_clear_error():
    with pytest.raises(EmptyDocumentError) as excinfo:
        exportDocument("", "odp")
    assert isinstance(excinfo.value, DocumentExportError)
    assert isinstance(excinfo.value, ValueError)
    assert excinfo.value.format == "odp"
    assert "empty" in str(excinfo.value).lower()

    with pytest.raises(EmptyDocumentError):
        exportDocument("   \n\t  ", "odp")

    # A title alone is a valid one-slide deck.
    title_only = _export("", title="Only Title")
    pages = _slides(title_only)
    assert len(pages) == 1
    assert _page_title(pages[0]) == "Only Title"
    assert title_only.filename == "Only-Title.odp"


def test_overflow_splits_bullets_into_continuation_slides():
    bullets = "\n".join(f"- Item {i}: " + "word " * 8 for i in range(1, 41))
    slides = build_odp_slides(Document(source=f"# Long Section\n\n{bullets}"))
    assert len(slides) > 1
    assert slides[0].title == "Long Section"
    assert all(s.title == "Long Section (continued)" for s in slides[1:])
    for slide in slides:
        assert sum(b.kind == "bullet" for b in slide.blocks) >= 1
        total = sum(b.plain.count("Item ") for b in slide.blocks)
        assert total <= 40
    all_text = "\n".join(b.plain for s in slides for b in s.blocks)
    for i in range(1, 41):
        assert f"Item {i}:" in all_text

    result = _export(f"# Long Section\n\n{bullets}")
    pages = _slides(result)
    titles = [_page_title(page) for page in pages]
    assert titles == [s.title for s in slides]


def test_oversized_paragraph_and_code_block_are_split():
    long_paragraph = " ".join(f"word{i}" for i in range(600))
    slides = build_odp_slides(Document(source=f"# Big\n\n{long_paragraph}"))
    assert len(slides) >= 2
    assert slides[0].title == "Big"
    assert all(s.title == "Big (continued)" for s in slides[1:])
    reconstructed = " ".join(b.plain for s in slides for b in s.blocks)
    assert reconstructed == long_paragraph

    code_lines = [f"line_{i:02d} = {i}" for i in range(60)]
    code_md = "# Code\n\n```python\n" + "\n".join(code_lines) + "\n```\n"
    code_slides = build_odp_slides(Document(source=code_md))
    assert len(code_slides) >= 2
    assert all(s.title == "Code (continued)" for s in code_slides[1:])
    rendered_lines = [line for s in code_slides for b in s.blocks if b.kind == "code" for line in b.lines]
    assert rendered_lines == code_lines


def test_group_label_is_not_orphaned_at_slide_bottom():
    bullets = "\n".join(f"- filler bullet {i}" for i in range(14))
    markdown = f"# Labels\n\n{bullets}\n\n## Trailing Label\n\n- after label\n"
    slides = build_odp_slides(Document(source=markdown))
    assert len(slides) >= 2
    label_slide = next(s for s in slides if any(b.kind == "label" for b in s.blocks))
    label_index = next(i for i, b in enumerate(label_slide.blocks) if b.kind == "label")
    assert label_index + 1 < len(label_slide.blocks)
    assert label_slide.blocks[label_index + 1].kind == "bullet"
    assert "after label" in label_slide.blocks[label_index + 1].plain


def test_unsupported_constructs_degrade_gracefully():
    markdown = (
        "# Degrade\n\n"
        "| Col A | Col B |\n| --- | --- |\n| x | y |\n\n"
        "![Diagram](missing.png)\n\n"
        "![](no-alt.png)\n\n"
        "---\n\n"
        "<div>raw block</div>\n\n"
        "<script>alert(1)</script>\n"
    )
    result = _export(markdown)
    pages = _slides(result)
    assert len(pages) == 1
    text = _page_text(pages[0])
    assert "Col A | Col B" in text
    assert "x | y" in text
    assert "[image: Diagram]" in text
    assert "[image]" in text
    assert "raw block" in text
    assert "<script>" not in text and "alert(1)" in text
    assert "---" not in text


def test_very_large_document_is_rejected_clearly():
    too_long = "# Huge\n\n" + "x" * (MAX_MARKDOWN_CHARS + 1)
    with pytest.raises(ExportTooLargeError) as excinfo:
        exportDocument(too_long, "odp")
    assert excinfo.value.format == "odp"
    assert str(MAX_MARKDOWN_CHARS) in str(excinfo.value)

    too_many = "\n\n".join(f"# Slide {i}" for i in range(MAX_SLIDES + 1))
    with pytest.raises(ExportTooLargeError) as excinfo:
        exportDocument(too_many, "odp")
    assert str(MAX_SLIDES) in str(excinfo.value)


def test_export_odp_direct_call_and_mapping_input():
    result = exportDocument({"source": "# Mapping\n\n- point", "title": "Map Me"}, "odp")
    assert isinstance(result, ExportResult)
    assert result.filename == "Map-Me.odp"
    assert result.media_type == ODP_MIMETYPE
    assert len(_slides(result)) == 2


@pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice is not installed")
def test_libreoffice_opens_exported_odp_without_repair(tmp_path: Path):
    result = _export(MULTI_HEADING, title="Quarterly Report")
    odp_path = tmp_path / "deck.odp"
    odp_path.write_bytes(result.content)
    profile = tmp_path / "lo-profile"
    profile.mkdir()

    completed = subprocess.run(
        [
            "soffice",
            "--headless",
            "--norestore",
            f"-env:UserInstallation=file://{profile}",
            "--convert-to",
            "pdf",
            "--outdir",
            str(tmp_path),
            str(odp_path),
        ],
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )
    pdf_path = tmp_path / "deck.pdf"
    assert completed.returncode == 0, completed.stderr
    assert pdf_path.is_file() and pdf_path.stat().st_size > 1000
    assert pdf_path.read_bytes().startswith(b"%PDF")
    # LibreOffice converts one PDF page per slide; no repair/blank output.
    pdfinfo = shutil.which("pdfinfo")
    if pdfinfo:
        info = subprocess.run(
            [pdfinfo, str(pdf_path)], capture_output=True, text=True, timeout=60, check=True
        ).stdout
        pages_line = next(line for line in info.splitlines() if line.startswith("Pages:"))
        assert int(pages_line.split(":", 1)[1].strip()) == len(_slides(result))
