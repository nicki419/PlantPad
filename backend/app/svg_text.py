"""Keep painted labels inside the width PlantUML reserved for them.

PlantUML wraps every label in a ``<text>`` with ``textLength``/``lengthAdjust="spacing"``,
which a browser honours for the in-app preview. CairoSVG (the PDF/PNG backend) ignores
both attributes, so whenever cairo's advance widths are wider than the Java/AWT widths
PlantUML measured, the painted label runs past its box and over its neighbours.

This module rewrites the SVG immediately before it is rasterised:

* a label that is only a little too wide is letter-spaced down to its reserved width,
  which is exactly what ``lengthAdjust="spacing"`` does in a browser;
* a label that is much too wide is wrapped onto extra lines *when the surrounding shape
  has vertical room for them* (PlantUML sizes shapes for a single line, so this is the
  exception, e.g. fixed-size shapes), and truncated with an ellipsis otherwise;
* every rewritten label is clipped to the box it was reserved, so even a later metric
  surprise cannot paint ink outside its shape.

Labels that already fit are left untouched, and the whole pass is a no-op unless at
least one label needs adjusting, which is the normal case after font alignment
(``app.fonts``).
"""

from __future__ import annotations

import logging
import threading
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from functools import lru_cache
from typing import overload

import cairocffi as cairo

logger = logging.getLogger(__name__)

SVG_NS = 'http://www.w3.org/2000/svg'
XLINK_NS = 'http://www.w3.org/1999/xlink'

#: Largest negative letter-spacing we apply before preferring a wrap/ellipsis, in em.
MAX_SQUEEZE_EM = 0.12
#: Distance between wrapped baselines, in em. PlantUML's own row rhythm is 1.164.
LINE_HEIGHT_EM = 1.2
#: Kept as 1 char so truncation is visible and measurable.
ELLIPSIS = '\u2026'
#: Marker so a second pass over the same SVG does not re-fit what we already fitted.
FITTED_ATTR = 'data-plantpad-fitted'

_TEXT_TAGS = ('text', 'tspan')
_SHAPE_TAGS = ('rect', 'ellipse', 'polygon')
_FONT_STYLE_VALUES = {
    'italic': cairo.FONT_SLANT_ITALIC,
    'oblique': cairo.FONT_SLANT_OBLIQUE,
}
_FONT_WEIGHT_VALUES = {
    'bold': cairo.FONT_WEIGHT_BOLD,
    'bolder': cairo.FONT_WEIGHT_BOLD,
    'lighter': cairo.FONT_WEIGHT_NORMAL,
}

_metrics_lock = threading.Lock()
_metrics_surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, 1, 1)
_metrics_context = cairo.Context(_metrics_surface)
# Hinted raster metrics round each advance to whole pixels and drift ~1% wide over a
# long label. Java/AWT (what PlantUML sizes with) and cairo's vector PDF backend both use
# unhinted advances, so measure unhinted too.
_metrics_font_options = cairo.FontOptions()
_metrics_font_options.set_hint_metrics(cairo.HINT_METRICS_OFF)
_metrics_font_options.set_hint_style(cairo.HINT_STYLE_NONE)
_metrics_context.set_font_options(_metrics_font_options)


def _local(tag: str) -> str:
    return tag.rsplit('}', 1)[-1]


def _select_face(context: cairo.Context, family: str, weight: str, style: str, size: float) -> None:
    """Select the same toy font face CairoSVG selects for this label."""
    # CairoSVG takes the first family of the list and strips quotes.
    name = (family or 'sans-serif').split(',')[0].strip('"\' ')
    slant = _FONT_STYLE_VALUES.get((style or '').strip().lower(), cairo.FONT_SLANT_NORMAL)
    weight_name = (weight or '').strip().lower()
    if weight_name.isdigit() and int(weight_name) >= 550:
        weight_name = 'bold'
    face_weight = _FONT_WEIGHT_VALUES.get(weight_name, cairo.FONT_WEIGHT_NORMAL)
    context.select_font_face(name, slant, face_weight)
    context.set_font_size(size)


def _advance_uncached(family: str, weight: str, style: str, size: float, text: str) -> float:
    with _metrics_lock:
        _select_face(_metrics_context, family, weight, style, size)
        # CairoSVG paints one glyph at a time and advances by each glyph's own advance,
        # so summing per-character advances is the width actually painted (no kerning).
        return sum(_metrics_context.text_extents(char)[4] for char in text)


