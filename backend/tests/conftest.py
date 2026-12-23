import logging
from datetime import UTC, datetime
from secrets import token_urlsafe

import pytest
from fastapi.testclient import TestClient

from app.auth import pwd_ctx
from app.config import settings
from app.database import get_db


@pytest.fixture(scope='session')
def api_app(tmp_path_factory):
    # The assets mount is decided at import time, before per-test settings apply.
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(settings, 'static_dir', tmp_path_factory.mktemp('app') / 'static')
        from app.main import app

    return app


@pytest.fixture
def caplog(caplog, api_app):
    # App records stop at the package logger rather than reaching pytest's root handler.
    logger = logging.getLogger('app')
    logger.addHandler(caplog.handler)
    try:
        yield caplog
    finally:
        logger.removeHandler(caplog.handler)


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    root = tmp_path / 'data'
    monkeypatch.setattr(settings, 'data_dir', root)
    monkeypatch.setattr(settings, 'plantuml_jar_dir', root.parent / 'jars')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(root.parent / 'jars' / 'missing-plantuml.jar'))
    monkeypatch.setattr(settings, 'static_dir', tmp_path / 'static')
    monkeypatch.setattr(settings, 'jwt_secret', token_urlsafe(32))
    monkeypatch.setattr(settings, 'auth_enabled', True)
    monkeypatch.setattr(settings, 'admin_email', None)
    monkeypatch.setattr(settings, 'admin_password', None)
    monkeypatch.setattr(settings, 'default_user_id', 1)
    return root


@pytest.fixture
def anonymous_client(api_app, data_dir):
    with TestClient(api_app) as client:
        yield client


@pytest.fixture
def admin_client(api_app, data_dir, monkeypatch):
    credentials = {'email': 'admin@example.test', 'password': token_urlsafe(24)}
    monkeypatch.setattr(settings, 'admin_email', credentials['email'])
    monkeypatch.setattr(settings, 'admin_password', credentials['password'])

    # Startup bootstraps the admin in this test's database. Log in normally so
    # the client receives the real session cookie and uses the real dependencies.
    with TestClient(api_app) as client:
        _login(client, credentials, 'admin')
        yield client


def _login(client, credentials, role):
    response = client.post('/api/auth/login', json=credentials)
    assert response.status_code == 200, response.text
    assert response.json()['role'] == role
    assert 'plantpad_session' in client.cookies
    client.headers['X-CSRF-Token'] = client.cookies['plantpad_csrf']


@pytest.fixture
def user_client(api_app, data_dir):
    credentials = {'email': 'user@example.test', 'password': token_urlsafe(24)}
    with TestClient(api_app) as client:
        with get_db() as conn:
            conn.execute(
                'INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)',
                (credentials['email'], pwd_ctx.hash(credentials['password']), 'user', datetime.now(UTC).isoformat()),
            )
        _login(client, credentials, 'user')
        yield client


@pytest.fixture
def existing_user_without_avatar(anonymous_client):
    """An already-registered user with no stored custom avatar URL.

    Starts the app (and therefore the database schema) through the shared
    anonymous client, then inserts a legacy-style account with a blank avatar
    column. Tests can reuse this state to verify read-time Gravatar fallback.
    """
    credentials = {'email': 'existing.user@example.test', 'password': token_urlsafe(24)}
    with get_db() as conn:
        user_id = conn.execute(
            'INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)',
            (credentials['email'], pwd_ctx.hash(credentials['password']), 'user', datetime.now(UTC).isoformat()),
        ).lastrowid
    return {'id': user_id, **credentials}


@pytest.fixture
def project_id(admin_client):
    response = admin_client.post('/api/projects', json={'name': 'Test workspace'})
    assert response.status_code == 201, response.text
    return response.json()['id']


@pytest.fixture
def project_diagrams(data_dir, project_id):
    return data_dir / 'projects' / str(project_id) / 'diagrams'
