from __future__ import annotations

from base64 import b64decode
from dataclasses import replace
from io import BytesIO
from zipfile import ZipFile

import pytest
from docx import Document as WordDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.shared import Cm

from app.document_export import (
    Document,
    DocumentExportError,
    ExportResult,
    ExportTooLargeError,
    exportDocument,
    parse_markdown,
)
from app.document_export import docx as docx_export

_PNG_BASE64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQaLgAAAI0AXFUk8N2AAAAAElFTkSuQmCC"
)
_WIDE_PNG_BASE64 = (
    "iVBORw0KGgoAAAANSUhEUgAABAAAAAABCAIAAADPbEtiAAAAHklEQVR4nO3CAQ0AAAgDIKM8qhGNZJDDmOypqqolHzGfwEy3kDz9"
    "AAAAAElFTkSuQmCC"
)
_RICH_MARKDOWN = f"""# Quarterly Report

**bold** and *italic* and ~~strike~~ and `token`\\
Hard break

## Work

- Parent
  - Child

1. First
   1. Substep

### Notes

> A quote

| Name | Qty |
| :--- | --: |
| Item | 2 |

```py
print(1)
print(2)
```

[**Project**](https://example.com)

![Pixel](data:image/png;base64,{_PNG_BASE64})

---
"""


def _open(source: str | Document, **options):
    return WordDocument(BytesIO(exportDocument(source, "docx", options=options).content))


