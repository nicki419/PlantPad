"""ODP (OpenDocument Presentation) export for markdown documents.

Library: ``odfdo`` 3.28.0 (Apache-2.0, free for personal use).  The library
choice and the rejected commercial candidates are recorded in
``docs/document-export-libraries.md``; the markdown-to-slides mapping, theme
and failure modes are specified in ``docs/odp-export.md``.

Entry point
-----------
``export_odp(document, context) -> bytes`` is called by the shared export core
(:func:`app.document_export.export_document`).  It renders ``document.source``
(markdown) to a complete OpenDocument Presentation package and returns the raw
``.odp`` bytes; the core supplies the sanitised ``.odp`` filename and the
``application/vnd.oasis.opendocument.presentation`` MIME type.

Markdown to slides (summary; full rules in ``docs/odp-export.md``)
-----------------------------------------------------------------
* A title slide is emitted whenever the document has a non-empty title.
* Each top-level heading (``#``) starts a new slide; its text is the slide
  title.  Sub-headings (``##`` and deeper) are bold group labels on the
  current slide.
* Bullet lists become ODF bullet lists (three nesting levels); ordered list
  items keep their literal number prefix; plain paragraphs become bullets.
* Code blocks become monospace paragraphs, blockquotes become indented italic
  paragraphs.  Tables degrade to one bullet per row, images to
  ``[image: alt]`` bullets, horizontal rules are ignored.
* Content that overflows a slide (measured in 18pt body lines) is split across
  continuation slides titled ``<title> (continued)``.

Implementation notes
--------------------
* ``odfdo``'s default presentation template provides the valid package
  skeleton (``mimetype`` first and uncompressed, manifest, settings).  The
  template's sample page is removed and our own 16:9 master page and styles
  are installed.
* Paragraph, text, list and graphic styles are inserted as **automatic
  styles** (into ``content.xml``).  LibreOffice Impress ignores common
  paragraph/text/list styles defined in ``styles.xml`` for presentation
  text, while automatic styles are applied; page-layout, master-page and
  font-face declarations stay in ``styles.xml`` where they belong.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from io import BytesIO
import math
import re
from typing import Iterable, Sequence

from markdown_it.token import Token
from odfdo import (
    Document as OdfDocument,
    DrawPage,
    Frame,
    Link,
    List,
    ListItem,
    Paragraph,
    RectangleShape,
    Span,
    Style,
)

from .core import (
    Document,
    DocumentExportError,
    ExportContext,
    ExportTooLargeError,
)
from .markdown import first_heading, parse_markdown

__all__ = [
    "ODP_MIMETYPE",
    "SLIDE_CAPACITY",
    "MAX_MARKDOWN_CHARS",
    "MAX_SLIDES",
    "MAX_CODE_LINE_WIDTH",
    "EmptyDocumentError",
    "InlineRun",
    "Block",
    "Slide",
    "block_cost",
    "build_odp_slides",
    "export_odp",
]

ODP_MIMETYPE = "application/vnd.oasis.opendocument.presentation"

#: Body capacity per slide, measured in 18pt body lines.  A 16:9 slide with a
#: 14.6cm body frame fits about 16 lines of 18pt text including paragraph
#: spacing; 16 keeps a comfortable margin so Impress never clips content.
SLIDE_CAPACITY = 16.0

#: Refuse absurdly large inputs with a clear error instead of grinding through
#: thousands of slides.  200,000 characters is far beyond any real deck.
MAX_MARKDOWN_CHARS = 200_000

#: Upper bound on generated slides; protects against pathological input.
MAX_SLIDES = 500

#: Code lines longer than this are hard-wrapped so overflow estimates and
#: rendering stay accurate.
MAX_CODE_LINE_WIDTH = 100

#: Bullet nesting depth is capped at three levels (0, 1, 2).
MAX_BULLET_LEVEL = 2

#: Titles longer than this switch to the smaller title style.
LONG_TITLE_CHARS = 60

_FONT = "DejaVu Sans"
_MONO_FONT = "DejaVu Sans Mono"

_COLOR_TEXT = "#1F2937"
_COLOR_MUTED = "#4B5563"
_COLOR_ACCENT = "#2563EB"
_COLOR_CODE = "#111827"
_COLOR_CODE_BG = "#F3F4F6"

_HTML_TAG = re.compile(r"</?[A-Za-z][^>]*>|<!--.*?-->", re.DOTALL)
_TASK_MARKER = re.compile(r"^\[( |x|X)\]\s+")
_SAFE_URL_PREFIXES = ("http://", "https://", "mailto:")

# Approximate characters that fit on one line of the body frame at the style's
# font size (30.867cm wide frame, DejaVu Sans).  Deliberately conservative.
_CHARS_PER_LINE = {
    ("bullet", 0): 84,
    ("bullet", 1): 94,
    ("bullet", 2): 107,
    ("numbered", 0): 84,
    ("numbered", 1): 94,
    ("numbered", 2): 107,
    ("label", 0): 70,
    ("label", 1): 78,
    ("quote", 0): 82,
}
_CODE_LINE_COST = 0.6
_QUOTE_LINE_COST = 0.95
_LABEL_BASE_COST = 1.25


class EmptyDocumentError(DocumentExportError, ValueError):
    """The document has neither a title nor any markdown content to export."""


@dataclass(frozen=True)
class InlineRun:
    """A span of inline text with its markdown formatting flags."""

    text: str
    bold: bool = False
    italic: bool = False
    code: bool = False
    strike: bool = False
    href: str | None = None


@dataclass
class Block:
    """One unit of slide body content.

    ``kind`` is one of ``bullet``, ``numbered``, ``label``, ``quote`` or
    ``code``.  Inline blocks carry ``runs``; code blocks carry ``lines``.
    """

    kind: str
    runs: list[InlineRun] = field(default_factory=list)
    level: int = 0
    lines: list[str] = field(default_factory=list)

    @property
    def plain(self) -> str:
        if self.kind == "code":
            return "\n".join(self.lines)
        return "".join(run.text for run in self.runs)


@dataclass
class Slide:
    """A rendered slide: title, body blocks and whether it is the title slide."""

    title: str
    blocks: list[Block] = field(default_factory=list)
    kind: str = "content"


# ---------------------------------------------------------------------------
# Markdown -> block stream
# ---------------------------------------------------------------------------


def _strip_tags(text: str) -> str:
    return _HTML_TAG.sub("", text)


def _safe_href(href: object) -> str | None:
    if not isinstance(href, str):
        return None
    candidate = href.strip()
    if not candidate:
        return None
    if any(ord(ch) < 0x20 for ch in candidate):
        return None
    lowered = candidate.lower()
    if not lowered.startswith(_SAFE_URL_PREFIXES):
        return None
    return candidate


def _strip_html_from_runs(runs: Sequence[InlineRun]) -> list[InlineRun]:
    cleaned: list[InlineRun] = []
    for run in runs:
        if run.code:
            cleaned.append(run)
            continue
        text = _strip_tags(run.text)
        if text:
            cleaned.append(
                InlineRun(
                    text,
                    bold=run.bold,
                    italic=run.italic,
                    code=run.code,
                    strike=run.strike,
                    href=run.href,
                )
            )
    return cleaned


def _merge_runs(runs: Iterable[InlineRun]) -> list[InlineRun]:
    merged: list[InlineRun] = []
    for run in runs:
        if not run.text:
            continue
        if merged:
            previous = merged[-1]
            if (
                previous.bold == run.bold
                and previous.italic == run.italic
                and previous.code == run.code
                and previous.strike == run.strike
                and previous.href == run.href
            ):
                merged[-1] = InlineRun(
                    previous.text + run.text,
                    bold=run.bold,
                    italic=run.italic,
                    code=run.code,
                    strike=run.strike,
                    href=run.href,
                )
                continue
        merged.append(run)
    return merged


def _runs_from_inline(inline: Token | None) -> list[InlineRun]:
    """Convert a markdown-it ``inline`` token's children to styled runs."""

    if inline is None or not inline.children:
        return []
    runs: list[InlineRun] = []
    bold = 0
    italic = 0
    strike = 0
    link_stack: list[str | None] = []

    def href() -> str | None:
        return link_stack[-1] if link_stack else None

    for child in inline.children:
        ctype = child.type
        if ctype == "strong_open":
            bold += 1
        elif ctype == "strong_close":
            bold = max(0, bold - 1)
        elif ctype == "em_open":
            italic += 1
        elif ctype == "em_close":
            italic = max(0, italic - 1)
        elif ctype == "s_open":
            strike += 1
        elif ctype == "s_close":
            strike = max(0, strike - 1)
        elif ctype == "link_open":
            attrs = child.attrs or {}
            link_stack.append(_safe_href(attrs.get("href")))
        elif ctype == "link_close":
            if link_stack:
                link_stack.pop()
        elif ctype == "code_inline":
            runs.append(
                InlineRun(
                    child.content,
                    bold=bold > 0,
                    italic=italic > 0,
                    code=True,
                    strike=strike > 0,
                    href=href(),
                )
            )
        elif ctype in ("text", "html_inline"):
            text = child.content
            if ctype == "html_inline":
                text = _strip_tags(text)
            if text:
                runs.append(
                    InlineRun(
                        text,
                        bold=bold > 0,
                        italic=italic > 0,
                        strike=strike > 0,
                        href=href(),
                    )
                )
        elif ctype in ("softbreak", "hardbreak"):
            runs.append(
                InlineRun(
                    " ",
                    bold=bold > 0,
                    italic=italic > 0,
                    strike=strike > 0,
                    href=href(),
                )
            )
        elif ctype == "image":
            attrs = child.attrs or {}
            alt = (child.content or attrs.get("alt") or "").strip()
            label = f"[image: {alt}]" if alt else "[image]"
            runs.append(
                InlineRun(
                    label,
                    bold=bold > 0,
                    italic=italic > 0,
                    strike=strike > 0,
                    href=href(),
                )
            )
    return _merge_runs(_strip_html_from_runs(runs))


