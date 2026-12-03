"""End-to-end containment tests for PDF/PNG export.

The bug these lock in: PlantUML reserves a width for every label (``textLength``), but
CairoSVG -- which paints the PDF/PNG -- ignores that attribute and paints whatever
cairo's glyph advances add up to.  When the two disagree, label ink leaves the shape
PlantUML drew for it.

Two independent views are asserted for every reproduction fixture:

1. **Layout model** (:func:`svg_containment_violations`): the SVG handed to CairoSVG
   after the containment pass.  Each ``<text>`` run's painted bounding box (cairo
   advance widths + vertical extents, i.e. exactly what the PDF will contain) must sit
   inside the bounding box of the shape that owns it, and inside the width PlantUML
   reserved in the *input* SVG.
2. **PDF text layer** (:func:`pdf_containment_violations`): the exported PDF is read
   back with ``pdftotext -bbox`` and every word's box is checked against the same
   geometry.  This is the artefact the user actually downloads, so a bug in the SVG
   pass that only shows up after rasterisation would still fail here.

Fixtures are the real PlantUML output committed with the investigation
(``docs/repro/pdf-text-overflow/``):

* ``artifacts/*.svg`` -- pre-fix exports using the "Paper Docs" and "Matrix Green"
  presets; all of them paint outside their shapes, so they reproduce the report.
* ``artifacts-long-labels/*.svg`` -- long class name/members and long activity action,
  decision and edge labels exported after the font-parity fix; these already fit and
  must stay unchanged.
* ``artifacts/{class,activity}-default.svg`` -- short labels, snapshotted in
  ``fixtures/pdf_containment/short-label-golden.json`` to catch size regressions.

The fixtures need no Java/PlantUML: they are the exact SVG bytes the containment pass
receives.  See ``fixtures/pdf_containment/README.md`` for how to regenerate them.
"""

from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET
from dataclasses import dataclass, replace
from pathlib import Path
from subprocess import CompletedProcess

import pytest

from app.config import settings
from app.export import export_diagram
from app.models import ExportRequest
from app.svg_text import contain_text, painted_width, vertical_metrics

SVG_NS = 'http://www.w3.org/2000/svg'
REPO_ROOT = Path(__file__).resolve().parents[2]
REPRO_DIR = REPO_ROOT / 'docs' / 'repro' / 'pdf-text-overflow'
FIXTURE_DIR = Path(__file__).resolve().parent / 'fixtures' / 'pdf_containment'
GOLDEN_PATH = FIXTURE_DIR / 'short-label-golden.json'

#: Fixture stroke widths are 0.5px; this absorbs coordinate rounding (PlantUML writes 4
#: decimals, pdftotext 2) without hiding a real overrun.  Glyph left/top bearings get a
#: little more slack than the right/bottom edges, which are the reported failure mode.
EPSILON = 0.75
BEARING_SLACK = 2.0
#: cairosvg maps one CSS px to 0.75 pt; pdftotext reports points.
PT_TO_PX = 4 / 3

PRE_FIX_FIXTURES = {
    'class-paper-docs-preset': REPRO_DIR / 'artifacts' / 'class-paper-serif.svg',
    'class-matrix-green-preset': REPRO_DIR / 'artifacts' / 'class-mono-courier.svg',
    'activity-matrix-green-preset': REPRO_DIR / 'artifacts' / 'activity-mono-courier.svg',
}

LONG_LABEL_FIXTURES = {
    'class-long-name-and-members':
        REPRO_DIR / 'artifacts-long-labels' / 'class-long-identifier.svg',
    'activity-long-action-decision-edge':
        REPRO_DIR / 'artifacts-long-labels' / 'activity-long-labels.svg',
}

SHORT_LABEL_FIXTURES = {
    'class-default': REPRO_DIR / 'artifacts' / 'class-default.svg',
    'activity-default': REPRO_DIR / 'artifacts' / 'activity-default.svg',
}

ALL_FIXTURES = {**PRE_FIX_FIXTURES, **LONG_LABEL_FIXTURES, **SHORT_LABEL_FIXTURES}


# --------------------------------------------------------------------------- geometry


def _local(tag: str) -> str:
    return tag.rsplit('}', 1)[-1]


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


def _inherited(element: ET.Element, parents: dict, name: str) -> str | None:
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


