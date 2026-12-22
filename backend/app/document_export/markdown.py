"""Shared markdown parsing/rendering helpers for document export.

There is no rendered-document model elsewhere in PlantPad at the moment: ``.md``
files are stored, edited and downloaded as plain text.  All document exporters
therefore start from the same markdown source string and share one parser so
that PDF, DOCX and ODP output agree on what a heading, list, table or code block
is.

Intermediate representations
----------------------------
The canonical intermediate representation is the ``markdown-it-py`` **token
stream** returned by :func:`parse_markdown`: a flat ``list[Token]`` where block
tokens (``heading_open``/``inline``/``heading_close``, ``bullet_list_open``,
``table_open``, ``fence``, ...) carry nested inline tokens in ``Token.children``.
Structure-aware exporters (DOCX, ODP) walk that token list.

Exporters that paint HTML (PDF through WeasyPrint) can instead call
:func:`render_markdown_html`, which serialises the exact same parser
configuration to HTML.  Raw HTML in the source is disabled (``html=False``), so
untrusted markdown cannot inject tags or scripts into the export.
"""

from __future__ import annotations

from markdown_it import MarkdownIt
from markdown_it.token import Token

#: CommonMark plus the two GFM constructs users expect in documents: tables and
#: strikethrough.  Linkify is intentionally off: it would add linkify-it-py as a
#: dependency and rewrite plain text unexpectedly.
_PARSER_PRESET = "commonmark"
_PARSER_OPTIONS = {"html": False, "linkify": False, "typographer": False}
_ENABLED_RULES = ("table", "strikethrough")


def _build_parser() -> MarkdownIt:
    parser = MarkdownIt(_PARSER_PRESET, _PARSER_OPTIONS)
    for rule in _ENABLED_RULES:
        parser.enable(rule)
    return parser


_PARSER = _build_parser()


def parse_markdown(source: str) -> list[Token]:
    """Parse markdown *source* into the shared token-stream IR.

    An empty or whitespace-only document returns an empty list.
    """

    if not isinstance(source, str):
        raise TypeError("markdown source must be a string")
    return _PARSER.parse(source)


def render_markdown_html(source: str) -> str:
    """Render markdown *source* to an HTML fragment using the shared parser."""

    if not isinstance(source, str):
        raise TypeError("markdown source must be a string")
    return _PARSER.render(source)


def first_heading(source: str) -> str | None:
    """Return the plain text of the first markdown heading, if any.

    Used as the fallback document title / export filename when the caller did
    not supply one.  Inline markup is stripped (``# **Hi** *there*`` -> ``Hi
    there``).
    """

    if not isinstance(source, str):
        return None
    tokens = parse_markdown(source)
    for index, token in enumerate(tokens):
        if token.type != "heading_open":
            continue
        inline = tokens[index + 1] if index + 1 < len(tokens) else None
        if inline is None or inline.type != "inline":
            continue
        text = _inline_plain_text(inline)
        if text:
            return text
    return None


def _inline_plain_text(inline: Token) -> str:
    parts: list[str] = []
    for child in inline.children or []:
        if child.type in {"text", "code_inline"}:
            parts.append(child.content)
        elif child.type in {"softbreak", "hardbreak"}:
            parts.append(" ")
    return " ".join("".join(parts).split())