def _inline_plain_text(inline: Token | None) -> str:
    if inline is None:
        return ""
    parts: list[str] = []
    for child in inline.children or []:
        if child.type in ("text", "code_inline"):
            parts.append(_strip_tags(child.content))
        elif child.type == "image":
            attrs = child.attrs or {}
            alt = (child.content or attrs.get("alt") or "").strip()
            parts.append(f"[image: {alt}]" if alt else "[image]")
        elif child.type in ("softbreak", "hardbreak"):
            parts.append(" ")
    return " ".join("".join(parts).split())


def _apply_task_marker(runs: list[InlineRun]) -> list[InlineRun]:
    if not runs:
        return runs
    first = runs[0]
    if first.code:
        return runs
    match = _TASK_MARKER.match(first.text)
    if not match:
        return runs
    marker = "☑ " if match.group(1).lower() == "x" else "☐ "
    replaced = InlineRun(
        marker + first.text[match.end() :],
        bold=first.bold,
        italic=first.italic,
        code=first.code,
        strike=first.strike,
        href=first.href,
    )
    return [replaced] + runs[1:]


def _wrap_code_line(line: str, width: int = MAX_CODE_LINE_WIDTH) -> list[str]:
    if len(line) <= width:
        return [line]
    return [line[start : start + width] for start in range(0, len(line), width)]


