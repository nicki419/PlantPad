from subprocess import CompletedProcess

from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def test_render_svg_returns_svg(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    def fake_run(args, **kwargs):
        out_file = args[-1].replace('.puml', '.svg')
        with open(out_file, 'w', encoding='utf-8') as handle:
            handle.write('<svg width="120" height="80"><text>ok</text></svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = TestClient(app).post('/api/render/svg', json={'source': '@startuml\nAlice -> Bob\n@enduml', 'filename': 'demo.puml'})

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is True
    assert payload['svg'].startswith('<svg')
    assert payload['width'] == 120
    assert payload['height'] == 80
    assert payload['render_ms'] >= 0


def test_render_svg_reports_plantuml_errors(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    monkeypatch.setattr(settings, 'plantuml_jar_path', '/opt/plantuml/plantuml.jar')

    def fake_run(args, **kwargs):
        return CompletedProcess(args=args, returncode=1, stdout='', stderr='Syntax Error? line 2')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = TestClient(app).post('/api/render/svg', json={'source': '@startuml\nbad', 'filename': 'bad.puml'})

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] is False
    assert payload['error'] == 'PlantUML render failed'
    assert payload['line'] == 2
    assert 'Syntax Error' in payload['details']


def test_render_svg_rejects_oversized_source(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    monkeypatch.setattr(settings, 'max_source_bytes', 8)

    response = TestClient(app).post('/api/render/svg', json={'source': '@startuml\nAlice -> Bob\n@enduml', 'filename': 'big.puml'})

    assert response.status_code == 413
