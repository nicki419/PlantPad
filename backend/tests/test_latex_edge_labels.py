"""Regression tests for ``<latex>`` markup in PlantUML edge labels.

The report came in as a truncated snippet::

    @startuml
    A -- B : <latex>\\frac{a}{b}</latex>
    A -- C : <latex>\\text{plain}</latex>
    A -- D : <latex>\\rotatebox{90}{\\text{rot}}</late...

The fourth line is restored and one nested edge is added in
``docs/repro/latex-edge-labels/reproduction.puml``.

PlantUML 1.2026.3 already routes edge-label text through the same LaTeX pipeline as
notes and node labels, so no parser change is needed. The failure was in the shipped
artifact: the plain ``plantuml-<version>.jar`` bundles JLaTeXMath but not Batik, and
``ConverterSvg`` needs ``org.apache.batik.dom.GenericDOMImplementation``. PlantUML
then exits 0 and falls back to un-typeset plain text, so the defect is invisible
unless you look at the glyphs. The Dockerfile now installs
``plantuml-pdf-<version>.jar`` (same build plus ``batik-all``); these tests pin both
halves of that: the rendered shape of a correct result, and the jar the image uses.

``reproduction-with-batik.svg`` is real PlantUML output (1.2026.3, OpenJDK 25,
``-tsvg``); see ``docs/repro/latex-edge-labels/README.md`` for the commands and the
failure output of the plain jar. The fixture keeps the assertions independent of
Java so they run in CI; the last test re-renders with a real jar when one is present.
"""

from __future__ import annotations

import base64
import os
import re
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from app.config import settings
from app.renderer import render_svg

SVG_NS = 'http://www.w3.org/2000/svg'
XLINK_NS = 'http://www.w3.org/1999/xlink'
REPO_ROOT = Path(__file__).resolve().parents[2]
REPRO_DIR = REPO_ROOT / 'docs' / 'repro' / 'latex-edge-labels'
SOURCE_PATH = REPRO_DIR / 'reproduction.puml'
FIXTURE_PATH = REPRO_DIR / 'reproduction-with-batik.svg'


def _link_images(svg: str) -> dict[int, list[ET.Element]]:
    """Map the source line of each edge to the ``<image>`` elements it owns."""
    root = ET.fromstring(svg)
    links: dict[int, list[ET.Element]] = {}
    for group in root.iter(f'{{{SVG_NS}}}g'):
        if group.get('class') != 'link':
            continue
        raw_line = group.get('data-source-line')
        assert raw_line is not None, 'edge group has no source line'
        links[int(raw_line)] = list(group.iter(f'{{{SVG_NS}}}image'))
    return links


def _payload(image: ET.Element) -> str:
    href = image.get(f'{{{XLINK_NS}}}href') or image.get('href')
    assert href is not None, 'embedded LaTeX image has no href'
    prefix, _, encoded = href.partition(',')
    assert prefix == 'data:image/svg+xml;base64', prefix
    return base64.b64decode(encoded).decode('utf-8')


def _inner_svg(svg: str, line: int) -> str:
    images = _link_images(svg)[line]
    assert len(images) == 1, f'edge on line {line} should have exactly one typeset image'
    inner = _payload(images[0])
    ET.fromstring(inner)  # must be well-formed SVG, not a placeholder
    return inner


def _assert_rotated(inner: str) -> None:
    assert 'rotate(-90)' in inner, 'rotatebox should rotate the typeset box by -90 degrees'


def test_reproduction_matches_the_restored_snippet():
    source = SOURCE_PATH.read_text(encoding='utf-8').splitlines()

    assert source == [
        '@startuml',
        r'A -- B : <latex>\frac{a}{b}</latex>',
        r'A -- C : <latex>\text{plain}</latex>',
        r'A -- D : <latex>\rotatebox{90}{\text{rot}}</latex>',
        r'A -- E : <latex>\rotatebox{90}{\frac{a}{b}}</latex>',
        '@enduml',
    ]