def _token_blocks(tokens: Sequence[Token]) -> list[tuple[str, object]]:
    """Flatten the token stream into ``("heading", (level, text))`` and
    ``("block", Block)`` items in document order."""

    items: list[tuple[str, object]] = []
    list_stack: list[dict[str, object]] = []
    quote_depth = 0
    in_table = False
    table_row: list[list[InlineRun]] | None = None
    in_cell = False
    cell_runs: list[InlineRun] = []

    i = 0
    count = len(tokens)
    while i < count:
        token = tokens[i]
        ttype = token.type

        if ttype == "heading_open":
            level = int(token.tag[1:]) if token.tag and token.tag[1:].isdigit() else 1
            inline = tokens[i + 1] if i + 1 < count and tokens[i + 1].type == "inline" else None
            text = _inline_plain_text(inline)
            items.append(("heading", (level, text)))
            i += 3 if inline is not None else 1
            continue

        if ttype == "paragraph_open":
            inline = tokens[i + 1] if i + 1 < count and tokens[i + 1].type == "inline" else None
            runs = _runs_from_inline(inline)
            if list_stack:
                top = list_stack[-1]
                level = min(len(list_stack) - 1, MAX_BULLET_LEVEL)
                if top["ordered"]:
                    prefix = f"{top['counter']}. "
                    runs = [InlineRun(prefix)] + runs
                    block = Block("numbered", runs=runs, level=level)
                else:
                    runs = _apply_task_marker(runs)
                    block = Block("bullet", runs=runs, level=level)
            elif quote_depth:
                block = Block("quote", runs=runs)
            else:
                block = Block("bullet", runs=runs, level=0)
            if block.runs:
                items.append(("block", block))
            i += 3 if inline is not None else 1
            continue

        if ttype == "bullet_list_open":
            list_stack.append({"ordered": False, "counter": 0})
            i += 1
            continue

        if ttype == "ordered_list_open":
            start = 1
            attrs = token.attrs or {}
            if "start" in attrs:
                try:
                    start = int(str(attrs["start"]))
                except ValueError:
                    start = 1
            list_stack.append({"ordered": True, "counter": start - 1})
            i += 1
            continue

        if ttype in ("bullet_list_close", "ordered_list_close"):
            if list_stack:
                list_stack.pop()
            i += 1
            continue

        if ttype == "list_item_open":
            if list_stack:
                counter = list_stack[-1]["counter"]
                if isinstance(counter, int):
                    list_stack[-1]["counter"] = counter + 1
            i += 1
            continue

        if ttype == "blockquote_open":
            quote_depth += 1
            i += 1
            continue

        if ttype == "blockquote_close":
            quote_depth = max(0, quote_depth - 1)
            i += 1
            continue

        if ttype in ("fence", "code_block"):
            content = token.content or ""
            raw_lines = content.rstrip("\n").split("\n") if content else []
            lines: list[str] = []
            for raw in raw_lines:
                lines.extend(_wrap_code_line(raw))
            if any(line.strip() for line in lines):
                if quote_depth:
                    for line in lines:
                        if line.strip():
                            items.append(("block", Block("quote", runs=[InlineRun(line)])))
                else:
                    items.append(("block", Block("code", lines=lines)))
            i += 1
            continue

        if ttype == "table_open":
            in_table = True
            i += 1
            continue

        if ttype == "table_close":
            in_table = False
            i += 1
            continue

        if in_table and ttype == "tr_open":
            table_row = []
            i += 1
            continue

        if in_table and ttype in ("th_open", "td_open"):
            in_cell = True
            cell_runs = []
            i += 1
            continue

        if in_table and ttype in ("th_close", "td_close"):
            if table_row is not None:
                table_row.append(cell_runs)
            in_cell = False
            cell_runs = []
            i += 1
            continue

        if in_table and ttype == "tr_close":
            if table_row:
                row_runs: list[InlineRun] = []
                for index, cell in enumerate(table_row):
                    if index:
                        row_runs.append(InlineRun(" | "))
                    row_runs.extend(cell)
                if any(run.text.strip() for run in row_runs):
                    items.append(("block", Block("bullet", runs=_merge_runs(row_runs), level=0)))
            table_row = None
            i += 1
            continue

        if in_table and ttype == "inline" and in_cell:
            cell_runs.extend(_runs_from_inline(token))
            i += 1
            continue

        if ttype == "html_block":
            text = _strip_tags(token.content or "").strip()
            if text:
                block = Block("quote" if quote_depth else "bullet", runs=[InlineRun(text)])
                items.append(("block", block))
            i += 1
            continue

        if ttype == "hr":
            i += 1
            continue

        i += 1
    return items