@lru_cache(maxsize=8192)
def _advance(family: str, weight: str, style: str, size: float, text: str) -> float:
    return _advance_uncached(family, weight, style, size, text)


def painted_width(text: str, *, family: str = 'sans-serif', size: float = 14,
                  weight: str = 'normal', style: str = 'normal') -> float:
    """Width in user units that CairoSVG paints for ``text`` (sum of glyph advances)."""
    return _advance(family, weight, style, size, text)


def vertical_metrics(family: str, weight: str, style: str, size: float) -> tuple[float, float]:
    """Ascent and descent cairo uses for this face at ``size``, in user units."""
    with _metrics_lock:
        _select_face(_metrics_context, family, weight, style, size)
        ascent, descent, _, _, _ = _metrics_context.font_extents()
    return ascent, descent


def _style_properties(element: ET.Element) -> dict[str, str]:
    raw = element.get('style')
    if not raw:
        return {}
    props: dict[str, str] = {}
    for chunk in raw.split(';'):
        key, sep, value = chunk.partition(':')
        if sep:
            props[key.strip()] = value.strip()
    return props


def _inherited(element: ET.Element | None, parents: dict, name: str) -> str | None:
    node = element
    while node is not None:
        value = node.get(name)
        if value is not None:
            return value
        value = _style_properties(node).get(name)
        if value is not None:
            return value
        node = parents.get(node)
    return None


@dataclass
class _Label:
    element: ET.Element
    text: str
    x: float
    y: float
    allowed: float
    size: float
    family: str
    weight: str
    style: str
    anchor: str
    ascent: float
    descent: float

    @property
    def left(self) -> float:
        if self.anchor == 'middle':
            return self.x - self.allowed / 2
        if self.anchor == 'end':
            return self.x - self.allowed
        return self.x

    @property
    def line_height(self) -> float:
        return self.size * LINE_HEIGHT_EM


@dataclass
class _Fit:
    kind: str                    # 'spacing' | 'wrap' | 'ellipsis'
    lines: list[str]
    letter_spacing: float = 0.0


def _ellipsize(text: str, allowed: float, measure) -> str:
    """Longest prefix of ``text`` plus an ellipsis that fits ``allowed``."""
    if measure(ELLIPSIS) > allowed:
        return ''
    low, high = 0, len(text)
    best = ELLIPSIS
    while low <= high:
        mid = (low + high) // 2
        candidate = text[:mid].rstrip() + ELLIPSIS
        if measure(candidate) <= allowed:
            best = candidate
            low = mid + 1
        else:
            high = mid - 1
    # Prefer ending on a word boundary when that keeps at least 85% of the available
    # width: a clean break reads better than a two-letter stub before the ellipsis.
    prefix = best[:-1]
    cut = prefix.rfind(' ')
    if cut > 0:
        on_boundary = prefix[:cut].rstrip() + ELLIPSIS
        if measure(on_boundary) >= allowed * 0.85:
            best = on_boundary
    return best


def _wrap(text: str, allowed: float, measure, max_lines: int) -> list[str] | None:
    """Greedy word wrap; folds any remainder into an ellipsis on the last line."""
    words = text.split()
    if len(words) < 2 or max_lines < 2:
        return None
    lines: list[str] = []
    remaining = words
    while remaining and len(lines) < max_lines:
        line = ''
        while remaining:
            candidate = f'{line} {remaining[0]}' if line else remaining[0]
            if measure(candidate) <= allowed:
                line = candidate
                remaining = remaining[1:]
            else:
                break
        if not line:
            # A single word is wider than the box: wrapping cannot help.
            return None
        lines.append(line)
    if remaining:
        lines[-1] = _ellipsize(' '.join([lines[-1], *remaining]), allowed, measure)
    return lines if len(lines) > 1 else None


def _page_width(root: ET.Element) -> float:
    view_box = (root.get('viewBox') or '').split()
    if len(view_box) == 4:
        try:
            return float(view_box[2])
        except ValueError:
            pass
    width = (root.get('width') or '').rstrip('px')
    try:
        return float(width)
    except ValueError:
        return 0.0


