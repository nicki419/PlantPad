"""Render Markdown to DOCX using python-docx (see the library licence audit).

Ordered lists get independent numbering instances and respect Markdown start
values. Beyond depth three, lists reuse the level-three style with more indent.
Without an author/creator option the template's default metadata is retained.

Unknown block tokens are skipped; unknown inline tokens render their children
or fall back to literal content. Fragment, relative, and unsafe links remain
plain text. Images come only from base64 data URIs or files inside the supplied
base directory; other images become placeholders unless strict mode is enabled.
"""

from __future__ import annotations

from base64 import b64decode
from collections import Counter
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path, PureWindowsPath
import re
from typing import TYPE_CHECKING, TypeAlias
from urllib.parse import unquote, unquote_to_bytes, urlsplit

from docx import Document as WordDocument
from docx.enum.section import WD_ORIENT
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.image.image import Image
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Length, Pt, RGBColor

from .core import Document, DocumentExportError, ExportContext, ExportTooLargeError
from .markdown import first_heading, parse_markdown

if TYPE_CHECKING:
    import docx
    from docx.oxml.xmlchemy import BaseOxmlElement

    from .markdown import Token

    WordFile: TypeAlias = docx.document.Document
    BaseStyle: TypeAlias = docx.styles.style.BaseStyle
    Paragraph: TypeAlias = docx.text.paragraph.Paragraph
    Run: TypeAlias = docx.text.run.Run

MAX_SOURCE_BYTES = 5 * 1024 * 1024
_MONOSPACE = "Consolas"
_INLINE_FORMATS = {"strong", "em", "s"}
_ALIGNMENTS = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
}
_CELL_ALIGN = re.compile(r"(?:^|;)\s*text-align\s*:\s*(left|center|right)\b", re.IGNORECASE)
_CELL_MARGINS = (("top", "40"), ("left", "108"), ("bottom", "40"), ("right", "108"))
_XML_INVALID = re.compile(r"[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]")


def _xml_text(text: str) -> str:
    return _XML_INVALID.sub("\ufffd", text)


def _word_element(tag: str, **attrs: str) -> BaseOxmlElement:
    element = OxmlElement(f"w:{tag}")
    for key, value in attrs.items():
        element.set(qn(f"w:{key}"), value)
    return element


def _cell_margins_element() -> BaseOxmlElement:
    """Word's usual 0.19 cm left/right cell padding plus a little vertical room."""
    margins = _word_element("tblCellMar")
    for edge, width in _CELL_MARGINS:
        margins.append(_word_element(edge, w=width, type="dxa"))
    return margins


@dataclass
class _List:
    style: str
    num_id: int
    item_pending: bool = False


class _Numbering:
    """Use native numbering instances independent of the paragraph's style."""

    def __init__(self, word: WordFile) -> None:
        self.root = word.part.numbering_part.element
        self.next_num = max((num.numId for num in self.root.num_lst), default=0) + 1
        self.next_abstract = max(map(int, self.root.xpath("w:abstractNum/@w:abstractNumId")), default=-1) + 1
        self.abstract_ids: dict[bool, int] = {}
        self.bullet_id: int | None = None

    def _abstract_id(self, ordered: bool) -> int:
        if ordered not in self.abstract_ids:
            abstract_id = self.next_abstract
            self.next_abstract += 1
            abstract = _word_element("abstractNum", abstractNumId=str(abstract_id))
            abstract.append(_word_element("multiLevelType", val="singleLevel"))
            level = _word_element("lvl", ilvl="0")
            level.append(_word_element("start", val="1"))
            level.append(_word_element("numFmt", val="decimal" if ordered else "bullet"))
            level.append(_word_element("lvlText", val="%1." if ordered else "•"))
            level.append(_word_element("lvlJc", val="left"))
            abstract.append(level)
            self.root.insert_element_before(abstract, "w:num", "w:numIdMacAtCleanup")
            self.abstract_ids[ordered] = abstract_id
        return self.abstract_ids[ordered]

    def new_list(self, ordered: bool, start: int) -> int:
        if not ordered and self.bullet_id is not None:
            return self.bullet_id
        num_id = self.next_num
        self.next_num += 1
        num = _word_element("num", numId=str(num_id))
        num.append(_word_element("abstractNumId", val=str(self._abstract_id(ordered))))
        if ordered:
            override = _word_element("lvlOverride", ilvl="0")
            override.append(_word_element("startOverride", val=str(start)))
            num.append(override)
        else:
            self.bullet_id = num_id
        self.root.insert_element_before(num, "w:numIdMacAtCleanup")
        return num_id


