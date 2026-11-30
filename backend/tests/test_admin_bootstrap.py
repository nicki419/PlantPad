"""Admin bootstrap behaviour on startup.

The first admin is created from PLANTPAD_ADMIN_EMAIL by app.database.init_db().
A password is optional so that Google-only installs have an account for the OAuth
callback to claim; without an email the app must still start, but loudly.
"""
import logging

from fastapi.testclient import TestClient

from app.config import settings
from app.database import get_db


def _users():
    with get_db() as conn:
        return conn.execute(
            'SELECT id, email, display_name, password_hash, role FROM users ORDER BY id'
        ).fetchall()


def test_passwordless_admin_is_created_when_email_is_set(api_app, data_dir, monkeypatch):
    monkeypatch.setattr(settings, 'admin_email', 'Owner@Example.test')
    monkeypatch.setattr(settings, 'admin_password', None)

    with TestClient(api_app) as client:
        users = _users()

        assert len(users) == 1
        admin = users[0]
        assert admin['email'] == 'owner@example.test'  # normalised to lower case
        assert admin['role'] == 'admin'
        assert admin['password_hash'] is None
        assert admin['display_name'] == 'Admin'

        with get_db() as conn:
            project = conn.execute(
                'SELECT id, owner_id FROM projects WHERE owner_id = ?', (admin['id'],)
            ).fetchone()
        assert project is not None, 'the admin needs a personal project to land in'

        # No password yet, so password login must fail as bad credentials (401),
        # not blow up on a NULL hash.
        response = client.post(
            '/api/auth/login',
            json={'email': 'owner@example.test', 'password': 'whatever'},
        )
        assert response.status_code == 401


def test_admin_with_password_can_log_in(api_app, data_dir, monkeypatch):
    monkeypatch.setattr(settings, 'admin_email', 'boss@example.test')
    monkeypatch.setattr(settings, 'admin_password', 'correct-horse-battery')

    with TestClient(api_app) as client:
        response = client.post(
            '/api/auth/login',
            json={'email': 'boss@example.test', 'password': 'correct-horse-battery'},
        )
        assert response.status_code == 200
        assert response.json()['role'] == 'admin'


def test_missing_admin_email_warns_and_still_starts(api_app, data_dir, monkeypatch, caplog):
    monkeypatch.setattr(settings, 'admin_email', None)
    monkeypatch.setattr(settings, 'admin_password', None)

    with caplog.at_level(logging.WARNING, logger='app.database'):
        with TestClient(api_app) as client:
            assert client.get('/api/health').status_code == 200

    assert _users() == []
    assert any('PLANTPAD_ADMIN_EMAIL' in record.getMessage() for record in caplog.records)


def test_bootstrap_is_idempotent_across_restarts(api_app, data_dir, monkeypatch):
    monkeypatch.setattr(settings, 'admin_email', 'once@example.test')
    monkeypatch.setattr(settings, 'admin_password', None)

    with TestClient(api_app):
        pass
    with TestClient(api_app):
        pass

    assert [row['email'] for row in _users()] == ['once@example.test']