def test_rich_markdown_round_trips_as_native_word_content():
    result = exportDocument(_RICH_MARKDOWN, "docx")
    assert isinstance(result, ExportResult)
    assert result.content.startswith(b"PK\x03\x04")
    assert result.filename == "Quarterly-Report.docx"
    assert result.media_type == (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    doc = WordDocument(BytesIO(result.content))
    assert doc.core_properties.title == "Quarterly Report"
    section = doc.sections[0]
    for attr, cm in (
        ("page_width", 21.0), ("page_height", 29.7),
        ("top_margin", 2.54), ("bottom_margin", 2.54),
        ("left_margin", 2.54), ("right_margin", 2.54),
    ):
        assert getattr(section, attr) == pytest.approx(Cm(cm), abs=635)  # one twip
    paragraphs = {p.text: p for p in doc.paragraphs if p.text}
    for heading, style in (("Quarterly Report", "Heading 1"), ("Work", "Heading 2"), ("Notes", "Heading 3")):
        assert paragraphs[heading].style.name == style
    rich = paragraphs["bold and italic and strike and token\nHard break"]
    runs = {run.text: run for run in rich.runs}
    assert runs["bold"].bold and runs["italic"].italic and runs["strike"].font.strike
    assert runs["token"].font.name == "Consolas"
    for item, style in (("Parent", "List Bullet"), ("Child", "List Bullet 2"),
                        ("First", "List Number"), ("Substep", "List Number 2")):
        assert paragraphs[item].style.name == style
    assert paragraphs["A quote"].style.name == "Quote"
    code = paragraphs["print(1)\nprint(2)"]
    assert code.style.name == "Code Block" and code.style.font.name == "Consolas"
    assert paragraphs["Project"].hyperlinks[0].url == "https://example.com"
    table, = doc.tables
    assert table.cell(0, 0).paragraphs[0].runs[0].bold is True
    assert table.cell(1, 1).text == "2"
    assert table.cell(1, 1).paragraphs[0].alignment == WD_ALIGN_PARAGRAPH.RIGHT
    assert len(doc.inline_shapes) == 1
    assert doc.paragraphs[-1]._p.xpath("./w:pPr/w:pBdr/w:bottom")


@pytest.mark.parametrize("source", ["", " \t\n\n  "])
def test_empty_document(source):
    doc = _open(source)
    assert doc.core_properties.title == "Document"
    assert len(doc.paragraphs) <= 1
    assert not any(p.text for p in doc.paragraphs)


def test_explicit_title_and_author_metadata():
    doc = _open(Document("# Ignored", "Chosen Title"), author="Nick")
    assert doc.core_properties.title == "Chosen Title"
    assert doc.core_properties.author == doc.core_properties.last_modified_by == "Nick"


def test_filename_stem_and_creator_alias():
    doc = _open(Document("Body", filename="notes.md"), creator="Editor")
    assert doc.core_properties.title == "notes"
    assert doc.core_properties.author == doc.core_properties.last_modified_by == "Editor"


def test_headings_preserve_inline_formatting():
    doc = _open("# **One**\n\n## Two\n\n### Three\n\n###### Six")
    assert [(p.style.name, p.text) for p in doc.paragraphs] == [
        ("Heading 1", "One"), ("Heading 2", "Two"), ("Heading 3", "Three"),
        ("Heading 6", "Six"),
    ]
    assert doc.paragraphs[0].runs[0].bold is True


def test_nested_inline_formatting_and_breaks():
    paragraph, = _open("**bold and *both***, *italic*, ~~gone~~, `literal`\nsoft  \nhard").paragraphs
    assert paragraph.text == "bold and both, italic, gone, literal soft\nhard"
    runs = {run.text: run for run in paragraph.runs}
    assert runs["bold and "].bold is True
    assert runs["both"].bold is True and runs["both"].italic is True
    assert runs["italic"].italic is True and not runs["italic"].bold
    assert runs["gone"].font.strike is True
    assert runs["literal"].font.name in {"Consolas", "Courier New"}
    assert len(paragraph._p.xpath(".//w:br")) == 1


def test_code_blocks_and_horizontal_rule():
    doc = _open("```py\nprint(1)\n\n  print(2)\n```\n\n---\n\n    indented\n\n```\n```\n")
    code, rule, indented, empty = doc.paragraphs
    assert code.text == "print(1)\n\n  print(2)"
    assert len(code._p.xpath(".//w:br")) == 2
    assert indented.text == "indented"
    assert empty.text == ""
    for paragraph in (code, indented, empty):
        assert paragraph.style.name == "Code Block"
        assert paragraph.style.font.name in {"Consolas", "Courier New"}
        assert paragraph.style.paragraph_format.keep_together
    assert rule._p.xpath("./w:pPr/w:pBdr/w:bottom")


def test_lists_have_depth_styles_and_native_numbering():
    doc = _open(
        "- parent\n  - **child**\n\n    3. grandchild\n    4. next\n  - sibling\n\n"
        "1. top\n   1. middle\n      - deep\n\nBreak\n\n1. another list"
    )
    paragraphs = {p.text: p for p in doc.paragraphs}
    assert {text: p.style.name for text, p in paragraphs.items()} == {
        "parent": "List Bullet", "child": "List Bullet 2", "grandchild": "List Number 3",
        "next": "List Number 3", "sibling": "List Bullet 2", "top": "List Number",
        "middle": "List Number 2", "deep": "List Bullet 3", "Break": "Normal",
        "another list": "List Number",
    }
    assert paragraphs["child"].runs[0].bold is True
    parent, child, grandchild = (paragraphs[text] for text in ("parent", "child", "grandchild"))
    assert parent.paragraph_format.left_indent < child.paragraph_format.left_indent
    assert child.paragraph_format.left_indent < grandchild.paragraph_format.left_indent
    first_id = grandchild._p.pPr.numPr.numId.val
    assert paragraphs["next"]._p.pPr.numPr.numId.val == first_id
    assert paragraphs["top"]._p.pPr.numPr.numId.val != paragraphs["another list"]._p.pPr.numPr.numId.val
    numbering = doc.part.numbering_part.element
    num = next(n for n in numbering.xpath("w:num") if n.numId == first_id)
    assert num.xpath("w:lvlOverride/w:startOverride/@w:val") == ["3"]


def test_quotes_indent_paragraphs_list_items_and_code():
    source = (
        "> **quote**\n>\n> - item\n>\n> > nested\n> >\n> > ```\n> > code\n> > ```\n"
        "\nOutside"
    )
    quote, item, nested, code, outside = _open(source).paragraphs
    assert quote.style.name == nested.style.name == "Quote"
    assert quote.runs[0].bold is True
    assert item.style.name == "List Bullet"
    assert code.style.name == "Code Block"
    indent = [p.paragraph_format.left_indent for p in (quote, item, nested, code)]
    assert 0 < indent[0] < indent[1] < indent[2] == indent[3]
    assert outside.paragraph_format.left_indent is None


def test_loose_list_does_not_number_continuation_paragraphs():
    item, continuation, sibling = _open("1. item\n\n   continuation\n\n2. sibling").paragraphs
    assert [p.text for p in (item, continuation, sibling)] == ["item", "continuation", "sibling"]
    assert item.style.name == sibling.style.name == "List Number"
    assert continuation.style.name == "Normal"
    assert continuation._p.pPr.numPr is None
    assert continuation.paragraph_format.left_indent == item.paragraph_format.left_indent


def test_raw_html_and_invalid_xml_control_character_are_plain_text():
    first, second = _open("<div>raw</div>\n\nword\x01word and <unknown *text*>").paragraphs
    assert first.text == "<div>raw</div>"
    assert second.text == "word\ufffdword and <unknown text>"


def test_table_preserves_cell_alignment_ragged_rows_and_inline_formatting():
    doc = _open("| Left | Middle | Right |\n| :--- | :----: | ----: |\n| *alpha* | ~~beta~~ | `x` |\n| only |\n")
    assert not doc.paragraphs
    table, = doc.tables
    assert table.style.name == "Table Grid"
    assert len(table.rows) == 3 and len(table.columns) == 3
    assert [[cell.text for cell in row.cells] for row in table.rows] == [
        ["Left", "Middle", "Right"], ["alpha", "beta", "x"], ["only", "", ""],
    ]
    for row in table.rows:
        assert all(len(cell.paragraphs) == 1 for cell in row.cells)
        assert [cell.paragraphs[0].alignment for cell in row.cells] == [
            WD_ALIGN_PARAGRAPH.LEFT, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.RIGHT,
        ]
    assert all(cell.paragraphs[0].runs[0].bold for cell in table.rows[0].cells)
    cells = table.rows[1].cells
    assert cells[0].paragraphs[0].runs[0].italic is True
    assert cells[1].paragraphs[0].runs[0].font.strike is True
    assert cells[2].paragraphs[0].runs[0].font.name in {"Consolas", "Courier New"}


def test_header_only_single_cell_table():
    doc = _open("| **Only** |\n| --- |\n")
    table, = doc.tables
    assert len(table.rows) == len(table.columns) == 1
    assert table.cell(0, 0).text == "Only"
    assert table.cell(0, 0).paragraphs[0].runs[0].bold is True


def test_table_without_section_tokens_pads_a_short_row(monkeypatch):
    tokens = parse_markdown("| A | B |\n| --- | ---: |\n| x | y |")
    sections = {"thead_open", "thead_close", "tbody_open", "tbody_close"}
    tokens = [token for token in tokens if token.type not in sections]
    last_cell = max(index for index, token in enumerate(tokens) if token.type == "td_open")
    del tokens[last_cell:last_cell + 3]
    monkeypatch.setattr(docx_export, "parse_markdown", lambda source: tokens)
    table, = _open(Document("unused", title="Test")).tables
    assert [cell.text for cell in table.rows[1].cells] == ["x", ""]
    assert table.cell(1, 1).paragraphs[0].alignment == WD_ALIGN_PARAGRAPH.RIGHT


def test_link_relationship_wraps_styled_child_runs():
    url = "https://example.com/path?x=1&y=2"
    doc = _open(f"Before [**bold** and *italic*]({url}) after [jump](#anchor)")
    paragraph, = doc.paragraphs
    assert paragraph.text == "Before bold and italic after jump"
    link, = paragraph.hyperlinks
    assert link.url == url
    assert link.runs[0].bold is True and link.runs[-1].italic is True
    assert all(run.underline for run in link.runs)
    rid, = paragraph._p.xpath("./w:hyperlink/@r:id")
    rel = doc.part.rels[rid]
    assert rel.reltype == RT.HYPERLINK and rel.is_external and rel.target_ref == url


@pytest.mark.parametrize("href", [None, "", "javascript:alert(1)", "data:image/png;base64,abc", "file:///etc/hosts"])
def test_unsafe_href_is_rendered_as_text(monkeypatch, href):
    tokens = parse_markdown("[**text**](https://example.com)")
    children = tokens[1].children
    assert children is not None
    link = children[0]
    if href is None:
        del link.attrs["href"]
    else:
        link.attrSet("href", href)
    monkeypatch.setattr(docx_export, "parse_markdown", lambda source: tokens)
    doc = _open(Document("unused", title="Test"))
    paragraph, = doc.paragraphs
    assert paragraph.text == "text" and paragraph.runs[0].bold is True
    assert not paragraph.hyperlinks
    assert all(rel.reltype != RT.HYPERLINK for rel in doc.part.rels.values())


def test_unknown_blocks_are_skipped_and_inline_children_are_preserved(monkeypatch):
    tokens = parse_markdown("Ignored block\n\n**nested**")
    tokens[0].type = "custom_block_open"
    tokens[2].type = "custom_block_close"
    inline = tokens[4]
    nested = inline.children
    inline.children = [
        replace(inline, type="custom_leaf", content="Fallback: ", children=None),
        replace(inline, type="custom_wrapper", children=nested),
    ]
    monkeypatch.setattr(docx_export, "parse_markdown", lambda source: tokens)
    paragraph, = _open(Document("unused", title="Test")).paragraphs
    assert paragraph.text == "Fallback: nested"
    assert paragraph.runs[-1].bold is True


def test_data_uri_image_is_embedded_inline_at_natural_size():
    result = exportDocument(f"Before ![Pixel](data:image/png;base64,{_PNG_BASE64}) after", "docx")
    doc = WordDocument(BytesIO(result.content))
    picture, = doc.inline_shapes
    assert doc.paragraphs[0].text == "Before  after"
    assert picture.width < Cm(1)
    image, = [rel for rel in doc.part.rels.values() if rel.reltype == RT.IMAGE]
    assert image.target_part.blob == b64decode(_PNG_BASE64)
    with ZipFile(BytesIO(result.content)) as package:
        media, = [name for name in package.namelist() if name.startswith("word/media/")]
        assert package.read(media) == b64decode(_PNG_BASE64)


def test_wide_image_is_scaled_proportionally_to_page_content():
    doc = _open(f"![Wide](data:image/png;base64,{_WIDE_PNG_BASE64})")
    picture, = doc.inline_shapes
    section = doc.sections[0]
    content_width = section.page_width - section.left_margin - section.right_margin
    assert picture.width == pytest.approx(content_width, abs=635)
    assert picture.height == pytest.approx(picture.width / 1024, abs=1)


def test_missing_template_styles_are_created(monkeypatch):
    original = docx_export.WordDocument

    def without_styles():
        word = original()
        for name in ("Normal", "Heading 1", "List Number", "Quote", "Table Grid"):
            word.styles[name].delete()
        return word

    monkeypatch.setattr(docx_export, "WordDocument", without_styles)
    doc = _open("# Heading\n\nBody\n\n1. Item\n\n> Quote\n\n| Table |\n| --- |")
    assert [p.style.name for p in doc.paragraphs] == ["Heading 1", "Normal", "List Number", "Quote"]
    assert doc.paragraphs[2]._p.pPr.numPr.numId.val > 0
    assert doc.tables[0].style.name == "Table Grid"


@pytest.mark.parametrize("src", ["does-not-exist.png", "https://example.com/image.png", "data:image/png;base64,AAAA"])
def test_unavailable_images_fall_back_to_visible_alt_text(src):
    doc = _open(f"Before ![alt]({src}) after")
    paragraph, = doc.paragraphs
    assert paragraph.text == "Before [Image unavailable: alt] after"
    assert not doc.inline_shapes


def test_strict_images_raise_formatted_error_with_asset_name():
    with pytest.raises(DocumentExportError, match="does-not-exist.png") as error:
        _open("![alt](does-not-exist.png)", strict_images=True)
    assert error.value.format == "docx"


def test_local_image_embeds_but_traversal_and_symlinks_outside_do_not(tmp_path):
    base_dir = tmp_path / "assets"
    base_dir.mkdir()
    png = b64decode(_PNG_BASE64)
    (base_dir / "local image.png").write_bytes(png)
    outside = tmp_path / "outside.png"
    outside.write_bytes(png)
    (base_dir / "symlink.png").symlink_to(outside)
    source = (
        "![local](local%20image.png)\n\n![outside](../outside.png)\n\n"
        "![encoded](%2e%2e/outside.png)\n\n![symlink](symlink.png)"
    )
    doc = _open(source, base_dir=str(base_dir))
    assert len(doc.inline_shapes) == 1
    assert [p.text for p in doc.paragraphs] == [
        "", "[Image unavailable: outside]", "[Image unavailable: encoded]", "[Image unavailable: symlink]",
    ]
    assert len(_open("![local](local%20image.png)", base_dir=base_dir).inline_shapes) == 1


def test_size_limit_uses_utf8_bytes_and_rejects_before_parsing(monkeypatch):
    def unexpected_parse(source):
        pytest.fail("oversized Markdown must not be parsed")

    monkeypatch.setattr(docx_export, "parse_markdown", unexpected_parse)
    monkeypatch.setattr(docx_export, "first_heading", unexpected_parse)
    with pytest.raises(ExportTooLargeError, match="100 bytes") as error:
        exportDocument("é" * 51, "docx", options={"max_source_bytes": 100})
    assert error.value.format == "docx"
    default_limit = 5 * 1024 * 1024
    assert docx_export.MAX_SOURCE_BYTES == default_limit
    with pytest.raises(ExportTooLargeError, match=str(default_limit)) as error:
        exportDocument("a" * (default_limit + 1), "docx")
    assert error.value.format == "docx"


def test_serialization_error_is_wrapped(monkeypatch):
    def fail_save(self, output):
        raise OSError("save failed")

    monkeypatch.setattr(type(WordDocument()), "save", fail_save)
    with pytest.raises(DocumentExportError, match="serialize DOCX: save failed") as error:
        exportDocument("Test", "docx")
    assert error.value.format == "docx"
