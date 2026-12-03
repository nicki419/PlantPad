from pathlib import Path
from subprocess import CompletedProcess

import pytest

from app.config import settings


def test_render_svg_returns_svg(admin_client, project_id, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    def fake_run(args, **kwargs):
        out_file = args[-1].replace('.puml', '.svg')
        with open(out_file, 'w', encoding='utf-8') as handle:
            handle.write('<svg width="120" height="80"><text>ok</text></svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = admin_client.post(
        '/api/render/svg',
        params={'project': project_id},
        json={'source': '@startuml\nAlice -> Bob\n@enduml', 'filename': 'demo.puml'},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is True
    assert payload['svg'].startswith('<svg')
    assert payload['width'] == 120
    assert payload['height'] == 80
    assert payload['render_ms'] >= 0


def test_render_svg_reports_plantuml_errors(admin_client, project_id, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    def fake_run(args, **kwargs):
        return CompletedProcess(args=args, returncode=1, stdout='', stderr='Syntax Error? line 2')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = admin_client.post(
        '/api/render/svg',
        params={'project': project_id},
        json={'source': '@startuml\nbad', 'filename': 'bad.puml'},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is False
    assert payload['error'] == 'PlantUML render failed'
    assert payload['line'] == 2
    assert 'Syntax Error' in payload['details']


def test_render_svg_rejects_oversized_source(admin_client, project_id, monkeypatch):
    monkeypatch.setattr(settings, 'max_source_bytes', 8)

    response = admin_client.post(
        '/api/render/svg',
        params={'project': project_id},
        json={'source': '@startuml\nAlice -> Bob\n@enduml', 'filename': 'big.puml'},
    )

    assert response.status_code == 413


@pytest.fixture
def capture_plantuml(monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
    written_sources = []

    def install(*, returncode=0, stderr=''):
        def fake_run(args, **kwargs):
            input_path = Path(args[-1])
            written_sources.append(input_path.read_bytes())
            if returncode == 0:
                input_path.with_suffix('.svg').write_text('<svg width="120" height="80"/>', encoding='utf-8')
            return CompletedProcess(args=args, returncode=returncode, stdout='', stderr=stderr)

        monkeypatch.setattr('subprocess.run', fake_run)
        return written_sources

    return install


def _style_class(name, property_name='BackgroundColor', value='#FDE68A'):
    return {'name': name, 'declarations': [{'property': property_name, 'value': value}]}


def _post_render(client, project_id, source, **style):
    return client.post('/api/render/svg', params={'project': project_id}, json={'source': source, **style})


def test_render_svg_injects_style_class_before_generated_style(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    element = 'class Service <<pp-warn>>'
    generated = (
        "' PlantPad generated style: START\n"
        "<style>\nroot { Shadowing 0 }\n</style>\n"
        "' PlantPad generated style: END"
    )
    response = _post_render(
        admin_client, project_id, f'@startuml\n{element}\n@enduml',
        classes=[_style_class('warn')], global_style=generated,
    )

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == []
    effective, = written
    lines = effective.decode('utf-8').splitlines()
    assert effective.count(b'.pp-warn {') == 1
    assert lines.count('hide <<pp-warn>> stereotype') == 1
    assert lines.count("' PlantPad classes: START") == 1
    assert lines.count("' PlantPad classes: END") == 1
    assert lines[:2] == ['@startuml', "' PlantPad classes: START"]
    assert lines[lines.index("' PlantPad classes: END") + 1:] == [*generated.splitlines(), element, '@enduml']


def test_render_svg_preserves_legacy_source_bytes(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    source = '@startuml\nAlice -> Bob\n@enduml\n'
    legacy = 'skinparam monochrome true'
    styled = _post_render(admin_client, project_id, source, global_style=legacy)
    plain = _post_render(admin_client, project_id, source)

    assert styled.status_code == plain.status_code == 200
    assert styled.json()['ok'] is plain.json()['ok'] is True
    assert written == [f'@startuml\n{legacy}\nAlice -> Bob\n@enduml\n'.encode('utf-8'), source.encode('utf-8')]


def test_render_svg_emits_one_sheet_for_shared_classes(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    elements = ['class First <<pp-warn>>', 'class Second <<pp-warn>>', 'class Third <<pp-muted>> <<pp-warn>>']
    source = '\n'.join(['@startuml', *elements, '@enduml'])
    response = _post_render(admin_client, project_id, source, classes=[_style_class('warn'), _style_class('muted')])

    assert response.status_code == 200
    assert response.json()['ok'] is True
    effective, = written
    assert effective.count(b'.pp-warn {') == 1
    assert effective.count(b'.pp-muted {') == 1
    assert effective.count(b"' PlantPad classes: START") == 1
    assert effective.count(b'<style>') == 1
    assert effective.decode('utf-8').splitlines()[-4:] == [*elements, '@enduml']


def test_render_svg_warns_about_an_unresolved_class(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    element = 'class Service <<pp-typo>>'
    response = _post_render(admin_client, project_id, f'@startuml\n{element}\n@enduml', classes=[_style_class('warn')])

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == ["unresolved style class 'typo' (no definition in the active style)"]
    effective, = written
    assert element in effective.decode('utf-8').splitlines()


def test_render_svg_emits_unused_class_without_warning(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    response = _post_render(admin_client, project_id, '@startuml\nclass Service\n@enduml', classes=[_style_class('warn')])

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == []
    effective, = written
    assert effective.count(b'.pp-warn {') == 1
    assert effective.splitlines().count(b'hide <<pp-warn>> stereotype') == 1
    assert b'class Service' in effective.splitlines()


@pytest.mark.parametrize(('style_class', 'field'), [
    (_style_class('Bad Name'), 'classes[0].name'),
    ({'name': 'warn', 'declarations': []}, 'classes[0].declarations'),
])
def test_render_svg_rejects_invalid_classes(admin_client, project_id, monkeypatch, style_class, field):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    def fake_run(args, **kwargs):
        pytest.fail('PlantUML must not be invoked for invalid classes')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = _post_render(admin_client, project_id, '@startuml\nclass Service\n@enduml', classes=[style_class])

    assert response.status_code == 422
    detail = response.json()['detail']
    assert detail.keys() == {'error', 'field', 'rule'}
    assert detail['error']
    assert detail['field'] == field
    assert detail['rule']


def test_render_svg_with_null_styles_has_no_class_warnings(admin_client, project_id, capture_plantuml):
    capture_plantuml()
    response = _post_render(admin_client, project_id, '@startuml\nclass Service\n@enduml', classes=None, global_style=None)

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == []


@pytest.mark.parametrize('returncode', [0, 1])
def test_render_svg_reports_style_warnings_in_order(admin_client, project_id, capture_plantuml, returncode):
    banner = 'PlantUML diagnostic'
    capture_plantuml(returncode=returncode, stderr=banner)
    response = _post_render(
        admin_client, project_id, '@startuml\nclass Service <<pp-warn>> <<pp-typo>>\n@enduml',
        classes=[_style_class('warn', 'Bananas', '3')],
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is (returncode == 0)
    expected = [
        "unknown style property 'Bananas' in class 'warn'",
        "unresolved style class 'typo' (no definition in the active style)",
    ]
    if returncode == 0:
        expected.append(banner)
    else:
        assert payload['details'] == banner
    assert payload['warnings'] == expected


_GOLDEN_CLASS_SHEET = """@startuml
' PlantPad classes: START
hide <<pp-warn>> stereotype
hide <<pp-muted>> stereotype
hide <<pp-unused>> stereotype
<style>
.pp-warn {
  BackgroundColor #FDE68A
  LineColor #B45309
}
.pp-unused {
  FontColor #111111
}
sequenceDiagram {
  .pp-muted {
    FontColor #6B7280
  }
}
</style>
' PlantPad classes: END
skinparam shadowing false
class First <<pp-warn>>
class Second <<pp-warn>> <<pp-muted>>
class Plain
@enduml
"""


def test_render_svg_matches_golden_class_sheet(admin_client, project_id, capture_plantuml):
    written = capture_plantuml()
    source = (
        '@startuml\n'
        'class First <<pp-warn>>\n'
        'class Second <<pp-warn>> <<pp-muted>>\n'
        'class Plain\n'
        '@enduml\n'
    )
    warn = _style_class('warn')
    warn['declarations'].append({'property': 'LineColor', 'value': '#B45309'})
    muted = {**_style_class('muted', 'FontColor', '#6B7280'), 'scopes': ['sequenceDiagram']}
    classes = [warn, muted, _style_class('unused', 'FontColor', '#111111')]
    global_style = 'skinparam shadowing false'

    response = _post_render(admin_client, project_id, source, classes=classes, global_style=global_style)

    assert response.status_code == 200
    assert response.json()['ok'] is True
    assert response.json()['warnings'] == []
    effective, = written
    assert effective.decode('utf-8') == _GOLDEN_CLASS_SHEET

    legacy_response = _post_render(admin_client, project_id, source, global_style=global_style)

    assert legacy_response.status_code == 200
    assert legacy_response.json()['ok'] is True
    _, legacy_effective = written
    assert legacy_effective == (
        b'@startuml\n'
        b'skinparam shadowing false\n'
        b'class First <<pp-warn>>\n'
        b'class Second <<pp-warn>> <<pp-muted>>\n'
        b'class Plain\n'
        b'@enduml\n'
    )
