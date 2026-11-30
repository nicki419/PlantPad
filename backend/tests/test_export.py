from subprocess import CompletedProcess

from app.config import settings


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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml', 'options': {'scale': 3}},
    )

    assert response.status_code == 422


def test_export_pdf_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')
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
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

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
