import sqlite3
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from test_microsoft_auth import (
    ROOT, assert_error, callback, configured, mock_microsoft, signing_key, start,
)

from app import auth

from app.config import settings
from app.database import get_db, init_db


ALIAS = 'alternate@example.test'


@pytest.fixture
def admin_account(admin_client):
    return admin_client.get('/api/auth/me').json()


@pytest.fixture
def emails_url(admin_account):
    return f"/api/admin/users/{admin_account['id']}/emails"


def test_backfills_existing_primary_email_without_rewriting_it(data_dir):
    data_dir.mkdir()
    now = datetime.now(UTC).isoformat()
    with get_db() as conn:
        conn.execute('''CREATE TABLE users (
            id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT,
            role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL, last_login TEXT
        )''')
        conn.execute('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)',
                     (17, 'Legacy@Example.Test', now))

    init_db()
    init_db()

    with get_db() as conn:
        assert conn.execute('SELECT email FROM users WHERE id = 17').fetchone()[0] == 'Legacy@Example.Test'
        assert [tuple(row) for row in conn.execute('SELECT * FROM user_emails')] == [
            (17, 'legacy@example.test', now),
        ]


def test_admin_can_list_add_and_remove_alias(admin_client, admin_account, emails_url):
    primary = {'email': admin_account['email'], 'primary': True}
    alias = {'email': ALIAS, 'primary': False}
    assert admin_client.get(emails_url).json() == [primary]
    result = admin_client.post(emails_url, json={'email': f'  {ALIAS.upper()}  '})
    assert result.status_code == 201
    assert result.json() == alias
    assert admin_client.get(emails_url).json() == [primary, alias]
    assert admin_client.delete(emails_url, params={'email': ALIAS.upper()}).json() == {'ok': True}
    assert admin_client.get(emails_url).json() == [primary]
    assert admin_client.delete(emails_url, params={'email': ALIAS}).status_code == 404


def test_add_alias_rejects_addresses_already_in_use(admin_client, user_client, admin_account, emails_url):
    user_email = user_client.get('/api/auth/me').json()['email']
    for email in (admin_account['email'], user_email):
        assert admin_client.post(emails_url, json={'email': email.upper()}).status_code == 409
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    assert admin_client.post(emails_url, json={'email': ALIAS.upper()}).status_code == 409
    user_id = user_client.get('/api/auth/me').json()['id']
    assert admin_client.post(f'/api/admin/users/{user_id}/emails', json={'email': ALIAS}).status_code == 409


@pytest.mark.parametrize('password', [None, 'unused-invite-password'])
def test_cannot_invite_an_alias(admin_client, emails_url, password):
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    result = admin_client.post('/api/admin/users/invite', json={'email': ALIAS.upper(), 'password': password})
    assert result.status_code == 409


def test_cannot_accept_an_invite_after_email_becomes_an_alias(admin_client, emails_url):
    invite = admin_client.post('/api/admin/users/invite', json={'email': ALIAS})
    assert invite.status_code == 201
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    result = admin_client.post('/api/auth/accept-invite', json={
        'token': invite.json()['token'], 'password': 'unused-invite-password',
    })
    assert result.status_code == 409


def test_alias_api_validates_email_and_protects_primary(admin_client, admin_account, emails_url):
    assert admin_client.post(emails_url, json={'email': 'not-an-email'}).status_code == 400
    result = admin_client.delete(emails_url, params={'email': admin_account['email'].upper()})
    assert result.status_code == 400


@pytest.mark.parametrize('method', ['GET', 'POST', 'DELETE'])
def test_alias_api_returns_404_for_unknown_user(admin_client, method):
    result = admin_client.request(method, '/api/admin/users/9999/emails',
                                  json={'email': ALIAS}, params={'email': ALIAS})
    assert result.status_code == 404
    assert result.json() == {'detail': 'User not found'}


@pytest.mark.parametrize('method', ['GET', 'POST', 'DELETE'])
def test_alias_api_requires_admin(user_client, method):
    user_id = user_client.get('/api/auth/me').json()['id']
    result = user_client.request(method, f'/api/admin/users/{user_id}/emails',
                                 json={'email': ALIAS}, params={'email': ALIAS})
    assert result.status_code == 403


def test_deleting_a_user_cascades_to_aliases(admin_client, user_client):
    user_id = user_client.get('/api/auth/me').json()['id']
    user_url = f'/api/admin/users/{user_id}'
    init_db()  # Backfill the regular user's primary email too.
    assert admin_client.post(f'{user_url}/emails', json={'email': ALIAS}).status_code == 201
    with get_db() as conn:
        assert conn.execute('SELECT count(*) FROM user_emails WHERE user_id = ?', (user_id,)).fetchone()[0] == 2
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute('INSERT INTO user_emails VALUES (?, ?, ?)',
                         (user_id, ALIAS.upper(), datetime.now(UTC).isoformat()))
    assert admin_client.delete(user_url).status_code == 200
    with get_db() as conn:
        assert conn.execute('SELECT * FROM user_emails WHERE user_id = ?', (user_id,)).fetchall() == []


def _clear_bootstrap_session(user_id):
    # Bootstrap uses a real login; isolate first sign-in from its same-second JWT.
    with get_db() as conn:
        conn.execute('DELETE FROM sessions WHERE user_id = ?', (user_id,))


def test_password_login_accepts_alias(admin_client, anonymous_client, admin_account, emails_url):
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    _clear_bootstrap_session(admin_account['id'])
    result = anonymous_client.post('/api/auth/login', json={
        'email': f'  {ALIAS.upper()}  ', 'password': settings.admin_password,
    })
    assert result.status_code == 200
    assert result.json()['id'] == admin_account['id']
    assert result.json()['email'] == admin_account['email']