def test_fixture_is_a_successful_render_with_four_labelled_edges():
    svg = FIXTURE_PATH.read_text(encoding='utf-8')

    assert '#33FF02' not in svg, 'PlantUML paints its error frame in lime green'
    assert '<latex>' not in svg, 'the tag itself must not leak into the output'
    assert r'\frac' not in svg and r'\rotatebox' not in svg

    links = _link_images(svg)
    assert sorted(links) == [1, 2, 3, 4]
    assert all(len(images) == 1 for images in links.values())

    for line in links:
        inner = _inner_svg(svg, line)
        assert '<path' in inner, f'line {line}: typeset glyphs are missing'
        assert 'jlm_' in inner, f'line {line}: expected JLaTeXMath fonts'


def test_frac_renders_as_a_fraction():
    inner = _inner_svg(FIXTURE_PATH.read_text(encoding='utf-8'), 1)

    assert "font-family:'jlm_cmmi10'" in inner, 'math italics for a and b'
    assert '<rect' in inner, 'the fraction bar is a filled rectangle'
    assert 'rotate(' not in inner, 'a plain frac must not be rotated'


def test_text_renders_the_word_plain():
    svg = FIXTURE_PATH.read_text(encoding='utf-8')
    inner = _inner_svg(svg, 2)

    assert "font-family:'jlm_cmr10'" in inner, 'roman glyphs for \\text'
    assert '<rect' not in inner, '\\text has no fraction bar'
    assert 'rotate(' not in inner
    assert '>plain<' not in svg, 'the label must be typeset, not left as raw text'


def test_rotatebox_rotates_the_typeset_box():
    inner = _inner_svg(FIXTURE_PATH.read_text(encoding='utf-8'), 3)

    assert "font-family:'jlm_cmr10'" in inner
    _assert_rotated(inner)


def test_nested_frac_inside_rotatebox():
    inner = _inner_svg(FIXTURE_PATH.read_text(encoding='utf-8'), 4)

    _assert_rotated(inner)
    assert "font-family:'jlm_cmmi10'" in inner
    assert '<rect' in inner, 'the rotated fraction keeps its bar'


def test_docker_image_ships_the_batik_bundled_plantuml_jar():
    """The plain release jar drops every ``<latex>`` label without an error.

    Only the published ``plantuml-pdf-<version>.jar`` shades in ``batik-all``, so a
    revert to ``plantuml-<version>.jar`` would silently reintroduce the report.
    """
    dockerfile = (REPO_ROOT / 'Dockerfile').read_text(encoding='utf-8')
    downloads = re.findall(r'curl -fsSL -o (\S+) (\S+)', dockerfile)
    jar_names = {target.rsplit('/', 1)[-1] for target, _ in downloads if target.endswith('.jar')}

    assert downloads, 'Dockerfile no longer installs the PlantUML jars'
    assert any(name.startswith('plantuml-pdf-') for name in jar_names), dockerfile


def _real_jar() -> Path | None:
    jar = Path(os.environ.get('PLANTPAD_TEST_PLANTUML_JAR', settings.plantuml_jar_path))
    if shutil.which(settings.java_binary) is None or not jar.is_file():
        return None
    return jar


@pytest.mark.skipif(_real_jar() is None,
                    reason='needs java and a PlantUML jar (PLANTPAD_TEST_PLANTUML_JAR)')
def test_real_plantuml_build_renders_all_four_constructs(monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(_real_jar()))

    result = render_svg(SOURCE_PATH.read_text(encoding='utf-8'),
                        filename='latex-edge-labels.puml')

    assert result.ok, result.details
    assert result.svg is not None
    links = _link_images(result.svg)
    assert sorted(links) == [1, 2, 3, 4]

    assert '<rect' in _inner_svg(result.svg, 1)          # \frac
    assert "font-family:'jlm_cmr10'" in _inner_svg(result.svg, 2)  # \text
    _assert_rotated(_inner_svg(result.svg, 3))            # \rotatebox
    nested = _inner_svg(result.svg, 4)                    # \rotatebox{\frac}
    _assert_rotated(nested)
    assert '<rect' in nested