@dataclass
class _Section:
    title: str
    blocks: list[Block] = field(default_factory=list)


def _markdown_to_sections(source: str) -> tuple[list[_Section], list[Block]]:
    """Split markdown into ``#`` heading sections plus leading content blocks."""

    tokens = parse_markdown(source)
    items = _token_blocks(tokens)
    sections: list[_Section] = []
    leading: list[Block] = []
    current: _Section | None = None

    for kind, payload in items:
        if kind == "heading":
            if not isinstance(payload, tuple) or len(payload) != 2:
                continue
            level = int(payload[0])
            heading = str(payload[1]).strip() or "Untitled"
            if level <= 1:
                current = _Section(title=heading)
                sections.append(current)
            else:
                label = Block(
                    "label",
                    runs=[InlineRun(heading)],
                    level=0 if level == 2 else 1,
                )
                if current is None:
                    leading.append(label)
                else:
                    current.blocks.append(label)
        else:
            block = payload
            assert isinstance(block, Block)
            if current is None:
                leading.append(block)
            else:
                current.blocks.append(block)
    return sections, leading


# ---------------------------------------------------------------------------
# Pagination / overflow handling
# ---------------------------------------------------------------------------


def _chars_per_line(block: Block) -> int:
    level = min(block.level, 2) if block.kind in ("bullet", "numbered") else min(block.level, 1)
    return _CHARS_PER_LINE.get((block.kind, level), 84)


def block_cost(block: Block) -> float:
    """Estimated body height of *block* in 18pt body lines."""

    if block.kind == "code":
        return _CODE_LINE_COST * max(1, len(block.lines))
    text = block.plain
    lines = max(1, math.ceil(len(text) / _chars_per_line(block))) if text else 1
    if block.kind == "label":
        return _LABEL_BASE_COST + lines
    if block.kind == "quote":
        return _QUOTE_LINE_COST * lines
    return float(lines)