def test_two_microsoft_alias_subjects_sign_in_without_binding_a_subject(
    admin_client, anonymous_client, admin_account, emails_url, mock_microsoft, monkeypatch,
):
    monkeypatch.setattr(settings, 'app_url', ROOT + '/')
    second_alias = 'second@example.test'
    for address in (ALIAS, second_alias):
        assert admin_client.post(emails_url, json={'email': address}).status_code == 201

    for address, subject in ((ALIAS, 'subject-one'), (second_alias, 'subject-two')):
        _, params = start(anonymous_client)
        mock_microsoft(params, email=address.upper(), sub=subject)
        assert callback(anonymous_client, params).headers['location'] == ROOT + '/'
        me = anonymous_client.get('/api/auth/me').json()
        assert (me['id'], me['email'], me['role']) == (admin_account['id'], admin_account['email'], 'admin')
        headers = {'X-CSRF-Token': anonymous_client.cookies['plantpad_csrf']}
        assert anonymous_client.post('/api/auth/logout', headers=headers).status_code == 200

    # An alias grants a session but never creates or replaces a permanent provider link.
    with get_db() as conn:
        assert [row['microsoft_id'] for row in conn.execute('SELECT microsoft_id FROM users')] == [None]

    # Once a subject is bound, a different subject cannot take the account through an alias.
    with get_db() as conn:
        conn.execute('UPDATE users SET microsoft_id = ? WHERE id = ?', ('primary-subject', admin_account['id']))
    _, params = start(anonymous_client)
    mock_microsoft(params, email=ALIAS, sub='subject-three')
    assert_error(callback(anonymous_client, params), 'invalid_state')

    assert admin_client.delete(emails_url, params={'email': ALIAS}).status_code == 200
    _, params = start(anonymous_client)
    mock_microsoft(params, email=ALIAS, sub='subject-one')
    assert_error(callback(anonymous_client, params), 'not_invited')
    with get_db() as conn:
        assert [row['microsoft_id'] for row in conn.execute('SELECT microsoft_id FROM users')] == ['primary-subject']


def test_google_alias_sign_in_lands_on_existing_account(
    admin_client, anonymous_client, admin_account, emails_url, monkeypatch,
):
    monkeypatch.setattr(settings, 'app_url', ROOT + '/')
    monkeypatch.setattr(settings, 'google_client_id', 'test-client-id')
    monkeypatch.setattr(settings, 'google_client_secret', 'test-client-secret')
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    _clear_bootstrap_session(admin_account['id'])

    def handler(request):
        if request.method == 'POST':
            assert str(request.url) == auth.GOOGLE_TOKEN_URL
            return httpx.Response(200, json={'access_token': 'test-access-token'})
        assert str(request.url) == auth.GOOGLE_USERINFO_URL
        return httpx.Response(200, json={'email': ALIAS.upper(), 'email_verified': True, 'sub': 'google-subject'})

    async_client = httpx.AsyncClient
    monkeypatch.setattr(auth.httpx, 'AsyncClient',
                        lambda **kwargs: async_client(transport=httpx.MockTransport(handler), **kwargs))
    url = anonymous_client.get('/api/auth/google/url').json()['url']
    state, = parse_qs(urlsplit(url).query)['state']
    result = anonymous_client.get('/api/auth/google/callback', params={'code': 'abc', 'state': state},
                                  follow_redirects=False)
    assert result.headers['location'] == ROOT
    me = anonymous_client.get('/api/auth/me').json()
    assert (me['id'], me['email'], me['role']) == (admin_account['id'], admin_account['email'], 'admin')
    with get_db() as conn:
        assert [row['google_id'] for row in conn.execute('SELECT google_id FROM users')] == [None]


def test_google_alias_cannot_take_an_account_bound_to_another_subject(
    admin_client, anonymous_client, admin_account, emails_url, monkeypatch,
):
    monkeypatch.setattr(settings, 'app_url', ROOT + '/')
    monkeypatch.setattr(settings, 'google_client_id', 'test-client-id')
    monkeypatch.setattr(settings, 'google_client_secret', 'test-client-secret')
    assert admin_client.post(emails_url, json={'email': ALIAS}).status_code == 201
    with get_db() as conn:
        conn.execute('UPDATE users SET google_id = ? WHERE id = ?', ('owner-subject', admin_account['id']))
    _clear_bootstrap_session(admin_account['id'])

    def handler(request):
        if request.method == 'POST':
            return httpx.Response(200, json={'access_token': 'test-access-token'})
        return httpx.Response(200, json={'email': ALIAS, 'email_verified': True, 'sub': 'other-subject'})

    async_client = httpx.AsyncClient
    monkeypatch.setattr(auth.httpx, 'AsyncClient',
                        lambda **kwargs: async_client(transport=httpx.MockTransport(handler), **kwargs))
    url = anonymous_client.get('/api/auth/google/url').json()['url']
    state, = parse_qs(urlsplit(url).query)['state']
    result = anonymous_client.get('/api/auth/google/callback', params={'code': 'abc', 'state': state},
                                  follow_redirects=False)
    assert result.headers['location'] == f'{ROOT}/?auth_error=account_conflict'
    assert anonymous_client.get('/api/auth/me').status_code == 401
    with get_db() as conn:
        assert conn.execute('SELECT google_id FROM users WHERE id = ?',
                            (admin_account['id'],)).fetchone()[0] == 'owner-subject'
