"""Back-compat and end-to-end coverage for class-based styles.

Two guarantees are pinned here:

1. **Back-compat.** A document that uses only the legacy global style text must
   reach PlantUML byte-for-byte as it did before style classes existed. The
   reference implementation below is a verbatim copy of the pre-classes
   renderer body (backend/app/renderer.py at dea6bd9^): split on ``\\n``,
   insert the style text after the ``@startuml`` line, then sanitise. The
   corpus covers styles, no styles, CRLF, missing ``@startuml`` and the
   deprecated-skinparam rewrite.

2. **End-to-end.** A style record created through the styles API (legacy text +
   two classes, one shared by two elements) is composed into the document by
   the renderer: the stylesheet appears once, per-class rules are not
   duplicated per element, element lines keep their ``<<pp-…>>`` tokens, and
   the real PlantUML SVG paints the colours on exactly the elements that
   reference the class (this last part runs when the pinned jar is available).

See docs/style-classes-guide.md for the user-facing walkthrough.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path
from subprocess import CompletedProcess

import pytest

from app import renderer, style_sheet
from app.config import settings
from app.models import StyleClass

# --------------------------------------------------------------------------- #
# Reference implementation: the renderer as it was before class composition.
# --------------------------------------------------------------------------- #


def _legacy_effective_source(source: str, global_style: str | None) -> str:
    effective_source = source
    if global_style:
        lines = source.split('\n')
        insert_at = next(
            (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
            0,
        )
        lines.insert(insert_at, global_style)
        effective_source = '\n'.join(lines)
    return renderer._sanitize_source(effective_source)


@pytest.fixture
def capture_plantuml(data_dir, tmp_path, monkeypatch):
    """Stub PlantUML and hand back the exact bytes written for each render."""
    jar_dir = tmp_path / 'jars'
    jar_dir.mkdir(exist_ok=True)
    jar = jar_dir / 'plantuml-pdf-1.2026.3.jar'
    jar.write_bytes(b'')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(jar))
    written_sources: list[bytes] = []

    def fake_run(args, **kwargs):
        input_path = Path(args[-1])
        written_sources.append(input_path.read_bytes())
        input_path.with_suffix('.svg').write_text('<svg width="120" height="80"/>', encoding='utf-8')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr(subprocess, 'run', fake_run)
    return written_sources


def _post_render(client, project_id, source, **style):
    return client.post('/api/render/svg', params={'project': project_id}, json={'source': source, **style})


_LEGACY_CASES = [
    pytest.param(
        '@startuml\nAlice -> Bob\n@enduml\n',
        'skinparam monochrome true',
        id='sequence-with-skinparam',
    ),
    pytest.param(
        '@startuml\nclass Service\n@enduml\n',
        None,
        id='no-style-no-injection',
    ),
    pytest.param(
        '@startuml\nclass Service\n@enduml\n',
        '',
        id='empty-style-no-injection',
    ),
    pytest.param(
        '@startuml\nclass Service\n@enduml\n',
        '<style>\nclassDiagram {\n  class {\n    BackgroundColor #FDE68A\n  }\n}\n</style>',
        id='hand-written-style-block',
    ),
    pytest.param(
        '@startuml\r\nclass Service\r\n@enduml\r\n',
        'skinparam shadowing false\r\nskinparam monochrome true',
        id='crlf-document-and-style',
    ),
    pytest.param(
        "' a comment before the header\n@startuml\nclass Service\n@enduml\n",
        'skinparam shadowing false',
        id='header-not-on-first-line',
    ),
    pytest.param(
        'class Orphan\n@enduml\n',
        'skinparam shadowing false',
        id='no-startuml-inserts-at-top',
    ),
    pytest.param(
        '',
        'skinparam shadowing false',
        id='empty-document',
    ),
    pytest.param(
        '@startuml\nclass Service\n@enduml\n',
        'skinparam handwritten false\nskinparam padding 5\nskinparam shadowing false',
        id='deprecated-skinparams-are-rewritten',
    ),
    pytest.param(
        '@startuml   \nclass Service\n@enduml\n',
        'skinparam shadowing false',
        id='header-with-trailing-spaces',
    ),
]


@pytest.mark.parametrize(('source', 'global_style'), _LEGACY_CASES)
def test_legacy_render_bytes_are_unchanged(admin_client, project_id, capture_plantuml, source, global_style):
    """The bytes handed to PlantUML equal the pre-classes renderer's output exactly."""
    response = _post_render(admin_client, project_id, source, global_style=global_style)

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is True
    assert payload['warnings'] == []

    written, = capture_plantuml
    expected = _legacy_effective_source(source, global_style).encode('utf-8')
    assert written == expected