class _Renderer:
    def __init__(self, word: WordFile, context: ExportContext, image_width_limit: int) -> None:
        self.word = word
        self.base_dir = context.options.get("base_dir")
        self.strict_images = bool(context.options.get("strict_images"))
        self.image_width_limit = image_width_limit
        self.lists: list[_List] = []
        self.numbering: _Numbering | None = None
        self.quote_depth = 0

    def _style(self, name: str, kind: WD_STYLE_TYPE = WD_STYLE_TYPE.PARAGRAPH) -> BaseStyle:
        try:
            return self.word.styles[name]
        except KeyError:
            style = self.word.styles.add_style(name, kind)
            if kind == WD_STYLE_TYPE.PARAGRAPH and name != "Normal":
                style.base_style = self._style("Normal")
            if name == "Code Block":
                style.font.name = _MONOSPACE
                style.font.size = Pt(9.5)
                pf = style.paragraph_format
                pf.first_line_indent = Pt(0)
                pf.space_before = pf.space_after = Pt(3)
                pf.keep_together = True
                shading = _word_element("shd", val="clear", fill="F2F2F2")
                style._element.get_or_add_pPr().insert_element_before(shading, "w:spacing", "w:ind")
            elif name.startswith("Heading "):
                level = int(name.split()[-1])
                style.font.bold = True
                style.font.size = Pt(20 - level)
                style.paragraph_format.keep_with_next = True
                style._element.get_or_add_pPr().append(_word_element("outlineLvl", val=str(level - 1)))
            elif name == "Table Grid":
                properties = _word_element("tblPr")
                borders = _word_element("tblBorders")
                for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
                    borders.append(_word_element(edge, val="single", sz="4", color="auto"))
                properties.append(borders)
                properties.append(_cell_margins_element())
                style._element.append(properties)
            return style

    @property
    def _left_indent(self) -> Length:
        return Inches(0.5 * self.quote_depth + 0.25 * len(self.lists))

    def _paragraph(self, style: str | None = None) -> Paragraph:
        listing = self.lists[-1] if self.lists else None
        marker = listing is not None and listing.item_pending
        if style is None:
            if listing and marker:
                style = listing.style
            else:
                style = "Quote" if self.quote_depth else "Normal"
        paragraph = self.word.add_paragraph(style=self._style(style))
        if self.quote_depth or listing:
            paragraph.paragraph_format.left_indent = self._left_indent
        if marker and listing is not None:
            listing.item_pending = False
            num = paragraph._p.get_or_add_pPr().get_or_add_numPr()
            num.get_or_add_ilvl().val = 0
            num.get_or_add_numId().val = listing.num_id
            paragraph.paragraph_format.first_line_indent = Inches(-0.2)
            paragraph.paragraph_format.tab_stops.add_tab_stop(self._left_indent)
        return paragraph

    def _flush_list_marker(self) -> None:
        if self.lists and self.lists[-1].item_pending:
            self._paragraph()

    def _open_list(self, token: Token) -> None:
        self._flush_list_marker()
        ordered = token.type == "ordered_list_open"
        depth = min(len(self.lists) + 1, 3)
        style = "List Number" if ordered else "List Bullet"
        if depth > 1:
            style = f"{style} {depth}"
        if self.numbering is None:
            self.numbering = _Numbering(self.word)
        start = token.attrGet("start")
        self.lists.append(_List(style, self.numbering.new_list(ordered, int(start) if start is not None else 1)))

    def render(self, tokens: Iterable[Token]) -> None:
        paragraph = None
        stream = iter(tokens)
        skip_depth = 0
        for token in stream:
            if skip_depth:
                skip_depth += token.nesting
                continue
            kind = token.type
            if kind == "heading_open":
                level = min(int(token.tag[1:]), 6)
                paragraph = self._paragraph(f"Heading {level}")
            elif kind == "paragraph_open":
                paragraph = self._paragraph()
            elif kind in {"heading_close", "paragraph_close"}:
                paragraph = None
            elif kind == "inline" and paragraph is not None:
                self._inline(paragraph, token.children or [])
            elif kind in {"bullet_list_open", "ordered_list_open"}:
                self._open_list(token)
            elif kind in {"bullet_list_close", "ordered_list_close"}:
                self.lists.pop()
            elif kind == "list_item_open":
                self.lists[-1].item_pending = True
            elif kind == "list_item_close":
                self._flush_list_marker()
            elif kind == "blockquote_open":
                self.quote_depth += 1
            elif kind == "blockquote_close":
                self.quote_depth -= 1
            elif kind in {"fence", "code_block"}:
                code = self._paragraph("Code Block")
                code.add_run(_xml_text(token.content.removesuffix("\n")))
            elif kind == "hr":
                rule = self._paragraph()
                border = _word_element("pBdr")
                border.append(_word_element("bottom", val="single", sz="6", space="1", color="999999"))
                rule._p.get_or_add_pPr().insert_element_before(border, "w:tabs", "w:ind", "w:jc")
            elif kind == "table_open":
                self._table(stream)
            elif token.nesting == 1:
                skip_depth = 1

    def _table(self, tokens: Iterator[Token]) -> None:
        rows: list[list[tuple[Token, list[Token]]]] = []
        for token in tokens:
            if token.type == "table_close":
                break
            if token.type == "tr_open":
                rows.append([])
            elif token.type in {"th_open", "td_open"} and rows:
                rows[-1].append((token, []))
            elif token.type == "inline" and rows and rows[-1]:
                rows[-1][-1][1].extend(token.children or [])

        cols = max(map(len, rows), default=0)
        if not cols:
            return
        self._flush_list_marker()
        table = self.word.add_table(rows=len(rows), cols=cols)
        table.style = self._style("Table Grid", WD_STYLE_TYPE.TABLE)
        table._tbl.tblPr.insert_element_before(
            _cell_margins_element(), "w:tblLook", "w:tblCaption", "w:tblDescription"
        )
        if self.quote_depth or self.lists:
            indent = _word_element("tblInd", w=str(self._left_indent.twips), type="dxa")
            table._tbl.tblPr.insert_element_before(indent, "w:tblBorders", "w:tblLayout", "w:tblLook")
        column_alignments: dict[int, WD_ALIGN_PARAGRAPH] = {}
        for row, cells in zip(table.rows, rows):
            for index, cell in enumerate(row.cells):
                paragraph = cell.paragraphs[0]
                if self.quote_depth:
                    paragraph.style = self._style("Quote")
                if index >= len(cells):
                    paragraph.alignment = column_alignments.get(index)
                    continue
                token, children = cells[index]
                match = _CELL_ALIGN.search(str(token.attrGet("style") or ""))
                if match:
                    column_alignments[index] = _ALIGNMENTS[match[1].lower()]
                paragraph.alignment = column_alignments.get(index)
                self._inline(paragraph, children, bold=token.type == "th_open")

    def _open_hyperlink(self, paragraph: Paragraph, token: Token) -> BaseOxmlElement | None:
        href = token.attrGet("href")
        if not isinstance(href, str) or not href or any(c.isspace() or ord(c) < 32 for c in href):
            return None
        try:
            url = urlsplit(href)
        except ValueError:
            return None
        if url.scheme not in {"http", "https", "ftp", "mailto", "tel"}:
            return None
        if not (url.path if url.scheme in {"mailto", "tel"} else url.netloc):
            return None
        rid = paragraph.part.relate_to(href, RT.HYPERLINK, is_external=True)
        hyperlink = _word_element("hyperlink")
        hyperlink.set(qn("r:id"), rid)
        paragraph._p.append(hyperlink)
        return hyperlink

    def _image_bytes(self, src: str) -> bytes:
        if src.lower().startswith("data:"):
            header, sep, payload = src.partition(",")
            if not (sep and header.lower().startswith("data:image/") and header.lower().endswith(";base64")):
                raise ValueError("unsupported image data URI")
            return b64decode(unquote_to_bytes(payload), validate=True)

        url = urlsplit(src)
        if url.scheme or url.netloc or not isinstance(self.base_dir, (str, Path)) or not self.base_dir:
            raise ValueError("image is not a local asset under base_dir")
        base = Path(self.base_dir).resolve(strict=True)
        path = (base / unquote(url.path)).resolve()
        if not path.is_relative_to(base) or not path.is_file():
            raise ValueError("image must be an existing file under base_dir")
        return path.read_bytes()

    def _image(self, run: Run, token: Token) -> None:
        src = str(token.attrGet("src") or "")
        alt = "".join(
            " " if child.type in {"softbreak", "hardbreak"} else child.content
            for child in token.children or []
        ).strip() or token.content.strip()
        try:
            data = self._image_bytes(src)
            image = Image.from_blob(data)
            try:
                width = image.width or Inches(3)
            except (ValueError, OverflowError, ZeroDivisionError):
                width = Inches(3)
            picture = run.add_picture(BytesIO(data), width=min(width, self.image_width_limit))
        except Exception as exc:
            # File I/O, base64, and the image decoders can all reject user input.
            label = "data URI" if src.lower().startswith("data:") else src[:200] or "(empty source)"
            if self.strict_images:
                raise DocumentExportError(f"DOCX image unavailable: {label}", format="docx") from exc
            run.text = _xml_text(f"[Image unavailable: {alt or label}]")
            run.italic = True
        else:
            if alt:
                picture._inline.docPr.set("descr", _xml_text(alt))

    def _inline(
        self,
        paragraph: Paragraph,
        tokens: Iterable[Token],
        *,
        bold: bool = False,
        inherited: Counter[str] | None = None,
        hyperlink: BaseOxmlElement | None = None,
    ) -> None:
        formats = inherited.copy() if inherited is not None else Counter()
        active_link = hyperlink
        for token in tokens:
            kind = token.type
            name, _, boundary = kind.rpartition("_")
            if name in _INLINE_FORMATS and boundary in {"open", "close"}:
                if boundary == "open":
                    formats[name] += 1
                elif formats[name] > (0 if inherited is None else inherited[name]):
                    formats[name] -= 1
                continue
            if kind == "link_open":
                active_link = self._open_hyperlink(paragraph, token)
                continue
            if kind == "link_close":
                active_link = hyperlink
                continue
            if token.children and kind != "image":
                self._inline(paragraph, token.children, bold=bold, inherited=formats, hyperlink=active_link)
                continue
            text = " " if kind == "softbreak" else token.content
            if not text and kind not in {"hardbreak", "image"}:
                continue
            run = paragraph.add_run("" if kind == "image" else _xml_text(text))
            if bold or formats["strong"]:
                run.bold = True
            if formats["em"]:
                run.italic = True
            if formats["s"]:
                run.font.strike = True
            if kind == "code_inline":
                run.font.name = _MONOSPACE
            elif kind == "hardbreak":
                run.add_break()
            elif kind == "image":
                self._image(run, token)
            if active_link is not None:
                run.font.color.rgb = RGBColor.from_string("0563C1")
                run.underline = True
                active_link.append(run._r)


