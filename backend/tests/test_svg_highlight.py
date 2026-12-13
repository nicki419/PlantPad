from pathlib import Path
from xml.etree import ElementTree as ET

import pytest

from app.svg_highlight import bake_highlight_backgrounds
from app.svg_text import painted_width, vertical_metrics


_FIXTURE = Path(__file__).parent / 'fixtures/svg_highlight/creole-back-mixed.svg'
_HIGHLIGHT = 'data-plantpad-highlight'
_FILTER = (
    '<filter id="hi"><feFlood flood-color="coral" flood-opacity=".4" result="bg"/>'
    '<feComposite in="SourceGraphic" in2="bg" operator="over"/></filter>'
)


def _box(rect):
    return tuple(float(rect.attrib[key]) for key in ('x', 'y', 'width', 'height'))


def test_plantuml_creole_backgrounds_are_baked_behind_their_runs():
    svg = _FIXTURE.read_bytes()
    source = ET.fromstring(svg)
    floods = {f.attrib['id']: flood.attrib['flood-color']
              for f in source.findall('.//{*}filter') for flood in f.findall('{*}feFlood')}
    filtered = {t.text: floods[t.attrib['filter'][5:-1]]
                for t in source.findall('.//{*}text[@filter]')}
    assert len(filtered) == 2

    baked = bake_highlight_backgrounds(svg)
    assert isinstance(baked, bytes)
    assert b'<text' in baked and b'filter="url(' not in baked
    root = ET.fromstring(baked)
    assert not root.findall('.//{*}filter')
    assert len(root.findall(f'.//{{*}}rect[@{_HIGHLIGHT}="baked"]')) == 2

    found = set()
    for parent in root.iter():
        children = list(parent)
        for index, text in enumerate(children):
            value = text.text
            if text.tag != '{http://www.w3.org/2000/svg}text' or value is None or value not in filtered:
                continue
            found.add(value)
            assert index > 0
            rect = children[index - 1]
            assert rect.tag == '{http://www.w3.org/2000/svg}rect'
            assert rect.get(_HIGHLIGHT) == 'baked'
            assert rect.get('fill') == filtered[value]
            assert 'fill-opacity' not in rect.attrib
            x, y = (float(text.attrib[key]) for key in ('x', 'y'))
            family, size = text.attrib['font-family'], float(text.attrib['font-size'])
            weight, style = text.get('font-weight', 'normal'), text.get('font-style', 'normal')
            width = painted_width(value, family=family, size=size, weight=weight, style=style)
            ascent, descent = vertical_metrics(family, weight, style, size)
            assert _box(rect) == pytest.approx((x, y - ascent, width, ascent + descent), abs=0.5)

    assert found == filtered.keys()
    assert bake_highlight_backgrounds(baked) is baked


def test_inline_filter_bakes_one_union_with_inherited_run_geometry_and_opacity():
    svg = (
        f'<svg><g style="font-family:Arial; font-size:12; font-weight:bold; text-anchor:middle">'
        '<text x="30" y="20" style="fill:black; filter: url(\'#hi\'); letter-spacing:2">'
        '<tspan>first</tspan><tspan style="font-style:italic; text-anchor:end" y="45">second</tspan>'
        f'</text></g><defs>{_FILTER}</defs></svg>'
    )
    baked = bake_highlight_backgrounds(svg)
    assert isinstance(baked, str)
    group = ET.fromstring(baked).find('g')
    assert group is not None
    rect, text = group
    assert rect.get(_HIGHLIGHT) == 'baked'
    assert rect.get('fill') == 'coral'
    assert rect.get('fill-opacity') == '.4'
    assert text.get('style') == 'fill:black; letter-spacing:2'
    w1 = painted_width('first', family='Arial', size=12, weight='bold') + 8
    w2 = painted_width('second', family='Arial', size=12, weight='bold', style='italic') + 10
    ascent, _ = vertical_metrics('Arial', 'bold', 'normal', 12)
    _, descent = vertical_metrics('Arial', 'bold', 'italic', 12)
    left = min(30 - w1 / 2, 30 - w2)
    top = 20 - ascent
    assert _box(rect) == pytest.approx((left, top, 30 + w1 / 2 - left, 45 + descent - top), abs=0.001)


def test_shared_filter_is_retained_when_a_reference_cannot_be_baked():
    svg = (f'<svg><defs>{_FILTER}</defs><text x="10" y="20" filter="url(#hi)">ok</text>'
           '<g style="transform:translate(1 2)">'
           '<text x="10" y="20" style="filter: url(#hi)">transformed</text></g></svg>')
    root = ET.fromstring(bake_highlight_backgrounds(svg))
    assert root.find('.//filter').get('id') == 'hi'
    assert root.find('rect').get(_HIGHLIGHT) == 'baked'
    assert root.find('text').get('filter') is None
    assert root.find('g/text').get('style') == 'filter: url(#hi)'


@pytest.mark.parametrize('svg', [
    '<svg><text x="1" y="2">plain</text></svg>',
    '<svg><defs><filter id="blur"><feGaussianBlur stdDeviation="1"/></filter></defs>'
    '<text x="1" y="2" filter="url(#blur)">shadow</text></svg>',
    '<svg><defs><filter id="bad"><feFlood flood-color="coral" result="bg"/>'
    '<feComposite in2="other" operator="over"/></filter></defs>'
    '<text x="1" y="2" filter="url(#bad)">different input</text></svg>',
    b'<svg><text',
    f'<!DOCTYPE svg><svg>{_FILTER}<text x="1" y="2" filter="url(#hi)">hi</text></svg>',
    f'<!DOCTYPE svg><svg>{_FILTER}<text x="1" y="2" filter="url(#hi)">hi</text></svg>'.encode('utf-16'),
    f'<other>{_FILTER}<text x="1" y="2" filter="url(#hi)">hi</text></other>',
])
def test_unsupported_svg_is_returned_unchanged(svg):
    assert bake_highlight_backgrounds(svg) is svg


@pytest.mark.parametrize('attrs', ['y="20"', 'x="bad" y="20"', 'x="10" y="NaN"',
                                   'x="10" y="20" transform="rotate(12)"'])
def test_unresolved_geometry_is_returned_unchanged(attrs):
    svg = f'<svg>{_FILTER}<text {attrs} filter="url(#hi)">hi</text></svg>'
    assert bake_highlight_backgrounds(svg) is svg
