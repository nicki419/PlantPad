from pathlib import Path
from subprocess import CompletedProcess
import zipfile

import pytest

from app.config import settings
from app.database import get_db, init_db


@pytest.fixture(autouse=True)
def plantuml_jar(data_dir, tmp_path, monkeypatch):
    jar_dir = tmp_path / 'jars'
    jar_dir.mkdir(exist_ok=True)
    jar = jar_dir / 'plantuml-pdf-1.2026.3.jar'
    jar.write_bytes(b'')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(jar))
    return jar


def _fake_run_writing(expected_suffix: str, content: bytes):
    def fake_run(args, **kwargs):
        input_path = args[-1]
        output_path = input_path.rsplit('.', 1)[0] + expected_suffix
        mode = 'wb'
        with open(output_path, mode) as handle:
            handle.write(content)
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')
    return fake_run


def test_export_svg_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg>ok</svg>'))

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'<svg>ok</svg>'
    assert response.headers['content-type'].startswith('image/svg+xml')
    assert 'attachment; filename="demo.svg"' in response.headers['content-disposition']


def test_export_png_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg width="100" height="50">ok</svg>'))
    monkeypatch.setattr('app.export.cairosvg.svg2png', lambda bytestring, scale=1.0: b'\x89PNG\r\n')

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml'},
    )

    assert response.status_code == 200
    assert response.content == b'\x89PNG\r\n'
    assert response.headers['content-type'].startswith('image/png')
    assert 'attachment; filename="demo.png"' in response.headers['content-disposition']


def test_export_png_2x_uses_cairosvg_scale(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg width="100" height="50">ok</svg>'))
    calls = []

    def fake_svg2png(bytestring, scale=1.0):
        calls.append({'bytestring': bytestring, 'scale': scale})
        return b'\x89PNG\r\nscaled'

    monkeypatch.setattr('app.export.cairosvg.svg2png', fake_svg2png)

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml', 'options': {'scale': 2}},
    )

    assert response.status_code == 200
    assert response.content == b'\x89PNG\r\nscaled'
    assert calls == [{'bytestring': b'<svg width="100" height="50">ok</svg>', 'scale': 2.0}]


def test_export_rejects_invalid_png_scale(admin_client, project_id, monkeypatch):

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml', 'options': {'scale': 3}},
    )

    assert response.status_code == 422


def test_export_pdf_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg>ok</svg>'))
    monkeypatch.setattr('app.export.cairosvg.svg2pdf', lambda bytestring: b'%PDF-1.4')

    response = admin_client.post(
        '/api/export/pdf',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'%PDF-1.4'
    assert response.headers['content-type'].startswith('application/pdf')
    assert 'attachment; filename="demo.pdf"' in response.headers['content-disposition']


def test_export_tex_returns_tikz_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.tex', b'\\begin{tikzpicture}'))

    response = admin_client.post(
        '/api/export/tex',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'\\begin{tikzpicture}'
    assert response.headers['content-type'].startswith('text/x-tex')
    assert 'attachment; filename="demo.tex"' in response.headers['content-disposition']


def test_export_zero_byte_file_returns_error(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.tex', b''))

    response = admin_client.post(
        '/api/export/tex',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'empty'},
    )

    assert response.status_code == 422
    assert response.json()['detail']['error'] == 'PlantUML export failed'
    assert 'non-empty export file' in response.json()['detail']['details']


def test_export_failure_returns_structured_error(admin_client, project_id, monkeypatch):

    def fake_run(args, **kwargs):
        return CompletedProcess(args=args, returncode=1, stdout='', stderr='Syntax Error? line 3')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\nbad', 'filename': 'bad'},
    )

    assert response.status_code == 422
    assert response.json()['detail']['line'] == 3
    assert 'Syntax Error' in response.json()['detail']['details']


def _ship_versions(data_dir):
    root = data_dir.parent / 'jars'
    root.mkdir(exist_ok=True)
    for name in ('plantuml-pdf-1.2026.3.jar', 'plantuml-1.2026.10.jar'):
        with zipfile.ZipFile(root / name, 'w') as archive:
            archive.writestr('META-INF/MANIFEST.MF', b'x')
    init_db()
    return root / 'plantuml-1.2026.10.jar'


def test_export_uses_explicit_plantuml_version(admin_client, project_id, data_dir, monkeypatch):
    current = _ship_versions(data_dir)
    commands = []

    def fake_run(args, **kwargs):
        commands.append(args)
        input_path = Path(args[-1])
        input_path.with_suffix('.svg').write_bytes(b'<svg>ok</svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo', 'plantuml_version': '1.2026.10'},
    )

    assert response.status_code == 200
    assert response.headers['x-plantuml-version'] == '1.2026.10'
    assert commands[0][3] == str(current)


def test_export_rejects_unknown_plantuml_version(admin_client, project_id):
    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'plantuml_version': '9.9'},
    )

    assert (response.status_code, response.json()['detail']) == (422, 'Unknown PlantUML version')


def test_export_uses_project_default(admin_client, project_id, data_dir, monkeypatch):
    current = _ship_versions(data_dir)
    with get_db() as conn:
        conn.execute(
            'UPDATE projects SET default_plantuml_version = ? WHERE id = ?',
            ('1.2026.10', project_id),
        )
    commands = []

    def fake_run(args, **kwargs):
        commands.append(args)
        Path(args[-1]).with_suffix('.svg').write_bytes(b'<svg>ok</svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.headers['x-plantuml-version'] == '1.2026.10'
    assert commands[0][3] == str(current)