def _shape_boxes(root: ET.Element) -> list[tuple[float, float, float, float]]:
    """Bounding boxes of the shapes that can own a label (page background excluded)."""
    page_width = _page_width(root)
    boxes: list[tuple[float, float, float, float]] = []
    for element in root.iter():
        tag = _local(element.tag)
        if tag not in _SHAPE_TAGS:
            continue
        try:
            if tag == 'rect':
                x = float(element.get('x') or 0)
                y = float(element.get('y') or 0)
                width = float(element.get('width') or 0)
                height = float(element.get('height') or 0)
                box = (x, y, x + width, y + height)
            elif tag == 'ellipse':
                cx = float(element.get('cx') or 0)
                cy = float(element.get('cy') or 0)
                rx = float(element.get('rx') or 0)
                ry = float(element.get('ry') or 0)
                box = (cx - rx, cy - ry, cx + rx, cy + ry)
            else:
                numbers = [float(value) for value in
                           (element.get('points') or '').replace(',', ' ').split()]
                if len(numbers) < 4:
                    continue
                box = (min(numbers[0::2]), min(numbers[1::2]),
                       max(numbers[0::2]), max(numbers[1::2]))
        except ValueError:
            continue
        width, height = box[2] - box[0], box[3] - box[1]
        # Skip the page background and tiny decorations (visibility icons, bullets).
        if width < 8 or height < 8 or (page_width and width >= page_width - 1):
            continue
        boxes.append(box)
    return boxes


def _collect_labels(root: ET.Element, parents: dict) -> list[_Label]:
    labels: list[_Label] = []
    for element in root.iter():
        if _local(element.tag) != 'text':
            continue
        if len(element):                       # <tspan> children: not safe to re-flow
            continue
        if element.get(FITTED_ATTR):           # already handled in an earlier pass
            continue
        raw_allowed = element.get('textLength')
        text = element.text or ''
        if not raw_allowed or not text.strip():
            continue
        try:
            allowed = float(raw_allowed)
            x = float(element.get('x') or 0)
            y = float(element.get('y') or 0)
            size = float(_inherited(element, parents, 'font-size') or 16)
        except ValueError:
            continue
        if allowed <= 0 or size <= 0:
            continue
        family = _inherited(element, parents, 'font-family') or 'sans-serif'
        weight = _inherited(element, parents, 'font-weight') or 'normal'
        style = _inherited(element, parents, 'font-style') or 'normal'
        anchor = (_inherited(element, parents, 'text-anchor') or 'start').strip()
        ascent, descent = vertical_metrics(family, weight, style, size)
        labels.append(_Label(
            element=element, text=text, x=x, y=y, allowed=allowed, size=size,
            family=family, weight=weight, style=style, anchor=anchor,
            ascent=ascent, descent=descent,
        ))
    return labels