def _wrap_text(text: str, width: int) -> list[str]:
    """Greedy word-wrap of *text* to lines of at most *width* characters."""

    width = max(1, width)
    words = text.split()
    if not words:
        return [""]
    lines: list[str] = []
    current = ""
    for word in words:
        while len(word) > width:
            if current:
                lines.append(current)
                current = ""
            lines.append(word[:width])
            word = word[width:]
        if not current:
            current = word
        elif len(current) + 1 + len(word) <= width:
            current = f"{current} {word}"
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def _split_block(block: Block, capacity: float = SLIDE_CAPACITY) -> list[Block]:
    """Split an oversized block into chunks that each fit on a fresh slide."""

    if block.kind == "code":
        max_lines = max(1, int(capacity / _CODE_LINE_COST))
        chunks: list[Block] = []
        for start in range(0, len(block.lines), max_lines):
            chunk_lines = list(block.lines[start : start + max_lines])
            chunks.append(Block("code", lines=chunk_lines))
        return chunks

    width = _chars_per_line(block)
    if block.kind == "label":
        max_lines = max(1, int(max(1.0, capacity - _LABEL_BASE_COST) / 1.0))
    elif block.kind == "quote":
        max_lines = max(1, int(capacity / _QUOTE_LINE_COST))
    else:
        max_lines = max(1, int(capacity))
    lines = _wrap_text(block.plain, width)
    chunks = []
    for start in range(0, len(lines), max_lines):
        chunk_text = " ".join(lines[start : start + max_lines]).strip()
        if not chunk_text and block.plain:
            chunk_text = block.plain[start : start + width]
        chunks.append(Block(block.kind, runs=[InlineRun(chunk_text)], level=block.level))
    return chunks or [block]


def _paginate(title: str, blocks: Sequence[Block]) -> list[Slide]:
    """Lay *blocks* out on slides of *title*, splitting on overflow."""

    if not blocks:
        return [Slide(title=title, blocks=[], kind="content")]

    pages: list[list[Block]] = []
    current: list[Block] = []
    remaining = SLIDE_CAPACITY

    def flush(carry: list[Block] | None = None) -> None:
        nonlocal current, remaining
        if current:
            pages.append(current)
        current = list(carry or [])
        remaining = SLIDE_CAPACITY - sum(block_cost(b) for b in current)

    index = 0
    total = len(blocks)
    while index < total:
        block = blocks[index]
        cost = block_cost(block)

        if cost > SLIDE_CAPACITY:
            if current:
                flush()
            for chunk in _split_block(block):
                chunk_cost = block_cost(chunk)
                if current and chunk_cost > remaining + 1e-9:
                    flush()
                current.append(chunk)
                remaining -= chunk_cost
                if remaining <= 1e-9:
                    flush()
            index += 1
            continue

        # A group label must not be left alone at the bottom of a slide: if the
        # label plus the first line of the following block cannot fit, move the
        # label to the next (continuation) slide together with that block.
        if block.kind == "label" and current:
            next_cost = 0.0
            if index + 1 < total:
                next_cost = min(block_cost(blocks[index + 1]), 1.0)
            if cost + next_cost > remaining + 1e-9:
                flush()

        if cost > remaining + 1e-9 and current:
            # Carry trailing labels to the continuation slide so they are not
            # orphaned at the bottom of the finished slide.
            carry: list[Block] = []
            while current and current[-1].kind == "label":
                carry.insert(0, current.pop())
            flush(carry)
            if cost > remaining + 1e-9 and current:
                # The carried labels fill the fresh slide; start another one.
                flush()

        current.append(block)
        remaining -= cost
        index += 1

    if current:
        flush()

    slides: list[Slide] = []
    for page_index, page_blocks in enumerate(pages):
        slide_title = title if page_index == 0 else f"{title} (continued)"
        slides.append(Slide(title=slide_title, blocks=list(page_blocks), kind="content"))
    return slides


