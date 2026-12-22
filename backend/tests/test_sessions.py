import hashlib
import sqlite3
from datetime import UTC, datetime, timedelta
from http.cookies import SimpleCookie
from typing import Literal
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt

from app import auth
from app.config import settings
from app.database import get_db, init_db

SESSION = '/api/auth/session'
MCP_TOKEN = SESSION + '/mcp-token'
SESSIONS = '/api/auth/sessions'
COOKIE = 'plantpad_session'
CSRF = 'plantpad_csrf'
CSRF_HEADER = 'X-CSRF-Token'
TTL = 14400


def _login(client: TestClient):
    return client.post('/api/auth/login', json={'email': settings.admin_email, 'password': settings.admin_password})


def _assert_unauthorized(response, detail: str = 'Invalid session') -> None:
    assert response.status_code == 401
    assert response.headers['WWW-Authenticate'] == 'Bearer'
    assert response.json() == {'detail': detail}


def _mint(client: TestClient) -> dict:
    response = client.post(MCP_TOKEN)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    return response.json()


def _mint_with_ttl(client: TestClient, ttl_seconds: int) -> dict:
    response = client.post(MCP_TOKEN, json={'ttl_seconds': ttl_seconds})
    assert response.status_code == 200, response.text
    assert response.headers['Cache-Control'] == 'no-store'
    return response.json()


def _bearer(token: str) -> dict[str, str]:
    return {'Authorization': f'Bearer {token}'}


def _replace_session_timestamp(session_id: int, column: Literal['created_at', 'expires_at'], value: datetime) -> None:
    query = {'created_at': 'UPDATE sessions SET created_at = ? WHERE id = ?',
             'expires_at': 'UPDATE sessions SET expires_at = ? WHERE id = ?'}[column]
    with get_db() as conn:
        conn.execute(query, (value.isoformat(), session_id))


def test_login_sets_four_hour_cookies_without_exposing_credentials(admin_client: TestClient) -> None:
    response = _login(admin_client)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    cookies = SimpleCookie()
    for value in response.headers.get_list('Set-Cookie'):
        cookies.load(value)
    for name in (COOKIE, CSRF):
        assert cookies[name]['max-age'] == str(TTL)
        assert cookies[name]['samesite'].lower() == 'lax'
        assert cookies[name]['path'] == '/'
    assert cookies[COOKIE]['httponly']
    assert not cookies[CSRF]['httponly']
    body = response.json()
    assert body['csrf_token'] == cookies[CSRF].value
    assert body['session_ttl_seconds'] == TTL
    assert datetime.fromisoformat(body['expires_at']) > datetime.now(UTC)
    assert set(body) == {
        'id', 'email', 'display_name', 'role', 'has_password', 'has_google', 'avatar_url',
        'csrf_token', 'expires_at', 'session_ttl_seconds',
    }
    with get_db() as conn:
        password_hash = conn.execute('SELECT password_hash FROM users WHERE id = ?', (body['id'],)).fetchone()[0]
    for secret in (cookies[COOKIE].value, hashlib.sha256(cookies[COOKIE].value.encode()).hexdigest(),
                   settings.jwt_secret, password_hash):
        assert secret is not None and secret not in response.text


@pytest.mark.parametrize(('app_url', 'override', 'secure'), [
    ('https://testserver', None, True), ('http://testserver', True, True), ('https://testserver', False, False),
])
def test_cookie_secure_flags_apply_to_set_and_delete(
    admin_client: TestClient, api_app: FastAPI, monkeypatch: pytest.MonkeyPatch,
    app_url: str, override: bool | None, secure: bool,
) -> None:
    monkeypatch.setattr(settings, 'app_url', app_url)
    monkeypatch.setattr(settings, 'session_cookie_secure', override)
    with TestClient(api_app, base_url='https://testserver') as browser:
        login = _login(browser)
        logout = browser.post('/api/auth/logout', headers={CSRF_HEADER: browser.cookies[CSRF]})
    for response in (login, logout):
        assert response.status_code == 200
        cookies = SimpleCookie()
        for value in response.headers.get_list('Set-Cookie'):
            cookies.load(value)
        assert bool(cookies[COOKIE]['secure']) == bool(cookies[CSRF]['secure']) == secure
        assert cookies[COOKIE]['path'] == cookies[CSRF]['path'] == '/'
        assert cookies[COOKIE]['samesite'] == cookies[CSRF]['samesite'] == 'lax'
        assert cookies[COOKIE]['httponly'] and not cookies[CSRF]['httponly']


