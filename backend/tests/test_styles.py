import pytest
from fastapi.testclient import TestClient
from datetime import datetime, timezone
from passlib.context import CryptContext

@pytest.fixture
def style_app(tmp_path, monkeypatch):
    monkeypatch.setenv('PLANTPAD_DATA_DIR', str(tmp_path))
    monkeypatch.setenv('PLANTPAD_JWT_SECRET', 'test-secret-32-chars-long-minimum!')
    monkeypatch.setenv('PLANTPAD_AUTH_ENABLED', 'true')
    import importlib
    from app import config, database, main
    importlib.reload(config)
    importlib.reload(database)
    importlib.reload(main)
    database.init_db()
    ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')
    with database.get_db() as conn:
        conn.execute(
            "INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
            ('user@test.com', 'User', ctx.hash('pass'), 'user', datetime.now(timezone.utc).isoformat())
        )
    return TestClient(main.app)

def test_create_and_list_styles(style_app):
    login = style_app.post('/api/auth/login', json={'email': 'user@test.com', 'password': 'pass'})
    assert login.status_code == 200
    r = style_app.post('/api/styles', json={'name': 'My Style', 'source': 'skinparam shadowing false', 'description': 'test'})
    assert r.status_code == 201
    assert r.json()['name'] == 'My Style'
    r2 = style_app.get('/api/styles')
    assert len(r2.json()) >= 1

def test_style_requires_auth(style_app):
    from fastapi.testclient import TestClient
    from app import main
    fresh = TestClient(main.app, cookies={})
    r = fresh.get('/api/styles')
    assert r.status_code == 401