def build_odp_slides(document: Document) -> list[Slide]:
    """Map *document* (markdown + optional title) to slides per the spec."""

    source = document.source or ""
    if len(source) > MAX_MARKDOWN_CHARS:
        raise ExportTooLargeError(
            f"Markdown document is too large for ODP export "
            f"({len(source)} characters; limit is {MAX_MARKDOWN_CHARS}).",
            format="odp",
        )
    title = (document.title or "").strip()
    sections, leading = _markdown_to_sections(source)

    slides: list[Slide] = []
    title_slide_emitted = bool(title)
    if title_slide_emitted:
        slides.append(Slide(title=title, blocks=[], kind="title"))

    if leading:
        if sections:
            implicit_title = "Overview"
        else:
            implicit_title = "Overview" if title_slide_emitted else "Slide 1"
        slides.extend(_paginate(implicit_title, leading))

    for section in sections:
        slides.extend(_paginate(section.title, section.blocks))
        if len(slides) > MAX_SLIDES:
            raise ExportTooLargeError(
                f"ODP export produced more than {MAX_SLIDES} slides; "
                "split the document before exporting.",
                format="odp",
            )

    if not slides:
        raise EmptyDocumentError(
            "Cannot export an empty document: add a title or some markdown content.",
            format="odp",
        )
    if len(slides) > MAX_SLIDES:
        raise ExportTooLargeError(
            f"ODP export produced more than {MAX_SLIDES} slides; "
            "split the document before exporting.",
            format="odp",
        )
    return slides


# ---------------------------------------------------------------------------
# ODF rendering
# ---------------------------------------------------------------------------


def _insert_para_style(
    doc: OdfDocument,
    name: str,
    *,
    size: str = "18pt",
    color: str = _COLOR_TEXT,
    bold: bool = False,
    italic: bool = False,
    font: str = _FONT,
    margin_bottom: str = "0.15cm",
    margin_top: str = "0cm",
    margin_left: str = "0cm",
    line_height: str = "115%",
) -> None:
    style = Style("paragraph", name=name)
    style.set_properties(
        area="paragraph",
        **{
            "fo:margin-bottom": margin_bottom,
            "fo:margin-top": margin_top,
            "fo:margin-left": margin_left,
            "fo:line-height": line_height,
        },
    )
    text_props = {
        "fo:font-size": size,
        "fo:color": color,
        "style:font-name": font,
        "fo:font-family": font,
    }
    if bold:
        text_props["fo:font-weight"] = "bold"
    if italic:
        text_props["fo:font-style"] = "italic"
    style.set_properties(area="text", **text_props)
    doc.insert_style(style, automatic=True)


def _insert_text_style(doc: OdfDocument, name: str, **props: str) -> None:
    style = Style("text", name=name)
    style.set_properties(area="text", **props)
    doc.insert_style(style, automatic=True)


def _insert_graphic_style(doc: OdfDocument, name: str, **props: str) -> None:
    style = Style("graphic", name=name)
    style.set_properties(area="graphic", **props)
    doc.insert_style(style, automatic=True)