def test_csrf_endpoint_sets_cookie_then_reuses_it(anonymous_client: TestClient) -> None:
    first = anonymous_client.get('/api/auth/csrf')
    second = anonymous_client.get('/api/auth/csrf')
    assert first.status_code == second.status_code == 200
    assert first.headers['Cache-Control'] == second.headers['Cache-Control'] == 'no-store'
    assert first.json() == second.json()
    assert first.json()['csrf_token'] == anonymous_client.cookies[CSRF]
    assert datetime.fromisoformat(first.json()['expires_at']) > datetime.now(UTC)
    assert 'Set-Cookie' not in second.headers


def test_session_introspection_reports_context_and_records_last_seen(admin_client: TestClient) -> None:
    response = admin_client.get(SESSION)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    body = response.json()
    assert body['authenticated'] is True
    assert body['user'] == admin_client.get('/api/auth/me').json()
    session = body['session']
    assert (session['kind'], session['auth_via'], session['ttl_seconds']) == ('web', 'cookie', TTL)
    issued, expires = (datetime.fromisoformat(session[key]) for key in ('issued_at', 'expires_at'))
    assert expires - issued == timedelta(seconds=TTL)
    assert 0 < session['remaining_seconds'] <= TTL
    assert admin_client.get('/api/auth/config').json()['session_ttl_seconds'] == TTL
    with get_db() as conn:
        row = conn.execute('SELECT last_seen_at, user_agent FROM sessions WHERE id = ?', (session['id'],)).fetchone()
    assert issued <= datetime.fromisoformat(row['last_seen_at']) < expires
    assert row['user_agent'] == admin_client.headers['User-Agent']


def test_configured_ttl_applies_to_web_and_mcp_sessions(admin_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, 'session_ttl_seconds', 900)
    login = _login(admin_client)
    assert login.status_code == 200
    admin_client.headers[CSRF_HEADER] = admin_client.cookies[CSRF]
    assert login.json()['session_ttl_seconds'] == 900
    assert admin_client.get(SESSION).json()['session']['ttl_seconds'] == 900
    assert admin_client.get('/api/auth/config').json()['session_ttl_seconds'] == 900
    assert _mint(admin_client)['ttl_seconds'] == 900


def test_missing_credentials_return_a_bearer_challenge(anonymous_client: TestClient) -> None:
    _assert_unauthorized(anonymous_client.get(SESSION))


def test_mcp_token_authenticates_cookieless_client(admin_client: TestClient, anonymous_client: TestClient) -> None:
    token = _mint(admin_client)
    assert token == {
        'token': token['token'], 'token_type': 'Bearer', 'audience': 'plantpad-mcp',
        'expires_at': token['expires_at'], 'ttl_seconds': TTL, 'usage': 'Authorization: Bearer <token>',
    }
    response = anonymous_client.get(SESSION, headers=_bearer(token['token']))
    assert response.status_code == 200
    assert not anonymous_client.cookies
    session = response.json()['session']
    assert (session['kind'], session['auth_via'], session['expires_at']) == ('mcp', 'bearer', token['expires_at'])
    assert admin_client.get(SESSION, headers=_bearer(token['token'])).json()['session']['id'] == session['id']


@pytest.mark.parametrize('authorization', ['Bearer invalid', 'Bearer', 'Basic invalid', ''])
def test_invalid_authorization_does_not_fall_back_to_cookie(admin_client: TestClient, authorization: str) -> None:
    _assert_unauthorized(admin_client.get(SESSION, headers={'Authorization': authorization}))


def test_logout_revokes_the_cookie_on_the_server(admin_client: TestClient, api_app: FastAPI) -> None:
    old_token = admin_client.cookies[COOKIE]
    logout = admin_client.post('/api/auth/logout')
    assert logout.status_code == 200
    with TestClient(api_app, cookies={COOKIE: old_token}) as replay:
        _assert_unauthorized(replay.get('/api/auth/me'))
        _assert_unauthorized(replay.get(SESSION))
    assert logout.json() == {'ok': True, 'revoked': True}
    assert COOKIE not in admin_client.cookies
    assert CSRF not in admin_client.cookies


@pytest.mark.parametrize(('column', 'age'), [('expires_at', 1), ('created_at', TTL + 1)])
def test_database_timestamps_expire_still_valid_jwt(
    admin_client: TestClient, column: Literal['created_at', 'expires_at'], age: int,
) -> None:
    session = admin_client.get(SESSION).json()['session']
    _replace_session_timestamp(session['id'], column, datetime.now(UTC) - timedelta(seconds=age))
    _assert_unauthorized(admin_client.get(SESSION), 'Session expired')


