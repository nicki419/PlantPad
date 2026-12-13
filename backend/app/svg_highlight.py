"""Keep PlantUML's creole text highlights in Cairo-painted exports.

CairoSVG cannot paint PlantUML's feFlood/feComposite highlight filter. Replace
that filter on text with a real background rectangle before painting. The colour
always comes from the feFlood itself, so the user's theme remains the single
source of truth for the palette; no colours are duplicated here.
"""

from __future__ import annotations

import logging
import math
import re
import xml.etree.ElementTree as ET
from typing import overload

from .svg_text import SVG_NS, XLINK_NS, _style_properties, painted_width, vertical_metrics

logger = logging.getLogger(__name__)

_LOCAL_URL = re.compile(r'''url\(\s*(['"]?)\s*#([^\s'"()]+)\s*\1\s*\)''', re.IGNORECASE)
_HIGHLIGHT_ATTR = 'data-plantpad-highlight'


def _filter_id(value: str) -> str | None:
    match = _LOCAL_URL.fullmatch(value.strip())
    return match[2] if match else None


def _flood(definition: ET.Element, ns: str) -> ET.Element | None:
    if len(definition) != 2:
        return None
    flood, composite = definition
    result = flood.get('result')
    if (flood.tag == ns + 'feFlood' and flood.get('flood-color') and result
            and composite.tag == ns + 'feComposite' and composite.get('operator') == 'over'
            and composite.get('in2') == result):
        return flood
    return None


def _inherited(element: ET.Element, parents: dict[ET.Element, ET.Element], name: str) -> str | None:
    node: ET.Element | None = element
    while node is not None:
        value = _style_properties(node).get(name, node.get(name))
        if value is not None and value != 'inherit':
            return value
        node = parents.get(node)
    return None


def _number(value: str | None) -> float:
    if value is None:
        raise ValueError('missing coordinate')
    number = float(value.strip().removesuffix('px'))
    if not math.isfinite(number):
        raise ValueError('non-finite geometry')
    return number


def _run_bounds(element: ET.Element, text: str, parents: dict[ET.Element, ET.Element]) -> tuple[float, ...]:
    x = _number(_inherited(element, parents, 'x'))
    y = _number(_inherited(element, parents, 'y'))
    size = _number(_inherited(element, parents, 'font-size') or '16')
    if size <= 0:
        raise ValueError('non-positive font size')
    family = _inherited(element, parents, 'font-family') or 'sans-serif'
    weight = _inherited(element, parents, 'font-weight') or 'normal'
    style = _inherited(element, parents, 'font-style') or 'normal'
    anchor = _inherited(element, parents, 'text-anchor') or 'start'
    spacing = _inherited(element, parents, 'letter-spacing') or 'normal'
    width = painted_width(text, family=family, size=size, weight=weight, style=style)
    if spacing != 'normal':
        width += _number(spacing) * max(len(text) - 1, 0)
    if anchor == 'middle':
        x -= width / 2
    elif anchor == 'end':
        x -= width
    ascent, descent = vertical_metrics(family, weight, style, size)
    return x, y - ascent, x + width, y + descent


def _geometry(element: ET.Element, parents: dict[ET.Element, ET.Element], ns: str) -> dict[str, str]:
    runs = list(element.iter())
    if any(run.tag != ns + 'tspan' for run in runs[1:]):
        raise ValueError('unsupported text child')
    if any(run.get('transform') is not None or 'transform' in _style_properties(run) for run in runs):
        raise ValueError('transformed text run')
    if _inherited(parents[element], parents, 'transform') is not None:
        raise ValueError('transformed ancestor')
    boxes = [_run_bounds(run, run.text, parents) for run in runs if run.text and run.text.strip()]
    boxes.extend(_run_bounds(parents[run], run.tail, parents)
                 for run in runs[1:] if run.tail and run.tail.strip())
    if not boxes or any(not math.isfinite(v) for box in boxes for v in box):
        raise ValueError('empty or non-finite text bounds')
    left, top = min(b[0] for b in boxes), min(b[1] for b in boxes)
    width, height = max(b[2] for b in boxes) - left, max(b[3] for b in boxes) - top
    if not (math.isfinite(width) and math.isfinite(height) and width > 0 and height > 0):
        raise ValueError('invalid text bounds')
    return {key: f'{value:.4f}' for key, value in zip(('x', 'y', 'width', 'height'), (left, top, width, height))}