def _number(element: ET.Element, name: str, default: float = 0.0) -> float:
    try:
        return float(element.get(name) or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class Box:
    left: float
    top: float
    right: float
    bottom: float

    @property
    def width(self) -> float:
        return self.right - self.left

    @property
    def height(self) -> float:
        return self.bottom - self.top

    def contains(self, x: float, y: float) -> bool:
        return self.left <= x <= self.right and self.top <= y <= self.bottom

    def __str__(self) -> str:
        return f'({self.left:.1f}, {self.top:.1f})-({self.right:.1f}, {self.bottom:.1f})'


@dataclass(frozen=True)
class Run:
    """One ``<text>`` element, measured the way CairoSVG will paint it."""

    text: str
    x: float
    y: float
    size: float
    family: str
    weight: str
    style: str
    anchor: str
    reserved: float | None       # textLength in this document, if any
    letter_spacing: float
    owner: Box | None

    @property
    def ink_width(self) -> float:
        natural = painted_width(self.text, family=self.family, size=self.size,
                                weight=self.weight, style=self.style)
        return natural + self.letter_spacing * max(len(self.text) - 1, 0)

    @property
    def layout_width(self) -> float:
        """Width this run occupies in the layout: reserved if PlantUML said so."""
        return self.reserved if self.reserved is not None else self.ink_width

    def _left(self, width: float) -> float:
        if self.anchor == 'middle':
            return self.x - width / 2
        if self.anchor == 'end':
            return self.x - width
        return self.x

    @property
    def ink_left(self) -> float:
        return self._left(self.ink_width)

    @property
    def ink_right(self) -> float:
        return self.ink_left + self.ink_width

    @property
    def layout_left(self) -> float:
        return self._left(self.layout_width)

    @property
    def layout_right(self) -> float:
        return self.layout_left + self.layout_width

    def vertical_extents(self) -> tuple[float, float, float, float]:
        ascent, descent = vertical_metrics(self.family, self.weight, self.style, self.size)
        return self.y - ascent, self.ink_left, self.y + descent, self.ink_right

    @property
    def ink_box(self) -> Box:
        top, left, bottom, right = self.vertical_extents()
        return Box(left, top, right, bottom)

    @property
    def center(self) -> tuple[float, float]:
        return self.layout_left + self.layout_width / 2, self.y - 0.35 * self.size


@dataclass(frozen=True)
class Document:
    page_width: float
    page_height: float
    shapes: list[Box]
    runs: list[Run]


_SHAPE_TAGS = ('rect', 'ellipse', 'polygon')


def _inside_defs(element: ET.Element, parents: dict) -> bool:
    node = parents.get(element)
    while node is not None:
        if _local(node.tag) == 'defs':
            return True
        node = parents.get(node)
    return False


def _shape_box(element: ET.Element) -> Box | None:
    tag = _local(element.tag)
    if tag == 'rect':
        x, y = _number(element, 'x'), _number(element, 'y')
        return Box(x, y, x + _number(element, 'width'), y + _number(element, 'height'))
    if tag == 'ellipse':
        cx, cy = _number(element, 'cx'), _number(element, 'cy')
        rx, ry = _number(element, 'rx'), _number(element, 'ry')
        return Box(cx - rx, cy - ry, cx + rx, cy + ry)
    numbers = [float(value) for value in
               (element.get('points') or '').replace(',', ' ').split()]
    if len(numbers) < 6:
        return None
    return Box(min(numbers[0::2]), min(numbers[1::2]),
               max(numbers[0::2]), max(numbers[1::2]))


def _shape_boxes(root: ET.Element, parents: dict, page_width: float) -> list[Box]:
    boxes: list[Box] = []
    for element in root.iter():
        if _local(element.tag) not in _SHAPE_TAGS:
            continue
        # <defs> holds our clip paths: their rectangles are label-sized and would
        # otherwise be picked as the "owning node", making every check vacuous.
        if _inside_defs(element, parents):
            continue
        try:
            box = _shape_box(element)
        except ValueError:
            continue
        if box is None:
            continue
        # Page background and decorations (bullets, arrow heads, icons).
        if box.width < 8 or box.height < 8:
            continue
        if page_width and box.width >= page_width - 1:
            continue
        boxes.append(box)
    return boxes


def _page_size(root: ET.Element) -> tuple[float, float]:
    view_box = (root.get('viewBox') or '').split()
    if len(view_box) == 4:
        try:
            return float(view_box[2]), float(view_box[3])
        except ValueError:
            pass
    width = (root.get('width') or '').rstrip('px')
    height = (root.get('height') or '').rstrip('px')
    try:
        return float(width), float(height)
    except ValueError:
        return 0.0, 0.0


def parse(svg: str) -> Document:
    root = ET.fromstring(svg)
    assert _local(root.tag) == 'svg', 'fixture is not an SVG document'
    parents = {child: parent for parent in root.iter() for child in parent}
    page_width, page_height = _page_size(root)
    shapes = _shape_boxes(root, parents, page_width)

    runs: list[Run] = []
    for element in root.iter():
        if _local(element.tag) != 'text' or _inside_defs(element, parents):
            continue
        text = element.text or ''
        if not text.strip():
            continue
        assert len(element) == 0, 'tspan markup is not supported by these fixtures'
        reserved = element.get('textLength')
        run = Run(
            text=text,
            x=_number(element, 'x'),
            y=_number(element, 'y'),
            size=float(_inherited(element, parents, 'font-size') or 14),
            family=_inherited(element, parents, 'font-family') or 'sans-serif',
            weight=_inherited(element, parents, 'font-weight') or 'normal',
            style=_inherited(element, parents, 'font-style') or 'normal',
            anchor=(_inherited(element, parents, 'text-anchor') or 'start').strip(),
            reserved=float(reserved) if reserved else None,
            letter_spacing=float(_inherited(element, parents, 'letter-spacing') or 0.0),
            owner=None,
        )
        # The smallest shape containing the label's centre owns it.  Labels PlantUML
        # hangs off an edge or arrow have no owner; those are checked against the width
        # PlantUML reserved for them instead.
        inside = [box for box in shapes if box.contains(*run.center)]
        owner = min(inside, key=lambda box: box.width * box.height) if inside else None
        runs.append(replace(run, owner=owner))

    return Document(page_width, page_height, shapes, runs)


# ------------------------------------------------------------------------ assertions


def _box_problems(name: str, box: Box, owner: Box) -> list[str]:
    problems: list[str] = []
    if box.left < owner.left - BEARING_SLACK:
        problems.append(f'{name}: left {box.left:.1f} past owner left {owner.left:.1f}')
    if box.right > owner.right + EPSILON:
        problems.append(f'{name}: right {box.right:.1f} past owner right {owner.right:.1f}')
    if box.top < owner.top - BEARING_SLACK:
        problems.append(f'{name}: top {box.top:.1f} above owner top {owner.top:.1f}')
    if box.bottom > owner.bottom + EPSILON:
        problems.append(f'{name}: bottom {box.bottom:.1f} below owner bottom {owner.bottom:.1f}')
    return problems


def _reserved_problems(run: Run, reserved: Run) -> list[str]:
    """Ink must also stay inside the width PlantUML reserved in the input SVG."""
    problems: list[str] = []
    if run.ink_left < reserved.layout_left - BEARING_SLACK:
        problems.append(f'{run.text!r}: ink starts {reserved.layout_left - run.ink_left:.1f}px '
                        f'before the reserved box')
    if run.ink_right > reserved.layout_right + EPSILON:
        problems.append(f'{run.text!r}: ink ends {run.ink_right - reserved.layout_right:.1f}px '
                        f'past the reserved width')
    return problems


def svg_containment_violations(input_svg: str, output_svg: str) -> list[str]:
    """Every run of ``output_svg`` must sit in its owner and in the reserved width.

    ``input_svg`` supplies the widths PlantUML reserved (``textLength``), which the
    containment rewrite removes from the labels it touches.
    """
    before, after = parse(input_svg), parse(output_svg)
    if len(before.runs) != len(after.runs):
        return [f'label count changed: {len(before.runs)} -> {len(after.runs)}']

    problems: list[str] = []
    for reserved, run in zip(before.runs, after.runs):
        problems += _reserved_problems(run, reserved)
        if run.owner is not None:
            problems += _box_problems(f'{run.text!r} owner', run.ink_box, run.owner)
    return problems


@dataclass(frozen=True)
class Word:
    text: str
    left: float
    top: float
    right: float
    bottom: float


def read_pdf_words(pdf: Path) -> list[Word]:
    """Words painted into ``pdf`` with their boxes in CSS px, top-left origin."""
    completed = subprocess.run(
        ['pdftotext', '-bbox', str(pdf), '-'],
        capture_output=True, text=True, check=True,
    )
    words: list[Word] = []
    pattern = (r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">'
               r'(.*?)</word>')
    for match in re.finditer(pattern, completed.stdout, re.S):
        x0, y0, x1, y1 = (float(value) * PT_TO_PX for value in match.groups()[:4])
        words.append(Word(html.unescape(match.group(5)), x0, y0, x1, y1))
    return words


def pdf_containment_violations(input_svg: str, words: list[Word]) -> list[str]:
    """Every painted word must be claimed by a reserved label box and stay inside it."""
    document = parse(input_svg)
    problems: list[str] = []

    for word in words:
        if not word.text.strip():
            continue
        candidates = [
            run for run in document.runs
            if abs(word.bottom - run.y) <= max(2.5, 0.3 * run.size)
            and run.layout_left - BEARING_SLACK
            <= word.left <= run.layout_right + BEARING_SLACK
        ]
        if not candidates:
            problems.append(f'{word.text!r} at ({word.left:.1f}, {word.bottom:.1f}) '
                            f'belongs to no reserved label box')
            continue
        run = min(candidates, key=lambda item: abs(word.left - item.layout_left))
        if word.right > run.layout_right + EPSILON:
            problems.append(f'{word.text!r}: painted right {word.right:.1f} > reserved right '
                            f'{run.layout_right:.1f} ({run.text!r})')
        if run.owner is not None:
            problems += _box_problems(f'{word.text!r}',
                                      Box(word.left, word.top, word.right, word.bottom),
                                      run.owner)
    return problems


# --------------------------------------------------------------------------- fixtures


def _fake_plantuml(svg: bytes):
    def fake_run(args, **kwargs):
        Path(args[-1]).with_suffix('.svg').write_bytes(svg)
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')
    return fake_run


def export_pdf(svg: str, filename: str, monkeypatch) -> bytes:
    """Run the real PDF export path with ``svg`` as PlantUML's output."""
    with monkeypatch.context() as patch:
        patch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
        patch.setattr('subprocess.run', _fake_plantuml(svg.encode('utf-8')))
        artifact = export_diagram(
            ExportRequest(source='@startuml\n@enduml', filename=filename), 'pdf')
    return artifact.content


needs_pdftotext = pytest.mark.skipif(
    shutil.which('pdftotext') is None,
    reason='poppler-utils (pdftotext) is needed to inspect the PDF text layer',
)


# ------------------------------------------------------------------------------ tests


@pytest.mark.parametrize('fixture', sorted(ALL_FIXTURES))
def test_labels_paint_inside_their_nodes(fixture):
    source = ALL_FIXTURES[fixture].read_text(encoding='utf-8')

    contained = contain_text(source)

    assert svg_containment_violations(source, contained) == []
    # A second pass must not move anything (the export path can be re-run on output).
    assert contain_text(contained) == contained


@pytest.mark.parametrize('fixture', sorted(PRE_FIX_FIXTURES))
def test_pre_fix_fixtures_really_reproduce_the_overflow(fixture):
    """Guards the test above: these inputs must overflow when nothing fixes them."""
    source = PRE_FIX_FIXTURES[fixture].read_text(encoding='utf-8')

    assert svg_containment_violations(source, source) != []


@needs_pdftotext
@pytest.mark.parametrize('fixture', sorted(ALL_FIXTURES))
def test_exported_pdf_keeps_text_inside_nodes(fixture, tmp_path, monkeypatch):
    source = ALL_FIXTURES[fixture].read_text(encoding='utf-8')

    pdf = tmp_path / f'{fixture}.pdf'
    pdf.write_bytes(export_pdf(source, fixture, monkeypatch))
    words = read_pdf_words(pdf)

    assert words, 'pdftotext found no text in the exported PDF'
    assert pdf_containment_violations(source, words) == []


@needs_pdftotext
@pytest.mark.parametrize('fixture', sorted(PRE_FIX_FIXTURES))
def test_pdf_check_detects_the_pre_fix_overflow(fixture, tmp_path, monkeypatch):
    """Without the containment pass the same PDF check must fail, or it proves nothing."""
    source = PRE_FIX_FIXTURES[fixture].read_text(encoding='utf-8')

    with monkeypatch.context() as patch:
        patch.setattr('app.export.contain_text', lambda svg: svg)
        pdf = tmp_path / f'{fixture}-pre-fix.pdf'
        pdf.write_bytes(export_pdf(source, fixture, patch))

    assert pdf_containment_violations(source, read_pdf_words(pdf)) != []


def test_wrapped_label_keeps_every_line_inside_its_node():
    text = ('Retrieve the customer record from the remote billing service before the '
            'nightly reconciliation window closes')
    allowed = 220.0
    node = Box(10.0, 10.0, 250.0, 140.0)
    svg = (
        f'<svg xmlns="{SVG_NS}" width="270" height="160" viewBox="0 0 270 160">'
        '<rect x="0" y="0" width="270" height="160" fill="#ffffff"/>'
        '<rect x="10" y="10" width="240" height="130" fill="#f1f1f1" stroke="#181818"/>'
        f'<text x="20" y="30" font-family="DejaVu Sans" font-size="14" '
        f'lengthAdjust="spacing" textLength="{allowed}">{text}</text>'
        '</svg>'
    )

    contained = contain_text(svg)
    document = parse(contained)

    assert len(document.runs) > 1, 'fixture is expected to wrap'
    for run in document.runs:
        assert run.ink_width <= allowed + EPSILON, run.text
        assert _box_problems(f'{run.text!r}', run.ink_box, node) == []
    block = Box(min(run.ink_box.left for run in document.runs),
                min(run.ink_box.top for run in document.runs),
                max(run.ink_box.right for run in document.runs),
                max(run.ink_box.bottom for run in document.runs))
    assert _box_problems('wrapped block', block, node) == []
    assert ' '.join(run.text for run in document.runs).startswith('Retrieve the customer')


def _describe(svg: str) -> dict:
    document = parse(svg)
    return {
        'page': [round(document.page_width, 4), round(document.page_height, 4)],
        'labels': [
            {
                'text': run.text,
                'x': round(run.x, 4),
                'y': round(run.y, 4),
                'font_size': round(run.size, 4),
                'reserved': round(run.reserved, 4) if run.reserved is not None else None,
                'painted_width': round(run.ink_width, 4),
            }
            for run in document.runs
        ],
    }


def test_short_label_geometry_matches_the_golden_snapshot():
    """Short labels must not change size and must not need containment.

    The snapshot records PlantUML's geometry (page size, label positions and reserved
    widths) plus cairo's painted widths, so a change in the export pipeline or in the
    measurement code shows up as a diff instead of a silent size regression.
    """
    golden = json.loads(GOLDEN_PATH.read_text(encoding='utf-8'))

    probe = golden['font_probe']
    measured = painted_width(probe['text'], family=probe['family'], size=probe['size'])
    if abs(measured - probe['width']) > 0.5:
        pytest.skip(
            f'cairo resolves a different face for {probe["family"]!r} here '
            f'(probe {measured:.2f}px vs golden {probe["width"]:.2f}px); '
            'the snapshot was recorded with DejaVu in the runtime image'
        )

    for fixture, path in SHORT_LABEL_FIXTURES.items():
        source = path.read_text(encoding='utf-8')
        assert contain_text(source) == source, f'{fixture}: short labels needed rewriting'

        actual = _describe(source)
        expected = golden['fixtures'][fixture]
        assert actual['page'] == pytest.approx(expected['page'], abs=0.01), fixture
        assert len(actual['labels']) == len(expected['labels']), fixture
        for got, want in zip(actual['labels'], expected['labels']):
            assert got['text'] == want['text'], fixture
            for key in ('x', 'y', 'font_size', 'painted_width'):
                assert got[key] == pytest.approx(want[key], abs=0.02), \
                    f'{fixture}: {key} of {got["text"]!r} moved'
            if want['reserved'] is None:
                assert got['reserved'] is None, fixture
            else:
                assert got['reserved'] == pytest.approx(want['reserved'], abs=0.01), fixture