def test_expired_jwt_is_rejected_even_with_active_database_row(admin_client: TestClient) -> None:
    old_token = admin_client.cookies[COOKIE]
    assert settings.jwt_secret is not None
    claims = jwt.decode(old_token, settings.jwt_secret, algorithms=['HS256'])
    claims['exp'] = datetime.now(UTC) - timedelta(seconds=30)
    expired_token = jwt.encode(claims, settings.jwt_secret, algorithm='HS256')
    with get_db() as conn:
        conn.execute('UPDATE sessions SET token_hash = ? WHERE token_hash = ?',
                     tuple(hashlib.sha256(token.encode()).hexdigest() for token in (expired_token, old_token)))
    _assert_unauthorized(admin_client.get(SESSION, headers=_bearer(expired_token)), 'Session expired')


def test_token_kind_must_match_database(admin_client: TestClient) -> None:
    session = admin_client.get(SESSION).json()['session']
    with get_db() as conn:
        conn.execute("UPDATE sessions SET kind = 'mcp' WHERE id = ?", (session['id'],))
    _assert_unauthorized(admin_client.get(SESSION))


def test_cookie_post_requires_matching_csrf_header(admin_client: TestClient) -> None:
    del admin_client.headers[CSRF_HEADER]
    for headers in ({}, {CSRF_HEADER: 'incorrect'}):
        response = admin_client.post(MCP_TOKEN, headers=headers)
        assert response.status_code == 403
        assert response.json() == {'detail': 'CSRF token missing or invalid'}
    assert admin_client.get(SESSION).status_code == 200
    assert admin_client.post('/not-api').status_code == 405
    assert admin_client.post(MCP_TOKEN, headers={CSRF_HEADER: admin_client.cookies[CSRF]}).status_code == 200


def test_bearer_post_with_no_csrf_header_succeeds(admin_client: TestClient, anonymous_client: TestClient) -> None:
    token = _mint(admin_client)['token']
    response = anonymous_client.post(MCP_TOKEN, headers=_bearer(token))
    assert response.status_code == 200
    assert not anonymous_client.cookies
    assert response.json()['token'] != token


def test_lists_and_revokes_sessions_for_own_user(admin_client: TestClient, user_client: TestClient) -> None:
    mcp_token = _mint(admin_client)['token']
    mcp_headers = _bearer(mcp_token)
    own_id = admin_client.get(SESSION).json()['session']['id']
    mcp_id = admin_client.get(SESSION, headers=mcp_headers).json()['session']['id']
    foreign_id = user_client.get(SESSION).json()['session']['id']
    expired_id = admin_client.get(SESSION, headers=_bearer(_mint(admin_client)['token'])).json()['session']['id']
    _replace_session_timestamp(expired_id, 'created_at', datetime.now(UTC) - timedelta(seconds=TTL + 1))
    response = admin_client.get(SESSIONS)
    assert response.status_code == 200
    rows = response.json()
    assert {row['id']: (row['kind'], row['current']) for row in rows} == {
        own_id: ('web', True), mcp_id: ('mcp', False),
    }
    assert all(set(row) == {'id', 'kind', 'created_at', 'expires_at', 'current'} for row in rows)
    assert admin_client.delete(f'{SESSIONS}/{foreign_id}').status_code == 404
    assert admin_client.delete(f'{SESSIONS}/{mcp_id}').status_code == 200
    _assert_unauthorized(admin_client.get(SESSION, headers=mcp_headers))
    assert [row['id'] for row in admin_client.get(SESSIONS).json()] == [own_id]
    assert admin_client.delete(f'{SESSIONS}/{own_id}').status_code == 200
    _assert_unauthorized(admin_client.get(SESSION))


def test_password_change_keeps_current_session_only(admin_client: TestClient, anonymous_client: TestClient) -> None:
    mcp_token = _mint(admin_client)['token']
    assert _login(anonymous_client).status_code == 200
    change = admin_client.patch('/api/auth/me', json={
        'current_password': settings.admin_password, 'new_password': 'replacement-password',
    })
    assert change.status_code == 200
    assert admin_client.get(SESSION).status_code == 200
    _assert_unauthorized(anonymous_client.get(SESSION))
    _assert_unauthorized(anonymous_client.get(SESSION, headers=_bearer(mcp_token)))