def test_legacy_render_golden_text(admin_client, project_id, capture_plantuml):
    """Two hand-written expectations so the parity test cannot pass by copying a bug."""
    source = '@startuml\nAlice -> Bob\n@enduml\n'
    response = _post_render(admin_client, project_id, source, global_style='skinparam monochrome true')
    assert response.status_code == 200
    written, = capture_plantuml
    assert written == b'@startuml\nskinparam monochrome true\nAlice -> Bob\n@enduml\n'

    orphan = _post_render(admin_client, project_id, 'class Orphan\n@enduml\n', global_style='skinparam shadowing false')
    assert orphan.status_code == 200
    _, second = capture_plantuml
    assert second == b'skinparam shadowing false\nclass Orphan\n@enduml\n'


def test_style_record_without_classes_composes_to_its_source(user_client, monkeypatch):
    """An existing (pre-migration) style still yields resolved_source == source."""
    legacy = 'skinparam shadowing false\r\nskinparam monochrome true\r\n\t'
    created = user_client.post('/api/styles', json={'name': 'Legacy', 'source': legacy})
    assert created.status_code == 201
    record = created.json()

    assert record['classes'] == []
    assert record['resolved_source'] == record['source'] == legacy
    assert style_sheet.compose_global_style(record['classes'], record['source']) == legacy


# --------------------------------------------------------------------------- #
# End-to-end: style API -> renderer -> PlantUML text -> SVG.
# --------------------------------------------------------------------------- #

_GENERATED_STYLE = (
    "' PlantPad generated style: START\n"
    "<style>\nroot { Shadowing 0 }\n</style>\n"
    "' PlantPad generated style: END"
)

_CLASSES = [
    {
        'name': 'warn',
        'declarations': [
            {'property': 'BackgroundColor', 'value': '#FDE68A'},
            {'property': 'LineColor', 'value': '#B45309'},
            {'property': 'FontColor', 'value': '#7C2D12'},
        ],
    },
    {
        'name': 'muted',
        'declarations': [{'property': 'FontColor', 'value': '#6B7280'}],
    },
]

# Two elements share `warn`, one has its own class, one stays untouched.
_DOCUMENT = (
    '@startuml\n'
    'class First <<pp-warn>>\n'
    'class Second <<pp-warn>>\n'
    'class Third <<pp-muted>>\n'
    'class Plain\n'
    '@enduml\n'
)

_EXPECTED_EFFECTIVE_SOURCE = (
    '@startuml\n'
    "' PlantPad classes: START\n"
    'hide <<pp-warn>> stereotype\n'
    'hide <<pp-muted>> stereotype\n'
    '<style>\n'
    '.pp-warn {\n'
    '  BackgroundColor #FDE68A\n'
    '  LineColor #B45309\n'
    '  FontColor #7C2D12\n'
    '}\n'
    '.pp-muted {\n'
    '  FontColor #6B7280\n'
    '}\n'
    '</style>\n'
    "' PlantPad classes: END\n"
    "' PlantPad generated style: START\n"
    '<style>\n'
    'root { Shadowing 0 }\n'
    '</style>\n'
    "' PlantPad generated style: END\n"
    'class First <<pp-warn>>\n'
    'class Second <<pp-warn>>\n'
    'class Third <<pp-muted>>\n'
    'class Plain\n'
    '@enduml\n'
)


