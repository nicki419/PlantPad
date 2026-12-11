"""Paint an SVG onto a PDF page at 72 DPI: 1 SVG px equals 1 PDF pt."""

from __future__ import annotations

import io
import math
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import cairocffi as cairo
from cairosvg.parser import Tree
from cairosvg.surface import PDFSurface

from .svg_text import SVG_NS

_NUMBER = r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?'
_LENGTH_RE = re.compile(rf'({_NUMBER})(px|pt|pc|in|cm|mm|%)?')
_VIEWBOX_SEPARATOR = r'(?:\s*,\s*|\s+)'
_VIEWBOX_RE = re.compile(_VIEWBOX_SEPARATOR.join([rf'({_NUMBER})'] * 4))
_POINTS_PER_UNIT = {
    'px': 1, 'pt': 1, 'pc': 12, 'in': 72, 'cm': 72 / 2.54, 'mm': 72 / 25.4,
}


@dataclass(frozen=True)
class DiagramSize:
    width: float  # points
    height: float  # points


class SvgPdfError(ValueError):
    """The SVG cannot be sized or converted to PDF."""


class _SvgTreeBuilder(ET.TreeBuilder):
    def doctype(self, name: str, pubid: str | None, system: str | None) -> None:
        raise SvgPdfError('SVG must not contain a DOCTYPE declaration')


def _length_in_points(value: str) -> float | None:
    match = _LENGTH_RE.fullmatch(value.strip())
    if match is None or match[2] == '%':
        return None
    points = float(match[1]) * _POINTS_PER_UNIT[match[2] or 'px']
    return points if math.isfinite(points) and points > 0 else None


def intrinsic_size(svg: bytes) -> DiagramSize:
    try:
        root = ET.fromstring(svg, parser=ET.XMLParser(target=_SvgTreeBuilder()))
    except SvgPdfError:
        raise
    except (ET.ParseError, LookupError, ValueError) as exc:
        raise SvgPdfError(f'Malformed SVG XML: {exc}') from exc
    if root.tag not in {'svg', f'{{{SVG_NS}}}svg'}:
        raise SvgPdfError('XML root element is not SVG')

    width = _length_in_points(root.get('width', ''))
    height = _length_in_points(root.get('height', ''))
    if width is not None and height is not None:
        return DiagramSize(width, height)

    viewbox = _VIEWBOX_RE.fullmatch(root.get('viewBox', '').strip())
    if viewbox is not None:
        min_x, min_y, width, height = map(float, viewbox.groups())
        if all(map(math.isfinite, (min_x, min_y, width, height))) and width > 0 and height > 0:
            return DiagramSize(width, height)
    raise SvgPdfError('SVG has no intrinsic size')


def svg_to_pdf(svg: bytes) -> tuple[bytes, DiagramSize]:
    size = intrinsic_size(svg)
    try:
        tree = Tree(bytestring=svg, unsafe=False)
        # CairoSVG otherwise resolves a viewBox fallback per axis. Use the same
        # resolved pair for the page and the viewport, keeping the viewBox origin.
        tree['width'] = str(size.width)
        tree['height'] = str(size.height)
        out = io.BytesIO()
        surface = PDFSurface(tree, out, 72)
        surface.cairo.set_metadata(cairo.PDF_METADATA_CREATE_DATE, '')
        surface.cairo.set_metadata(cairo.PDF_METADATA_MOD_DATE, '')
        surface.finish()
        content = out.getvalue()
    except Exception as exc:
        raise SvgPdfError(f'SVG to PDF conversion failed: {exc}') from exc
    if not content:
        raise SvgPdfError('SVG to PDF conversion produced no output')
    return content, size
