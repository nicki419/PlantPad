"""Tests for downloading a single .puml file.

The app now requires a real session cookie, so each test seeds a user +
project into a throwaway SQLite DB and mints a token with the same helper the
login flow uses. Other test modules reload app modules (config/database/main),
so the fixture re-points `settings` inside every module that holds a reference
instead of patching a single object identity.
"""
import sqlite3
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

import app.admin as admin_module
import app.auth as auth_module
import app.config as config_module
import app.database as database_module
import app.email as email_module
import app.export as export_module
import app.main as main_module
import app.projects as projects_module
import app.renderer as renderer_module
import app.styles as styles_module
import app.workspace as workspace_module
from app.config import Settings

PUML_SOURCE = '@startuml\nAlice -> Bob: hello\n@enduml'
PROJECT_ID = 1

SETTINGS_MODULES = (
    admin_module,
    auth_module,
    config_module,
    database_module,
    email_module,
    export_module,
    main_module,
    projects_module,
    renderer_module,
    styles_module,
    workspace_module,
)


@pytest.fixture
def project_workspace(tmp_path, monkeypatch):
    """Temp data dir with one project, one member and one .puml file."""
    fresh = Settings(
        data_dir=tmp_path,
        jwt_secret='test-secret-for-file-download-endpoint',
        _env_file=None,
    )
    for module in SETTINGS_MODULES:
        monkeypatch.setattr(module, 'settings', fresh, raising=False)
    database_module.init_db()

    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(tmp_path / 'auth.db') as conn:
        conn.execute(
            'INSERT INTO users (id, email, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)',
            (1, 'owner@example.com', 'Owner', 'user', now),
        )
        conn.execute(
            'INSERT INTO users (id, email, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)',
            (2, 'stranger@example.com', 'Stranger', 'user', now),
        )
        conn.execute(
            'INSERT INTO projects (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)',
            (PROJECT_ID, 'Architecture', 1, now),
        )

    diagrams_root = fresh.projects_diagrams_dir(PROJECT_ID)
    (diagrams_root / 'domain').mkdir(parents=True)
    (diagrams_root / 'domain' / 'order.puml').write_text(PUML_SOURCE, encoding='utf-8')
    (diagrams_root / 'domain' / 'notes.txt').write_text('plain notes', encoding='utf-8')
    (diagrams_root / 'domain' / 'my "quoted" diagram.puml').write_text('@startuml\n@enduml', encoding='utf-8')
    return diagrams_root


def _client_for(user_id: int) -> TestClient:
    client = TestClient(main_module.app)
    with database_module.get_db() as conn:
        token, _, _ = auth_module.create_session(conn, user_id, 'web')
    client.cookies.set('plantpad_session', token)
    return client


def test_download_puml_returns_file_with_headers(project_workspace):
    response = _client_for(1).get(
        '/api/files/download',
        params={'path': 'domain/order.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 200
    assert response.content == PUML_SOURCE.encode('utf-8')
    assert response.headers['content-type'] == 'text/plain; charset=utf-8'
    assert response.headers['content-disposition'] == 'attachment; filename="order.puml"'
    assert int(response.headers['content-length']) == len(PUML_SOURCE.encode('utf-8'))


def test_download_sanitizes_unsafe_filename(project_workspace):
    response = _client_for(1).get(
        '/api/files/download',
        params={'path': 'domain/my "quoted" diagram.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 200
    disposition = response.headers['content-disposition']
    assert disposition.startswith('attachment;')
    assert '"quoted"' not in disposition


def test_download_missing_file_returns_404(project_workspace):
    response = _client_for(1).get(
        '/api/files/download',
        params={'path': 'domain/missing.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 404
    assert response.json() == {'detail': 'File not found'}


def test_download_without_session_returns_401(project_workspace):
    response = TestClient(main_module.app).get(
        '/api/files/download',
        params={'path': 'domain/order.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 401
    assert response.json()['detail'] == 'Invalid session'
    assert response.headers['WWW-Authenticate'] == 'Bearer'


def test_download_rejects_non_member(project_workspace):
    response = _client_for(2).get(
        '/api/files/download',
        params={'path': 'domain/order.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 404
    assert response.json()['detail'] == 'Project not found'


def test_download_rejects_non_puml_file(project_workspace):
    response = _client_for(1).get(
        '/api/files/download',
        params={'path': 'domain/notes.txt', 'project': PROJECT_ID},
    )

    assert response.status_code == 400
    assert 'PlantUML' in response.json()['detail']


def test_download_blocks_path_traversal(project_workspace):
    response = _client_for(1).get(
        '/api/files/download',
        params={'path': '../outside.puml', 'project': PROJECT_ID},
    )

    assert response.status_code == 400
    assert response.json()['detail'] == 'Path must stay inside workspace'