def _install_theme(doc: OdfDocument) -> None:
    """Install the 16:9 page layout, master page and text/graphic styles."""

    # Font declarations (styles.xml).  DejaVu Sans is already declared by the
    # odfdo template; only the monospace face needs adding.
    mono_face = Style(
        "font-face",
        font_name=_MONO_FONT,
        font_family=_MONO_FONT,
        font_family_generic="modern",
        font_pitch="fixed",
    )
    doc.insert_style(mono_face)

    layout = Style("page-layout", name="PlantPadPageLayout")
    layout.set_properties(
        area="page-layout",
        **{
            "fo:page-width": "33.867cm",
            "fo:page-height": "19.05cm",
            "fo:margin-top": "0cm",
            "fo:margin-bottom": "0cm",
            "fo:margin-left": "0cm",
            "fo:margin-right": "0cm",
            "style:print-orientation": "landscape",
        },
    )
    doc.insert_style(layout)

    master = Style("master-page", name="PlantPadMaster", page_layout="PlantPadPageLayout")
    doc.insert_style(master)

    # Paragraph styles (automatic styles in content.xml; see module docstring).
    _insert_para_style(
        doc, "PP-Title", size="28pt", bold=True, margin_bottom="0.2cm", line_height="105%"
    )
    _insert_para_style(
        doc, "PP-TitleLong", size="22pt", bold=True, margin_bottom="0.2cm", line_height="105%"
    )
    _insert_para_style(
        doc, "PP-TitleSlide", size="36pt", bold=True, margin_bottom="0.4cm", line_height="110%"
    )
    _insert_para_style(
        doc, "PP-GroupLabel", size="20pt", bold=True, margin_top="0.3cm", margin_bottom="0.15cm"
    )
    _insert_para_style(
        doc, "PP-GroupLabel2", size="18pt", bold=True, margin_top="0.25cm", margin_bottom="0.12cm"
    )
    _insert_para_style(doc, "PP-Numbered", size="18pt", margin_left="0.9cm")
    _insert_para_style(doc, "PP-Numbered2", size="16pt", margin_left="1.5cm")
    _insert_para_style(doc, "PP-Numbered3", size="14pt", margin_left="2.1cm")
    _insert_para_style(
        doc, "PP-Quote", size="17pt", italic=True, color=_COLOR_MUTED, margin_left="0.8cm"
    )
    _insert_para_style(
        doc,
        "PP-Code",
        size="10.5pt",
        font=_MONO_FONT,
        color=_COLOR_CODE,
        margin_bottom="0cm",
        line_height="110%",
    )

    # Bullet list style with three levels.
    list_style = Style("list", name="PP-List")
    for level, bullet, size, space_before, min_label in (
        (1, "•", "18pt", "0.75cm", "0.55cm"),
        (2, "–", "16pt", "1.35cm", "0.5cm"),
        (3, "·", "14pt", "1.95cm", "0.45cm"),
    ):
        level_style = list_style.set_level_style(level=level, bullet_char=bullet)
        if level_style is not None:
            level_style.set_properties(
                area="list-level",
                **{"text:space-before": space_before, "text:min-label-width": min_label},
            )
            level_style.set_properties(
                area="text",
                **{
                    "fo:font-size": size,
                    "fo:color": _COLOR_TEXT,
                    "style:font-name": _FONT,
                    "fo:font-family": _FONT,
                },
            )
    doc.insert_style(list_style, automatic=True)

    # Inline text styles.
    _insert_text_style(doc, "PP-Bold", **{"fo:font-weight": "bold"})
    _insert_text_style(doc, "PP-Italic", **{"fo:font-style": "italic"})
    _insert_text_style(
        doc,
        "PP-CodeInline",
        **{
            "style:font-name": _MONO_FONT,
            "fo:font-family": _MONO_FONT,
            "fo:background-color": _COLOR_CODE_BG,
            "fo:font-size": "90%",
        },
    )
    _insert_text_style(
        doc,
        "PP-Link",
        **{
            "fo:color": _COLOR_ACCENT,
            "style:text-underline-style": "solid",
            "style:text-underline-type": "single",
        },
    )
    _insert_text_style(doc, "PP-Strike", **{"style:text-line-through-style": "solid"})

    # Graphic styles for frames and the accent bar.
    _insert_graphic_style(
        doc,
        "PP-TitleFrame",
        **{
            "draw:stroke": "none",
            "draw:fill": "none",
            "draw:auto-grow-height": "true",
            "draw:auto-grow-width": "false",
            "draw:textarea-vertical-align": "top",
        },
    )
    _insert_graphic_style(
        doc,
        "PP-BodyFrame",
        **{
            "draw:stroke": "none",
            "draw:fill": "none",
            "draw:auto-grow-height": "true",
            "draw:textarea-vertical-align": "top",
        },
    )
    _insert_graphic_style(
        doc,
        "PP-Accent",
        **{
            "draw:stroke": "none",
            "draw:fill": "solid",
            "draw:fill-color": _COLOR_ACCENT,
        },
    )


def _inline_element(run: InlineRun):
    """Build the odfdo element (or plain string) for one inline run."""

    wrappers: list[tuple[str, str]] = []
    if run.href:
        wrappers.append(("link", "PP-Link"))
    if run.strike:
        wrappers.append(("span", "PP-Strike"))
    if run.bold:
        wrappers.append(("span", "PP-Bold"))
    if run.italic:
        wrappers.append(("span", "PP-Italic"))
    if run.code:
        wrappers.append(("span", "PP-CodeInline"))
    if not wrappers:
        return run.text

    element = None
    for kind, style_name in reversed(wrappers):
        if kind == "link":
            wrapper = Link(url=run.href or "", style=style_name)
        else:
            wrapper = Span(style=style_name)
        if element is None:
            wrapper.append(run.text)
        else:
            wrapper.append(element)
        element = wrapper
    return element


def _paragraph(runs: Sequence[InlineRun], style: str | None = None) -> Paragraph:
    paragraph = Paragraph(style=style)
    for run in runs:
        element = _inline_element(run)
        if isinstance(element, str):
            if element:
                paragraph.append(element)
        else:
            paragraph.append(element)
    return paragraph


