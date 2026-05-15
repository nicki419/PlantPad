"""Tests for admin storage endpoints.

Note: auth (Plan A) is not yet implemented. The require_admin dependency is a
stub that always grants access. These tests verify endpoint shape and logic.
When real auth is added, update the fixture to inject a session/token header.
"""
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def _client_with_data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    return TestClient(app)


def test_storage_stats_returns_data(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_AUTH_STUB_ENABLED", "1")
    client = _client_with_data_dir(tmp_path, monkeypatch)

    # Create a user directory with a couple of diagram files
    diagrams_dir = tmp_path / 'users' / '1' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'hello.puml').write_text('@startuml\n@enduml', encoding='utf-8')
    (diagrams_dir / 'world.puml').write_text('@startuml\nAlice -> Bob\n@enduml', encoding='utf-8')

    r = client.get('/api/admin/storage')
    assert r.status_code == 200
    data = r.json()
    assert 'users' in data
    assert 'total_bytes' in data
    assert isinstance(data['users'], list)
    assert len(data['users']) == 1
    user_entry = data['users'][0]
    assert user_entry['user_id'] == 1
    assert user_entry['file_count'] == 2
    assert user_entry['total_bytes'] > 0
    assert data['total_bytes'] == user_entry['total_bytes']


def test_storage_stats_empty_when_no_users(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_AUTH_STUB_ENABLED", "1")
    client = _client_with_data_dir(tmp_path, monkeypatch)
    # No users directory at all
    r = client.get('/api/admin/storage')
    assert r.status_code == 200
    data = r.json()
    assert data['users'] == []
    assert data['total_bytes'] == 0


def test_admin_list_files_returns_tree(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_AUTH_STUB_ENABLED", "1")
    client = _client_with_data_dir(tmp_path, monkeypatch)
    diagrams_dir = tmp_path / 'users' / '2' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'arch.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = client.get('/api/admin/files', params={'user_id': 2})
    assert r.status_code == 200
    tree = r.json()
    assert isinstance(tree, list)
    assert any(node['name'] == 'arch.puml' for node in tree)


def test_admin_delete_file_removes_it(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_AUTH_STUB_ENABLED", "1")
    client = _client_with_data_dir(tmp_path, monkeypatch)
    diagrams_dir = tmp_path / 'users' / '3' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'to_delete.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = client.delete('/api/admin/files', params={'user_id': 3, 'path': 'to_delete.puml'})
    assert r.status_code == 200
    assert r.json() == {'ok': True}
    assert not (diagrams_dir / 'to_delete.puml').exists()


def test_admin_delete_folder_removes_it(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_AUTH_STUB_ENABLED", "1")
    client = _client_with_data_dir(tmp_path, monkeypatch)
    folder = tmp_path / 'users' / '4' / 'diagrams' / 'myfolder'
    folder.mkdir(parents=True)
    (folder / 'nested.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = client.delete('/api/admin/folders', params={'user_id': 4, 'path': 'myfolder'})
    assert r.status_code == 200
    assert r.json() == {'ok': True}
    assert not folder.exists()


def test_admin_endpoints_blocked_without_stub(tmp_path, monkeypatch):
    """Verify admin endpoints are not open when the auth stub env var is absent."""
    monkeypatch.delenv("ADMIN_AUTH_STUB_ENABLED", raising=False)
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    client = TestClient(app)
    r = client.get('/api/admin/storage')
    assert r.status_code in (401, 403, 501), f"Expected auth failure, got {r.status_code}"


def test_init_db_creates_tables(tmp_path, monkeypatch):
    monkeypatch.setenv('PLANTPAD_DATA_DIR', str(tmp_path))
    import importlib
    from app import database
    importlib.reload(database)
    database.init_db()
    import sqlite3
    conn = sqlite3.connect(str(tmp_path / 'auth.db'))
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    assert 'users' in tables
    assert 'invites' in tables
    assert 'sessions' in tables
    conn.close()


def test_config_requires_jwt_secret(monkeypatch):
    monkeypatch.delenv('PLANTPAD_JWT_SECRET', raising=False)
    import importlib
    from app import config
    importlib.reload(config)
    assert config.settings.jwt_secret is None


import pytest
from fastapi.testclient import TestClient

@pytest.fixture
def auth_app(tmp_path, monkeypatch):
    monkeypatch.setenv('PLANTPAD_DATA_DIR', str(tmp_path))
    monkeypatch.setenv('PLANTPAD_JWT_SECRET', 'test-secret-32-chars-long-minimum!')
    monkeypatch.setenv('ADMIN_AUTH_STUB_ENABLED', '1')
    import importlib
    from app import config, database, main
    importlib.reload(config)
    importlib.reload(database)
    importlib.reload(main)
    database.init_db()
    return TestClient(main.app)

def test_login_returns_401_for_unknown_user(auth_app):
    resp = auth_app.post('/api/auth/login', json={'email': 'x@x.com', 'password': 'bad'})
    assert resp.status_code == 401

def test_me_returns_401_when_not_logged_in(auth_app):
    resp = auth_app.get('/api/auth/me')
    assert resp.status_code == 401

def test_invite_requires_admin(auth_app):
    resp = auth_app.post('/api/admin/users/invite', json={'email': 'new@test.com', 'role': 'user'})
    assert resp.status_code == 401  # not logged in

def test_list_users_requires_admin(auth_app):
    resp = auth_app.get('/api/admin/users')
    assert resp.status_code == 401