def test_password_reset_revokes_all_old_sessions_and_issues_a_new_one(
    admin_client: TestClient, anonymous_client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    mcp_token = _mint(admin_client)['token']
    reset_links: list[str] = []
    monkeypatch.setattr(auth, 'send_password_reset', lambda email, url: reset_links.append(url))
    assert _login(anonymous_client).status_code == 200
    assert anonymous_client.post('/api/auth/password-reset/request', json={'email': settings.admin_email}).status_code == 200
    reset_token = parse_qs(urlsplit(reset_links[0]).query)['token'][0]
    complete = anonymous_client.post('/api/auth/password-reset/complete', json={
        'token': reset_token, 'new_password': 'replacement-password',
    })
    assert complete.status_code == 200
    assert complete.headers['Cache-Control'] == 'no-store'
    assert set(complete.cookies.keys()) == {COOKIE, CSRF}
    assert anonymous_client.get(SESSION).json()['session']['ttl_seconds'] == TTL
    _assert_unauthorized(admin_client.get(SESSION))
    _assert_unauthorized(admin_client.get(SESSION, headers=_bearer(mcp_token)))


def test_login_prunes_expired_and_revoked_rows(admin_client: TestClient, anonymous_client: TestClient) -> None:
    mcp_token = _mint(admin_client)['token']
    revoked_id = admin_client.get(SESSION, headers=_bearer(mcp_token)).json()['session']['id']
    assert admin_client.delete(f'{SESSIONS}/{revoked_id}').status_code == 200
    expired_id = admin_client.get(SESSION).json()['session']['id']
    _replace_session_timestamp(expired_id, 'expires_at', datetime.now(UTC) - timedelta(seconds=1))
    assert _login(anonymous_client).status_code == 200
    with get_db() as conn:
        assert conn.execute('SELECT id FROM sessions WHERE id IN (?, ?)', (expired_id, revoked_id)).fetchall() == []


def test_session_columns_and_index_migrate_existing_database(data_dir) -> None:
    data_dir.mkdir()
    with get_db() as conn:
        conn.execute('''CREATE TABLE sessions (
            id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL, expires_at TEXT NOT NULL
        )''')
        now = datetime.now(UTC).isoformat()
        conn.execute('INSERT INTO sessions VALUES (1, 1, ?, ?, ?)', ('legacy-hash', now, now))
    init_db()
    init_db()
    with get_db() as conn:
        row = conn.execute(
            'SELECT kind, revoked_at, last_seen_at, user_agent, ttl_seconds FROM sessions WHERE id = 1'
        ).fetchone()
        assert tuple(row) == ('web', None, None, None, None)
        assert [row['name'] for row in conn.execute('PRAGMA index_info(idx_sessions_user)')] == ['user_id']
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute('INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (1, ?, ?, ?)',
                         ('legacy-hash', now, now))


def test_mcp_token_default_lifetime_is_stored_on_the_row(admin_client: TestClient) -> None:
    before = datetime.now(UTC)
    body = _mint(admin_client)
    after = datetime.now(UTC)
    assert body['ttl_seconds'] == TTL
    expires_at = datetime.fromisoformat(body['expires_at'])
    assert before + timedelta(seconds=TTL) - timedelta(seconds=2) <= expires_at
    assert expires_at <= after + timedelta(seconds=TTL) + timedelta(seconds=2)
    assert settings.session_ttl_seconds == TTL
    with get_db() as conn:
        row = conn.execute(
            'SELECT ttl_seconds FROM sessions WHERE token_hash = ?',
            (hashlib.sha256(body['token'].encode()).hexdigest(),),
        ).fetchone()
    assert row is not None and row['ttl_seconds'] == TTL


def test_mcp_token_accepts_explicit_one_year_lifetime(
    admin_client: TestClient, anonymous_client: TestClient,
) -> None:
    ttl = 31_536_000
    before = datetime.now(UTC)
    body = _mint_with_ttl(admin_client, ttl)
    after = datetime.now(UTC)
    assert body['ttl_seconds'] == ttl
    expires_at = datetime.fromisoformat(body['expires_at'])
    assert before + timedelta(seconds=ttl) - timedelta(seconds=2) <= expires_at
    assert expires_at <= after + timedelta(seconds=ttl) + timedelta(seconds=2)
    assert settings.session_ttl_seconds == TTL
    assert settings.jwt_secret is not None
    claims = jwt.decode(body['token'], settings.jwt_secret, algorithms=['HS256'])
    assert datetime.fromtimestamp(claims['exp'], UTC) == expires_at
    introspected = anonymous_client.get(SESSION, headers=_bearer(body['token']))
    assert introspected.status_code == 200
    session = introspected.json()['session']
    assert session['kind'] == 'mcp'
    assert session['ttl_seconds'] == ttl
    assert datetime.fromisoformat(session['expires_at']) == expires_at
    assert ttl - 5 < session['remaining_seconds'] <= ttl


def test_mcp_token_accepts_the_ceiling_lifetime(admin_client: TestClient) -> None:
    ceiling = 366 * 24 * 3600
    assert settings.mcp_token_max_ttl_seconds == ceiling == 31_622_400
    body = _mint_with_ttl(admin_client, ceiling)
    assert body['ttl_seconds'] == ceiling
    assert settings.session_ttl_seconds == TTL


@pytest.mark.parametrize('ttl_seconds', [0, -1, 31_622_401, 10**12])
def test_mcp_token_rejects_out_of_range_lifetime(admin_client: TestClient, ttl_seconds: int) -> None:
    response = admin_client.post(MCP_TOKEN, json={'ttl_seconds': ttl_seconds})
    assert response.status_code == 400
    assert 'ttl_seconds' in response.json()['detail']


@pytest.mark.parametrize('ttl_seconds', ['abc', '14400', 1.5, True])
def test_mcp_token_rejects_non_integer_lifetime(admin_client: TestClient, ttl_seconds) -> None:
    response = admin_client.post(MCP_TOKEN, json={'ttl_seconds': ttl_seconds})
    assert response.status_code == 422


def test_bodyless_mcp_token_post_with_json_content_type_uses_default(admin_client: TestClient) -> None:
    response = admin_client.post(MCP_TOKEN, headers={'Content-Type': 'application/json'})
    assert response.status_code == 200, response.text
    assert response.json()['ttl_seconds'] == TTL


def test_long_lived_mcp_token_survives_login_prune_and_expires_at_its_own_ttl(
    admin_client: TestClient, anonymous_client: TestClient,
) -> None:
    ttl = 31_536_000
    body = _mint_with_ttl(admin_client, ttl)
    headers = _bearer(body['token'])
    mcp_id = admin_client.get(SESSION, headers=headers).json()['session']['id']
    assert _login(anonymous_client).status_code == 200
    with get_db() as conn:
        row = conn.execute('SELECT ttl_seconds FROM sessions WHERE id = ?', (mcp_id,)).fetchone()
    assert row is not None and row['ttl_seconds'] == ttl
    assert anonymous_client.get(SESSION, headers=headers).status_code == 200

    _replace_session_timestamp(mcp_id, 'created_at', datetime.now(UTC) - timedelta(seconds=ttl - 60))
    assert _login(anonymous_client).status_code == 200
    assert anonymous_client.get(SESSION, headers=headers).status_code == 200

    _replace_session_timestamp(mcp_id, 'created_at', datetime.now(UTC) - timedelta(seconds=ttl + 1))
    _assert_unauthorized(anonymous_client.get(SESSION, headers=headers), 'Session expired')
    assert _login(anonymous_client).status_code == 200
    with get_db() as conn:
        assert conn.execute('SELECT id FROM sessions WHERE id = ?', (mcp_id,)).fetchone() is None


def test_long_lived_mcp_token_can_still_be_revoked(admin_client: TestClient, anonymous_client: TestClient) -> None:
    body = _mint_with_ttl(admin_client, 31_536_000)
    headers = _bearer(body['token'])
    session_id = admin_client.get(SESSION, headers=headers).json()['session']['id']
    assert admin_client.delete(f'{SESSIONS}/{session_id}').status_code == 200
    _assert_unauthorized(anonymous_client.get(SESSION, headers=headers))


def test_session_listing_uses_each_rows_stored_lifetime(admin_client: TestClient) -> None:
    long_body = _mint_with_ttl(admin_client, 31_536_000)
    short_body = _mint(admin_client)
    long_id = admin_client.get(SESSION, headers=_bearer(long_body['token'])).json()['session']['id']
    short_id = admin_client.get(SESSION, headers=_bearer(short_body['token'])).json()['session']['id']
    age = datetime.now(UTC) - timedelta(seconds=TTL + 60)
    _replace_session_timestamp(long_id, 'created_at', age)
    _replace_session_timestamp(short_id, 'created_at', age)
    listed = admin_client.get(SESSIONS).json()
    ids = {row['id'] for row in listed}
    assert long_id in ids
    assert short_id not in ids
    long_row = next(row for row in listed if row['id'] == long_id)
    assert datetime.fromisoformat(long_row['expires_at']) == age + timedelta(seconds=31_536_000)


def test_legacy_session_without_stored_ttl_falls_back_to_settings_default(
    admin_client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = admin_client.get(SESSION).json()['session']
    with get_db() as conn:
        conn.execute('UPDATE sessions SET ttl_seconds = NULL WHERE id = ?', (session['id'],))
    monkeypatch.setattr(settings, 'session_ttl_seconds', 900)
    body = admin_client.get(SESSION).json()['session']
    assert body['ttl_seconds'] == 900