def export_docx(document: Document, context: ExportContext) -> bytes:
    """Render *document* to DOCX bytes."""
    try:
        limit = context.options.get("max_source_bytes", MAX_SOURCE_BYTES)
        if document.byte_size > limit:
            raise ExportTooLargeError(f"DOCX source exceeds the limit of {limit} bytes", format="docx")
        word = WordDocument()
        section = word.sections[0]
        width, margin = Cm(21), Cm(2.54)
        section.orientation = WD_ORIENT.PORTRAIT
        section.page_width = width
        section.page_height = Cm(29.7)
        section.top_margin = section.bottom_margin = margin
        section.left_margin = section.right_margin = margin

        title = document.title
        if not title or not title.strip():
            title = (
                first_heading(document.source)
                or PureWindowsPath(document.filename or "").stem.strip()
                or "Document"
            )
        # Word core properties are capped at 255 characters by python-docx.
        word.core_properties.title = _xml_text(title)[:255]
        for key in ("author", "creator"):
            author = context.options.get(key)
            if isinstance(author, str) and author.strip():
                author = _xml_text(author)[:255]
                word.core_properties.author = word.core_properties.last_modified_by = author
                break

        _Renderer(word, context, width - 2 * margin).render(parse_markdown(document.source))
    except DocumentExportError:
        raise
    except Exception as exc:
        raise DocumentExportError(f"Could not render DOCX: {exc}", format="docx") from exc

    try:
        with BytesIO() as output:
            word.save(output)
            content = output.getvalue()
    except Exception as exc:
        raise DocumentExportError(f"Could not serialize DOCX: {exc}", format="docx") from exc
    if not content:
        raise DocumentExportError("DOCX serialization returned an empty file", format="docx")
    return content
