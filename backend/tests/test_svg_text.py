"""Tests for the text-containment pass applied before CairoSVG paints PDF/PNG."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path
from subprocess import CompletedProcess

import pytest

from app.config import settings
from app.export import export_diagram
from app.models import ExportRequest
from app.svg_text import ELLIPSIS, FITTED_ATTR, contain_text, painted_width

SVG_NS = 'http://www.w3.org/2000/svg'
FAMILY = "'DejaVu Sans'"
FONT_SIZE = 14
REPRO = (Path(__file__).resolve().parents[2]
         / 'docs' / 'repro' / 'pdf-text-overflow' / 'artifacts' / 'class-paper-serif.svg')


def _svg(width: float, height: float, body: str) -> str:
    return (
        f'<svg xmlns="{SVG_NS}" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}">{body}</svg>'
    )


def _texts(svg: str) -> list[ET.Element]:
    root = ET.fromstring(svg)
    return [element for element in root.iter() if element.tag == f'{{{SVG_NS}}}text']


def _clip_rect(svg: str) -> ET.Element:
    root = ET.fromstring(svg)
    clip = next(element for element in root.iter() if element.tag == f'{{{SVG_NS}}}clipPath')
    return next(element for element in clip if element.tag == f'{{{SVG_NS}}}rect')


def _num(element: ET.Element, name: str) -> float:
    value = element.get(name)
    assert value is not None, f'{name} missing on <{element.tag}>'
    return float(value)


def _label(text: str, *, x: float, y: float, allowed: float, size: float = FONT_SIZE) -> str:
    return (
        f'<text x="{x}" y="{y}" font-family="{FAMILY}" font-size="{size}" '
        f'lengthAdjust="spacing" textLength="{allowed:.4f}">{text}</text>'
    )


def test_svg_that_already_fits_is_returned_unchanged():
    text = 'AccountService'
    width = painted_width(text, family=FAMILY, size=FONT_SIZE)
    svg = _svg(300, 60, '<rect x="0" y="0" width="300" height="60" fill="#fff"/>'
                         + _label(text, x=10, y=30, allowed=width))

    assert contain_text(svg) == svg


def test_slightly_wide_label_is_letter_spaced_to_its_reserved_width():
    text = 'persistentStorageRepositoryIdentifier: String'
    natural = painted_width(text, family=FAMILY, size=FONT_SIZE)
    allowed = natural * 0.97
    svg = _svg(400, 60, '<rect x="0" y="0" width="400" height="60" fill="#fff"/>'
                         + _label(text, x=10, y=30, allowed=allowed))

    out = contain_text(svg)
    fitted = _texts(out)[0]

    assert fitted.text == text
    assert fitted.get(FITTED_ATTR) == 'spacing'
    spacing = _num(fitted, 'letter-spacing')
    assert spacing < 0
    # Letter spacing is what lengthAdjust="spacing" means in a browser: the ink ends
    # exactly on the reserved edge.
    assert natural + spacing * (len(text) - 1) == pytest.approx(allowed, abs=0.01)


def test_fitted_label_is_clipped_to_its_reserved_box():
    text = 'notifyAllSubscribedObserversAboutStateTransition(): void'
    natural = painted_width(text, family=FAMILY, size=FONT_SIZE)
    allowed = natural * 0.9
    svg = _svg(500, 60, '<rect x="0" y="0" width="500" height="60" fill="#fff"/>'
                         + _label(text, x=20, y=30, allowed=allowed))

    out = contain_text(svg)
    fitted = _texts(out)[0]
    clip = _clip_rect(out)

    assert fitted.get('clip-path', '').startswith('url(#plantpad-text-clip-')
    assert _num(clip, 'x') == pytest.approx(20 - 0.5, abs=0.01)
    assert _num(clip, 'width') == pytest.approx(allowed + 1.0, abs=0.01)
    # The clip is vertical-tight around the line so descenders are not shaved.
    assert _num(clip, 'height') > FONT_SIZE


def test_wraps_into_vertical_slack_in_the_owning_shape():
    text = 'Retrieve the customer record from the remote billing service'
    allowed = 200.0
    svg = _svg(
        260, 120,
        '<rect x="0" y="0" width="260" height="120" fill="#fff"/>'
        '<rect x="10" y="10" width="240" height="100" fill="#f1f1f1" stroke="#181818"/>'
        + _label(text, x=20, y=30, allowed=allowed),
    )

    out = contain_text(svg)
    lines = _texts(out)

    assert len(lines) > 1
    assert all(line.get(FITTED_ATTR) == 'wrap' for line in lines)
    assert all('textLength' not in line.attrib for line in lines)
    assert [_num(line, 'y') for line in lines] == pytest.approx(
        [30 + index * FONT_SIZE * 1.2 for index in range(len(lines))], abs=0.01)
    for line in lines:
        assert painted_width(line.text, family=FAMILY, size=FONT_SIZE) <= allowed
    # Every word survives; wrapping is lossless.
    joined = ' '.join(line.text for line in lines)
    assert joined == text


def test_wrap_folds_overflowing_tail_into_an_ellipsis():
    text = ' '.join(f'word{index}' for index in range(40))
    allowed = 160.0
    svg = _svg(
        200, 70,
        '<rect x="0" y="0" width="200" height="70" fill="#fff"/>'
        '<rect x="10" y="10" width="180" height="50" fill="#f1f1f1" stroke="#181818"/>'
        + _label(text, x=20, y=30, allowed=allowed),
    )

    lines = _texts(contain_text(svg))

    assert 1 < len(lines) <= 3
    assert lines[-1].text.endswith(ELLIPSIS)
    for line in lines:
        assert painted_width(line.text, family=FAMILY, size=FONT_SIZE) <= allowed


def test_unbreakable_identifier_without_room_is_ellipsized_inside_its_box():
    text = 'InvoiceAggregationAndReconciliationService'
    allowed = 120.0
    svg = _svg(
        200, 30,
        '<rect x="0" y="0" width="200" height="30" fill="#fff"/>'
        '<rect x="0" y="0" width="160" height="20" fill="#fdf4f4" stroke="#b89e52"/>'
        + _label(text, x=10, y=15, allowed=allowed),
    )

    out = contain_text(svg)
    fitted = _texts(out)[0]

    assert fitted.get(FITTED_ATTR) == 'ellipsis'
    assert fitted.text is not None and fitted.text.endswith(ELLIPSIS)
    assert fitted.text != text
    assert 'textLength' not in fitted.attrib
    assert painted_width(fitted.text, family=FAMILY, size=FONT_SIZE) <= allowed
    assert fitted.get('clip-path', '').startswith('url(#plantpad-text-clip-')


def test_ellipsis_prefers_a_word_boundary_without_wasting_space():
    text = 'approve the order immediately after the nightly reconciliation batch'
    allowed = painted_width(text, family=FAMILY, size=FONT_SIZE) * 0.62
    svg = _svg(400, 30, '<rect x="0" y="0" width="400" height="30" fill="#fff"/>'
                         + _label(text, x=10, y=20, allowed=allowed))

    truncated = _texts(contain_text(svg))[0].text

    assert truncated.endswith(ELLIPSIS)
    assert not truncated[:-1].endswith(' ')
    assert painted_width(truncated, family=FAMILY, size=FONT_SIZE) >= allowed * 0.85


def test_second_pass_is_a_no_op():
    text = 'InvoiceAggregationAndReconciliationService'
    svg = _svg(200, 30, '<rect x="0" y="0" width="200" height="30" fill="#fff"/>'
                        '<rect x="0" y="0" width="160" height="20" fill="#fff" stroke="#000"/>'
                        + _label(text, x=10, y=15, allowed=110))

    once = contain_text(svg)

    assert contain_text(once) == once


def test_unparseable_svg_is_passed_through():
    assert contain_text(b'not an svg') == b'not an svg'


def test_svg_with_a_doctype_is_passed_through():
    svg = b'<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg">' \
          b'<text textLength="10">x</text></svg>'

    assert contain_text(svg) == svg


def _fake_plantuml(svg: bytes):
    def fake_run(args, **kwargs):
        Path(args[-1]).with_suffix('.svg').write_bytes(svg)
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')
    return fake_run


def _overflowing_svg() -> bytes:
    text = 'InvoiceAggregationAndReconciliationService'
    return _svg(
        200, 30,
        '<rect x="0" y="0" width="200" height="30" fill="#fff"/>'
        '<rect x="0" y="0" width="160" height="20" fill="#fff" stroke="#000"/>'
        + _label(text, x=10, y=15, allowed=110),
    ).encode()


@pytest.mark.parametrize('kind, attribute', [('pdf', 'svg2pdf'), ('png', 'svg2png')])
def test_export_contains_labels_before_cairosvg(kind, attribute, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
    monkeypatch.setattr('subprocess.run', _fake_plantuml(_overflowing_svg()))
    captured: dict[str, bytes] = {}

    def fake_convert(bytestring, **_kwargs):
        captured['svg'] = bytestring
        return b'%PDF-1.4' if kind == 'pdf' else b'\x89PNG\r\n'

    monkeypatch.setattr(f'app.export.cairosvg.{attribute}', fake_convert)

    artifact = export_diagram(ExportRequest(source='@startuml\n@enduml', filename='demo'), kind)

    assert captured['svg'] != _overflowing_svg()
    assert b'textLength' not in captured['svg']
    assert ELLIPSIS.encode() in captured['svg']
    assert artifact.content


@pytest.mark.skipif(not REPRO.exists(), reason='repro fixture not checked out')
def test_repro_class_fixture_fits_after_containment():
    """The pre-font-fix fixture painted labels 2-3% wider than PlantUML reserved."""
    reserved = {element.text: _num(element, 'textLength')
                for element in _texts(REPRO.read_text(encoding='utf-8'))}
    fitted = [element for element in _texts(contain_text(REPRO.read_bytes()).decode('utf-8'))
              if element.get(FITTED_ATTR)]

    assert len(fitted) == len(reserved)
    for element in fitted:
        allowed = reserved[element.text]
        spacing = float(element.get('letter-spacing') or 0)
        width = painted_width(element.text, family=element.get('font-family'),
                              size=_num(element, 'font-size'))
        assert width + spacing * (len(element.text) - 1) <= allowed + 0.01