def _build_bullet_list(blocks: Sequence[Block]) -> List:
    """Build a nested ODF ``text:list`` from contiguous bullet blocks."""

    root = List(style="PP-List")
    stack: list[List] = [root]
    last_item: dict[int, ListItem] = {}

    for block in blocks:
        level = min(max(block.level, 0), MAX_BULLET_LEVEL)
        while len(stack) - 1 > level:
            stack.pop()
        while len(stack) - 1 < level:
            parent_level = len(stack) - 1
            parent_item = last_item.get(parent_level)
            if parent_item is None:
                level = parent_level
                break
            child_list = List(style="PP-List")
            parent_item.append(child_list)
            stack.append(child_list)
        current_list = stack[-1]
        item = ListItem()
        item.append(_paragraph(block.runs))
        current_list.append(item)
        last_item[level] = item
        for deeper in [key for key in last_item if key > level]:
            del last_item[deeper]
    return root


def _numbered_style(level: int) -> str:
    return {0: "PP-Numbered", 1: "PP-Numbered2"}.get(level, "PP-Numbered3")


def _render_body(blocks: Sequence[Block]) -> list:
    elements: list = []
    index = 0
    total = len(blocks)
    while index < total:
        block = blocks[index]
        if block.kind == "bullet":
            end = index
            while end < total and blocks[end].kind == "bullet":
                end += 1
            elements.append(_build_bullet_list(blocks[index:end]))
            index = end
            continue
        if block.kind == "label":
            style = "PP-GroupLabel" if block.level == 0 else "PP-GroupLabel2"
            elements.append(_paragraph(block.runs, style=style))
        elif block.kind == "numbered":
            elements.append(_paragraph(block.runs, style=_numbered_style(block.level)))
        elif block.kind == "quote":
            elements.append(_paragraph(block.runs, style="PP-Quote"))
        elif block.kind == "code":
            for line in block.lines:
                elements.append(Paragraph(line if line else " ", style="PP-Code"))
        index += 1
    return elements


def _build_page(slide: Slide, number: int) -> DrawPage:
    page = DrawPage(name=f"Slide {number}", master_page="PlantPadMaster")

    if slide.kind == "title":
        page.append(
            RectangleShape(
                style="PP-Accent",
                position=("1.8cm", "9.6cm"),
                size=("3.5cm", "0.18cm"),
            )
        )
        page.append(
            Frame.text_frame(
                Paragraph(slide.title, style="PP-TitleSlide"),
                style="PP-TitleFrame",
                position=("1.8cm", "5.0cm"),
                size=("30.267cm", "4.0cm"),
                presentation_class="title",
            )
        )
        return page

    page.append(
        RectangleShape(
            style="PP-Accent",
            position=("1.5cm", "2.95cm"),
            size=("2.8cm", "0.14cm"),
        )
    )
    title_style = "PP-TitleLong" if len(slide.title) > LONG_TITLE_CHARS else "PP-Title"
    page.append(
        Frame.text_frame(
            Paragraph(slide.title, style=title_style),
            style="PP-TitleFrame",
            position=("1.5cm", "0.8cm"),
            size=("30.867cm", "2.0cm"),
            presentation_class="title",
        )
    )
    body = _render_body(slide.blocks)
    if body:
        page.append(
            Frame.text_frame(
                body,
                style="PP-BodyFrame",
                position=("1.5cm", "3.5cm"),
                size=("30.867cm", "14.6cm"),
                presentation_class="outline",
            )
        )
    return page


def _render_deck(slides: Sequence[Slide], document_title: str | None) -> bytes:
    doc = OdfDocument.new("presentation")

    # Remove the sample page shipped in odfdo's template; keep presentation:settings.
    for child in list(doc.body.children):
        if child.tag == "draw:page":
            child.delete()

    _install_theme(doc)

    for index, slide in enumerate(slides, start=1):
        page = _build_page(slide, index)
        doc.body.insert(page, position=index - 1)

    meta_title = (document_title or "").strip() or (slides[0].title if slides else "") or "Presentation"
    try:
        doc.meta.title = meta_title
        doc.meta.set_generator("PlantPad ODP export (odfdo 3.28.0)")
    except Exception:  # pragma: no cover - metadata is best effort
        pass

    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def export_odp(document: Document, context: ExportContext) -> bytes:
    """Render *document* to a complete ``.odp`` package and return its bytes."""

    slides = build_odp_slides(document)
    title = document.title or first_heading(document.source or "")
    try:
        return _render_deck(slides, title)
    except DocumentExportError:
        raise
    except Exception as exc:  # pragma: no cover - defensive conversion
        raise DocumentExportError(
            f"ODP export failed: {exc}", format="odp"
        ) from exc