@pytest.fixture
def class_style(user_client):
    created = user_client.post(
        '/api/styles',
        json={'name': 'Review palette', 'source': _GENERATED_STYLE, 'classes': _CLASSES},
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_end_to_end_shared_and_owned_class_render(admin_client, project_id, capture_plantuml, class_style):
    """Style API -> resolved_source -> renderer -> effective PlantUML, asserted whole."""
    assert class_style['classes'] == [StyleClass(**c).model_dump() for c in _CLASSES]
    assert class_style['resolved_source'] == style_sheet.serialize_style_sheet(
        [StyleClass(**c) for c in _CLASSES]
    ) + _GENERATED_STYLE

    # Normal render path: the style's composed text travels as global_style.
    response = _post_render(admin_client, project_id, _DOCUMENT, global_style=class_style['resolved_source'])
    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is True
    assert payload['warnings'] == []
    written, = capture_plantuml
    assert written.decode('utf-8') == _EXPECTED_EFFECTIVE_SOURCE

    # Stylesheet is emitted once per class, not once per element.
    assert written.count(b'.pp-warn {') == 1
    assert written.count(b'.pp-muted {') == 1
    assert written.count(b'<style>') == 2
    assert written.count(b"' PlantPad classes: START") == 1
    assert written.count(b"' PlantPad classes: END") == 1
    assert written.count(b'hide <<pp-warn>> stereotype') == 1
    assert written.count(b'hide <<pp-muted>> stereotype') == 1

    # Element output keeps the tokens, in document order.
    element_lines = [line for line in written.decode('utf-8').splitlines() if line.startswith('class ')]
    assert element_lines == [
        'class First <<pp-warn>>',
        'class Second <<pp-warn>>',
        'class Third <<pp-muted>>',
        'class Plain',
    ]

    # Live-preview path: pass the structured classes straight to the renderer.
    preview = _post_render(
        admin_client, project_id, _DOCUMENT, classes=_CLASSES, global_style=_GENERATED_STYLE,
    )
    assert preview.status_code == 200
    assert preview.json()['ok'] is True
    assert preview.json()['warnings'] == []
    _, preview_source = capture_plantuml
    assert preview_source == written


def test_end_to_end_unknown_reference_renders_with_warning(admin_client, project_id, capture_plantuml, class_style):
    """A typo'd token still renders; it is reported, never fatal."""
    document = _DOCUMENT.replace('class First <<pp-warn>>', 'class First <<pp-worn>>')
    response = _post_render(admin_client, project_id, document, global_style=class_style['resolved_source'])

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == [
        "unresolved style class 'worn' (no definition in the active style)",
    ]
    written, = capture_plantuml
    assert b'class First <<pp-worn>>' in written


# --------------------------------------------------------------------------- #
# Real-render checks (skipped when the pinned jar is not installed; CI has none).
# --------------------------------------------------------------------------- #


def _resolve_jar() -> Path | None:
    candidate = Path(os.environ.get('PLANTPAD_TEST_PLANTUML_JAR', settings.plantuml_jar_path))
    if candidate.is_file() and shutil.which(settings.java_binary):
        return candidate
    return None


JAR = _resolve_jar()
requires_jar = pytest.mark.skipif(JAR is None, reason='PlantUML jar (PLANTPAD_TEST_PLANTUML_JAR) not available')


def _render_with_jar(jar: Path, source: str, workdir: Path, name: str = 'diagram.puml') -> bytes:
    input_path = workdir / name
    input_path.write_text(source, encoding='utf-8')
    subprocess.run(
        [settings.java_binary, '-DPLANTUML_SECURITY_PROFILE=SECURE', '-jar', str(jar), '-tsvg', str(input_path)],
        cwd=workdir, check=True, capture_output=True, text=True,
    )
    return input_path.with_suffix('.svg').read_bytes()


@requires_jar
def test_real_render_applies_classes_to_shared_and_owned_elements(admin_client, project_id, class_style, tmp_path, monkeypatch):
    assert JAR is not None
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(JAR))
    response = _post_render(admin_client, project_id, _DOCUMENT, global_style=class_style['resolved_source'])

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is True, payload
    svg = payload['svg']

    # Shared class paints both elements; the element-local class paints exactly one.
    assert svg.count('fill="#FDE68A"') == 2
    assert len(re.findall(r'fill="#FDE68A"[^>]*stroke:#B45309', svg)) == 2
    assert svg.count('#6B7280') == 1
    # `hide` keeps class references out of the visible output.
    assert 'pp-warn' not in svg
    assert 'pp-muted' not in svg
    for label in ('First', 'Second', 'Third', 'Plain'):
        assert label in svg


@requires_jar
def test_real_render_of_legacy_document_is_byte_identical(admin_client, project_id, tmp_path, monkeypatch):
    """New renderer vs the pre-classes composition, rendered by the same jar."""
    assert JAR is not None
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(JAR))
    source = '@startuml\nclass Service\nclass Other <<Service>>\n@enduml\n'
    legacy_style = 'skinparam shadowing false\nskinparam classBackgroundColor #EEEEEE'

    response = _post_render(admin_client, project_id, source, global_style=legacy_style)
    assert response.status_code == 200
    assert response.json()['ok'] is True

    reference_dir = tmp_path / 'reference'
    reference_dir.mkdir()
    reference = _render_with_jar(JAR, _legacy_effective_source(source, legacy_style), reference_dir)

    assert response.json()['svg'].encode('utf-8') == reference