def _extra_lines(label: _Label, labels: list[_Label],
                 shapes: list[tuple[float, float, float, float]]) -> int:
    """How many additional basal lines fit under this label without colliding."""
    probe = (label.x, label.y - 0.35 * label.size)
    containers = [box for box in shapes
                  if box[0] <= probe[0] <= box[2] and box[1] <= probe[1] <= box[3]]
    if not containers:
        return 0
    left, top, right, bottom = min(containers,
                                   key=lambda box: (box[2] - box[0]) * (box[3] - box[1]))
    # Nearest label below inside the same shape limits the room we can borrow.
    below = [other.y for other in labels
             if other is not label and other.y > label.y + 0.5
             and left <= other.x <= right and top <= other.y - 0.35 * other.size <= bottom]
    room = bottom - 3.0 - (label.y + label.descent)
    if below:
        room = min(room, min(below) - label.ascent - label.descent - 1.0 - label.y)
    if room < label.line_height:
        return 0
    return int(room // label.line_height)


def _fit(label: _Label, labels: list[_Label],
         shapes: list[tuple[float, float, float, float]]) -> _Fit | None:
    measure = lambda value: _advance(label.family, label.weight, label.style,  # noqa: E731
                                     label.size, value)
    natural = measure(label.text)
    if natural <= label.allowed + 0.05:
        return None

    gaps = max(len(label.text) - 1, 1)
    spacing = (label.allowed - natural) / gaps
    if spacing >= -MAX_SQUEEZE_EM * label.size:
        return _Fit(kind='spacing', lines=[label.text], letter_spacing=spacing)

    room = _extra_lines(label, labels, shapes)
    if room:
        wrapped = _wrap(label.text, label.allowed, measure, max_lines=room + 1)
        if wrapped:
            return _Fit(kind='wrap', lines=wrapped)

    return _Fit(kind='ellipsis', lines=[_ellipsize(label.text, label.allowed, measure)])


def _add_clip(defs: ET.Element, label: _Label, lines: int, counter: list[int]) -> str:
    counter[0] += 1
    clip_id = f'plantpad-text-clip-{counter[0]}'
    clip = ET.SubElement(defs, f'{{{SVG_NS}}}clipPath', {'id': clip_id})
    top = label.y - label.ascent - 2.0
    height = (lines - 1) * label.line_height + label.ascent + label.descent + 4.0
    ET.SubElement(clip, f'{{{SVG_NS}}}rect', {
        'x': f'{label.left - 0.5:.4f}',
        'y': f'{top:.4f}',
        'width': f'{label.allowed + 1.0:.4f}',
        'height': f'{height:.4f}',
    })
    return clip_id


def _apply(label: _Label, fit: _Fit, defs: ET.Element, parents: dict,
           counter: list[int]) -> None:
    element = label.element
    parent = parents.get(element)
    clip_id = _add_clip(defs, label, len(fit.lines), counter)

    if fit.kind == 'wrap' and parent is not None:
        index = list(parent).index(element)
        parent.remove(element)
        for offset, line in enumerate(fit.lines):
            clone = ET.Element(element.tag, dict(element.attrib))
            clone.attrib.pop('textLength', None)
            clone.attrib.pop('letter-spacing', None)
            clone.set('y', f'{label.y + offset * label.line_height:.4f}')
            clone.set('clip-path', f'url(#{clip_id})')
            clone.set(FITTED_ATTR, fit.kind)
            clone.text = line
            parent.insert(index + offset, clone)
        return

    element.attrib.pop('textLength', None)
    element.set(FITTED_ATTR, fit.kind)
    element.set('clip-path', f'url(#{clip_id})')
    if fit.kind == 'spacing':
        element.set('letter-spacing', f'{fit.letter_spacing:.4f}')
    else:
        element.attrib.pop('letter-spacing', None)
        element.text = fit.lines[0]


@overload
def contain_text(svg: bytes) -> bytes: ...


@overload
def contain_text(svg: str) -> str: ...


def contain_text(svg: bytes | str) -> bytes | str:
    """Rewrite ``svg`` so every label is painted inside its reserved width.

    Returns the input object unchanged when nothing needs adjusting (same type in, same
    type out), so callers can use it as a pass-through.
    """
    raw = svg.encode('utf-8') if isinstance(svg, str) else svg
    if b'<!DOCTYPE' in raw:
        # PlantUML never emits a doctype; refusing one keeps entity expansion out of the
        # parse step.
        logger.warning('contain_text: refusing SVG with a doctype, leaving it untouched')
        return svg
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        logger.warning('contain_text: unparseable SVG, leaving it untouched')
        return svg
    if _local(root.tag) != 'svg':
        return svg

    parents = {child: parent for parent in root.iter() for child in parent}
    labels = _collect_labels(root, parents)
    if not labels:
        return svg
    shapes = _shape_boxes(root)
    fits = [(label, fit) for label in labels
            if (fit := _fit(label, labels, shapes)) is not None]
    if not fits:
        return svg

    defs = next((child for child in root if _local(child.tag) == 'defs'), None)
    if defs is None:
        defs = ET.Element(f'{{{SVG_NS}}}defs')
        root.insert(0, defs)

    counter = [0]
    for label, fit in fits:
        _apply(label, fit, defs, parents, counter)

    ET.register_namespace('', SVG_NS)
    ET.register_namespace('xlink', XLINK_NS)
    rewritten = ET.tostring(root, encoding='utf-8', xml_declaration=True)
    logger.info(
        'contain_text: fitted %d label(s) (%s)', len(fits),
        ', '.join(sorted({fit.kind for _, fit in fits})),
    )
    return rewritten.decode('utf-8') if isinstance(svg, str) else rewritten