def _drop_reference(element: ET.Element, filter_id: str) -> None:
    if _filter_id(element.get('filter', '')) == filter_id:
        del element.attrib['filter']
    style = element.get('style')
    if style is None:
        return
    kept = []
    for chunk in style.split(';'):
        key, _, value = chunk.partition(':')
        if key.strip() != 'filter' or _filter_id(value) != filter_id:
            kept.append(chunk)
    remaining = ';'.join(kept).strip()
    if remaining.strip(';').strip():
        element.set('style', remaining)
    else:
        del element.attrib['style']


def _rewrite(root: ET.Element, ns: str) -> bool:
    parents = {child: parent for parent in root.iter() for child in parent}
    definitions = {}
    for definition in root.iter(ns + 'filter'):
        filter_id = definition.get('id')
        flood = _flood(definition, ns)
        if filter_id and flood is not None:
            definitions[filter_id] = (definition, flood)
    if not definitions:
        return False

    baked: set[str] = set()
    for text in list(root.iter(ns + 'text')):
        value = _style_properties(text).get('filter', text.get('filter', ''))
        filter_id = _filter_id(value)
        if filter_id is None or filter_id not in definitions:
            continue
        try:
            attrs = _geometry(text, parents, ns)
        except (ValueError, OverflowError) as exc:
            logger.debug('bake_highlight_backgrounds: skipping %s: %s', filter_id, exc)
            continue
        _, flood = definitions[filter_id]
        attrs.update({'fill': flood.attrib['flood-color'], _HIGHLIGHT_ATTR: 'baked'})
        if 'flood-opacity' in flood.attrib:
            attrs['fill-opacity'] = flood.attrib['flood-opacity']
        parent = parents[text]
        parent.insert(list(parent).index(text), ET.Element(ns + 'rect', attrs))
        _drop_reference(text, filter_id)
        baked.add(filter_id)
    if not baked:
        return False

    # A skipped text, another element, or even an inline stylesheet may still use it.
    referenced: set[str] = set()
    for element in root.iter():
        for value in element.attrib.values():
            referenced.update(match[2] for match in _LOCAL_URL.finditer(value))
        if element.tag == ns + 'style' and element.text:
            referenced.update(match[2] for match in _LOCAL_URL.finditer(element.text))
        for key in ('href', f'{{{XLINK_NS}}}href'):
            href = element.get(key, '').strip()
            if href.startswith('#'):
                referenced.add(href[1:])
    for filter_id in baked - referenced:
        definition, _ = definitions[filter_id]
        parents[definition].remove(definition)
    return True


@overload
def bake_highlight_backgrounds(svg: bytes) -> bytes: ...


@overload
def bake_highlight_backgrounds(svg: str) -> str: ...


def bake_highlight_backgrounds(svg: bytes | str) -> bytes | str:
    """Bake supported highlight filters, returning the original object on a no-op."""
    try:
        raw = svg.encode('utf-8') if isinstance(svg, str) else svg
        # Check before parsing, including UTF-16/32 XML with interleaved NULs.
        if b'<!DOCTYPE' in raw.replace(b'\x00', b''):
            logger.warning('bake_highlight_backgrounds: refusing SVG with a doctype, leaving it untouched')
            return svg
        root = ET.fromstring(raw)
        ns = f'{{{SVG_NS}}}' if root.tag.startswith('{') else ''
        if root.tag != ns + 'svg' or not _rewrite(root, ns):
            return svg
        ET.register_namespace('', SVG_NS)
        ET.register_namespace('xlink', XLINK_NS)
        rewritten = ET.tostring(root, encoding='utf-8', xml_declaration=True)
        return rewritten.decode('utf-8') if isinstance(svg, str) else rewritten
    except ET.ParseError:
        logger.warning('bake_highlight_backgrounds: unparseable SVG, leaving it untouched')
    except Exception:
        logger.debug('bake_highlight_backgrounds: could not rewrite SVG, leaving it untouched', exc_info=True)
    return svg
