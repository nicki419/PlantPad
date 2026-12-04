import asyncio
import base64
import hashlib
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import jwt

from app.config import settings
from app.database import get_db, init_db


AZURE = 'https://login.microsoftonline.com'
TENANT = '8e214bc7-2e98-4a63-a5ea-539bfad81f02'
OTHER_TENANT = '39efa2ac-d090-46a5-98cd-7f6d378c171d'
ROOT = 'http://testserver'
CALLBACK = '/api/auth/microsoft/callback'
EMAIL = 'invited@example.test'
SUBJECT = 'pairwise-test-subject'
ACCESS = 'fake-microsoft-access-token'
REFRESH = 'fake-microsoft-refresh-token'


@pytest.fixture(autouse=True)
def reset_microsoft(monkeypatch):
    from app import alerts

    monkeypatch.setattr(settings, 'signal_api_url', None)
    monkeypatch.setattr(settings, 'signal_account', None)
    monkeypatch.setattr(settings, 'signal_recipients', None)
    alerts.reset_for_tests()
    monkeypatch.setattr(settings, 'microsoft_client_id', None)
    monkeypatch.setattr(settings, 'microsoft_client_secret', None)
    monkeypatch.setattr(settings, 'microsoft_tenant', 'common')
    monkeypatch.setattr(settings, 'microsoft_allowed_tenants', None)
    monkeypatch.setattr(settings, 'app_url', ROOT + '/')


def test_config_reports_microsoft_disabled_when_unset(anonymous_client):
    assert anonymous_client.get('/api/auth/config').json()['microsoft_enabled'] is False


def test_unconfigured_endpoints(anonymous_client):
    response = anonymous_client.get('/api/auth/microsoft/url')
    assert response.status_code == 503
    assert response.json() == {'detail': 'Microsoft sign-in is not configured'}
    assert_error(anonymous_client.get(CALLBACK, follow_redirects=False), 'microsoft_not_configured')


def assert_error(response, reason):
    assert response.status_code == 302
    assert urlsplit(response.headers['location']).path == '/'
    assert urlsplit(response.headers['location']).query == f'auth_error={reason}'
    assert 'plantpad_session' not in response.cookies


@pytest.fixture
def configured(monkeypatch):
    from app import microsoft_auth

    monkeypatch.setattr(settings, 'microsoft_client_id', 'test-client-id')
    monkeypatch.setattr(settings, 'microsoft_client_secret', 'test-client-secret')
    monkeypatch.setattr(settings, 'microsoft_tenant', TENANT)
    microsoft_auth._jwks_cache.clear()
    yield microsoft_auth
    microsoft_auth._jwks_cache.clear()


def start(client):
    response = client.get('/api/auth/microsoft/url')
    assert response.status_code == 200
    url = urlsplit(response.json()['url'])
    return url, dict(parse_qs(url.query))


def callback(client, params=None, **extra):
    if params is not None:
        extra = {'code': 'abc', 'state': params['state'][0], **extra}
    return client.get(CALLBACK, params=extra, follow_redirects=False)


def test_configured_authorize_url(anonymous_client, configured):
    assert anonymous_client.get('/api/auth/config').json()['microsoft_enabled'] is True
    url, params = start(anonymous_client)
    assert f'{url.scheme}://{url.netloc}{url.path}' == f'{AZURE}/{TENANT}/oauth2/v2.0/authorize'
    with get_db() as conn:
        row = conn.execute('SELECT * FROM oauth_states WHERE state = ?', params['state']).fetchone()
    verifier = row['code_verifier']
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    assert params == {
        'client_id': [settings.microsoft_client_id], 'response_type': ['code'],
        'redirect_uri': [ROOT + CALLBACK], 'response_mode': ['query'],
        'scope': ['openid profile email offline_access'], 'prompt': ['select_account'],
        'state': [row['state']], 'nonce': [row['nonce']],
        'code_challenge': [challenge], 'code_challenge_method': ['S256'],
    }
    assert verifier not in url.geturl()


@pytest.fixture(scope='module')
def signing_key():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption())
    numbers = key.public_key().public_numbers()

    def base64url(number):
        return base64.urlsafe_b64encode(number.to_bytes((number.bit_length() + 7) // 8, 'big')).rstrip(b'=').decode()

    return pem, {'kty': 'RSA', 'kid': 'test-key', 'use': 'sig', 'alg': 'RS256',
                 'n': base64url(numbers.n), 'e': base64url(numbers.e)}


@pytest.fixture
def mock_microsoft(configured, monkeypatch, signing_key):
    pem, jwk = signing_key

    def install(params, *, omit_id=False, kid='test-key', **overrides):
        now = datetime.now(UTC)
        claims = {
            'aud': settings.microsoft_client_id, 'iss': f'{AZURE}/{TENANT}/v2.0', 'tid': TENANT,
            'sub': SUBJECT, 'iat': now, 'exp': now + timedelta(minutes=5),
            'nonce': params['nonce'][0], 'preferred_username': EMAIL.upper(), 'name': 'Invited User',
        } | overrides
        signed = jwt.encode(claims, pem, algorithm='RS256', headers={'kid': kid})

        def handler(request):
            if request.method == 'POST':
                assert str(request.url) == f'{AZURE}/{settings.microsoft_tenant}/oauth2/v2.0/token'
                tokens = {'access_token': ACCESS, 'refresh_token': REFRESH, 'expires_in': 3600,
                          'token_type': 'Bearer', 'scope': 'openid profile email offline_access'}
                if not omit_id:
                    tokens['id_token'] = signed
                return httpx.Response(200, json=tokens)
            assert request.method == 'GET'
            assert str(request.url) == f'{AZURE}/{settings.microsoft_tenant}/discovery/v2.0/keys'
            return httpx.Response(200, json={'keys': [jwk]})

        monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
        return signed

    return install


def invite():
    with get_db() as conn:
        conn.execute('INSERT INTO invites (email, token, created_at) VALUES (?, ?, ?)',
                     (EMAIL, 'test-invite', datetime.now(UTC).isoformat()))


def test_invited_user_signs_in_with_encrypted_tokens(anonymous_client, mock_microsoft):
    from app.secure_tokens import decrypt_token

    invite()
    _, params = start(anonymous_client)
    signed = mock_microsoft(params)
    response = callback(anonymous_client, params)
    assert response.status_code == 302
    assert response.headers['location'] == ROOT + '/'
    session_token = response.cookies['plantpad_session']
    claims = jwt.decode(session_token, settings.jwt_secret, algorithms=['HS256'])
    assert set(claims) == {'sub', 'iat', 'exp', 'jti', 'kind'}
    assert claims['kind'] == 'web'
    assert claims['exp'] - claims['iat'] == 14400
    assert 'plantpad_csrf' in response.cookies
    assert response.headers['Cache-Control'] == 'no-store'
    me = anonymous_client.get('/api/auth/me').json()
    assert me['email'] == EMAIL
    with get_db() as conn:
        user = conn.execute('SELECT microsoft_id, last_login FROM users WHERE id = ?', (me['id'],)).fetchone()
        session = conn.execute('SELECT token_hash FROM sessions WHERE user_id = ?', (me['id'],)).fetchone()
        assert conn.execute('SELECT accepted_at FROM invites WHERE email = ?', (EMAIL,)).fetchone()[0]
        row = conn.execute('SELECT * FROM user_oauth_tokens WHERE user_id = ? AND provider = ?',
                           (me['id'], 'microsoft')).fetchone()
    assert user['microsoft_id'] == SUBJECT
    assert user['last_login']
    assert session['token_hash'] == hashlib.sha256(session_token.encode()).hexdigest()
    for key, plaintext in [('access_token', ACCESS), ('refresh_token', REFRESH), ('id_token', signed)]:
        assert plaintext not in row[key]
        assert decrypt_token(row[key]) == plaintext
        assert all(plaintext not in value for value in [response.text, *response.headers.values()])


def test_links_existing_user_without_changing_role(admin_client, mock_microsoft):
    with get_db() as conn:
        admin = conn.execute('SELECT id, email FROM users WHERE role = ?', ('admin',)).fetchone()
        count = conn.execute('SELECT COUNT(*) FROM users').fetchone()[0]
    _, params = start(admin_client)
    mock_microsoft(params, email=admin['email'])
    assert callback(admin_client, params).headers['location'] == ROOT + '/'
    with get_db() as conn:
        row = conn.execute('SELECT role, microsoft_id FROM users WHERE id = ?', (admin['id'],)).fetchone()
        assert tuple(row) == ('admin', SUBJECT)
        assert conn.execute('SELECT COUNT(*) FROM users').fetchone()[0] == count


def test_unknown_email_requires_pending_invite(anonymous_client, mock_microsoft):
    _, params = start(anonymous_client)
    mock_microsoft(params)
    assert_error(callback(anonymous_client, params), 'not_invited')
    with get_db() as conn:
        assert conn.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 0


@pytest.mark.parametrize(('error', 'reason'), [('access_denied', 'microsoft_cancelled'),
                                               ('other', 'microsoft_sign_in_failed')])
def test_errors_redirect_without_echoing_provider_description(anonymous_client, error, reason):
    response = callback(anonymous_client, error=error, error_description='private provider description')
    assert_error(response, reason)
    assert 'private provider description' not in response.text


@pytest.mark.parametrize('query', [{'code': 'abc'}, {'state': 'bogus'}, {'code': 'abc', 'state': 'bogus'}])
def test_missing_or_unknown_state(anonymous_client, configured, query):
    assert_error(callback(anonymous_client, **query), 'invalid_state')
    assert configured.consume_sign_in_state('bogus') is None


def test_replayed_state_is_rejected(anonymous_client, mock_microsoft, configured):
    invite()
    _, params = start(anonymous_client)
    mock_microsoft(params)
    assert callback(anonymous_client, params).headers['location'] == ROOT + '/'
    assert configured.consume_sign_in_state(params['state'][0]) is None
    assert_error(callback(anonymous_client, params), 'invalid_state')
    with get_db() as conn:
        assert conn.execute('SELECT COUNT(*) FROM sessions').fetchone()[0] == 1


def test_expired_state_is_rejected(anonymous_client, configured):
    _, params = start(anonymous_client)
    with get_db() as conn:
        conn.execute('UPDATE oauth_states SET expires_at = ? WHERE state = ?',
                     ((datetime.now(UTC) - timedelta(minutes=1)).isoformat(), params['state'][0]))
    assert_error(callback(anonymous_client, params), 'invalid_state')


def test_state_is_bound_to_the_initiating_browser(anonymous_client, configured):
    _, params = start(anonymous_client)
    anonymous_client.cookies.clear()
    assert_error(callback(anonymous_client, params), 'invalid_state')
    with get_db() as conn:
        assert conn.execute('SELECT consumed_at FROM oauth_states WHERE state = ?', params['state']).fetchone()[0] is None


@pytest.mark.parametrize('status', [400, 200])
def test_token_exchange_failure_is_sanitized(anonymous_client, configured, monkeypatch, caplog, status):
    _, params = start(anonymous_client)

    def handler(request):
        return httpx.Response(status, json={'error': 'invalid_grant', 'error_description': 'private upstream error'})

    monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
    response = callback(anonymous_client, params)
    assert_error(response, 'microsoft_unavailable')
    assert 'microsoft sign-in failed: token_exchange_failed' in caplog.text
    for secret in ('invalid_grant', 'private upstream error'):
        assert all(secret not in value for value in [response.text, caplog.text, *response.headers.values()])


def test_network_failure_redirects(anonymous_client, configured, monkeypatch):
    _, params = start(anonymous_client)

    def handler(request):
        raise httpx.ConnectError('private request details', request=request)

    monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
    assert_error(callback(anonymous_client, params), 'microsoft_unavailable')


def test_tenant_mismatch(anonymous_client, mock_microsoft, monkeypatch):
    monkeypatch.setattr(settings, 'microsoft_tenant', 'organizations')
    monkeypatch.setattr(settings, 'microsoft_allowed_tenants', '  ' + TENANT.upper() + ', ')
    invite()
    _, params = start(anonymous_client)
    mock_microsoft(params, tid=OTHER_TENANT, iss=f'{AZURE}/{OTHER_TENANT}/v2.0')
    assert_error(callback(anonymous_client, params), 'tenant_mismatch')
    with get_db() as conn:
        assert conn.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 0


@pytest.mark.parametrize('case', ['aud', 'nonce', 'exp', 'iss', 'iat', 'kid', 'missing'])
def test_invalid_id_token(anonymous_client, mock_microsoft, case):
    invite()
    _, params = start(anonymous_client)
    overrides = {'aud': {'aud': 'other-client'}, 'nonce': {'nonce': 'wrong-nonce'},
                 'exp': {'exp': datetime.now(UTC) - timedelta(minutes=5)}, 'iss': {'iss': f'{AZURE}/{OTHER_TENANT}/v2.0'},
                 'iat': {'iat': 'not-a-timestamp'}, 'kid': {'kid': 'unknown-key'}, 'missing': {'omit_id': True}}
    mock_microsoft(params, **overrides[case])
    assert_error(callback(anonymous_client, params), 'invalid_state')


def test_missing_email_redirects(anonymous_client, mock_microsoft):
    _, params = start(anonymous_client)
    mock_microsoft(params, preferred_username='not-an-email')
    assert_error(callback(anonymous_client, params), 'microsoft_no_email')


def test_logout_clears_stored_tokens(anonymous_client, mock_microsoft):
    invite()
    _, params = start(anonymous_client)
    mock_microsoft(params)
    assert callback(anonymous_client, params).headers['location'] == ROOT + '/'
    with get_db() as conn:
        assert conn.execute('SELECT COUNT(*) FROM user_oauth_tokens').fetchone()[0] == 1
    csrf_token = anonymous_client.cookies['plantpad_csrf']
    assert anonymous_client.post('/api/auth/logout', headers={'X-CSRF-Token': csrf_token}).json() == {
        'ok': True, 'revoked': True,
    }
    with get_db() as conn:
        assert conn.execute('SELECT COUNT(*) FROM user_oauth_tokens').fetchone()[0] == 0
    assert anonymous_client.get('/api/auth/me').status_code == 401


@pytest.mark.parametrize('response_kind', ['ok', 'missing', 'malformed', 'non_object'])
def test_acquire_token_form_and_safe_errors(configured, monkeypatch, response_kind):
    code, verifier = 'sensitive-test-code', 'sensitive-test-verifier'
    responses = {'ok': httpx.Response(200, json={'access_token': ACCESS}),
                 'missing': httpx.Response(200, json={}), 'malformed': httpx.Response(200, text=code),
                 'non_object': httpx.Response(200, json=[verifier])}

    def handler(request):
        assert request.method == 'POST'
        assert str(request.url) == f'{AZURE}/{TENANT}/oauth2/v2.0/token'
        assert parse_qs(request.content.decode()) == {
            'client_id': [settings.microsoft_client_id], 'client_secret': [settings.microsoft_client_secret],
            'code': [code], 'grant_type': ['authorization_code'], 'redirect_uri': [ROOT + CALLBACK],
            'code_verifier': [verifier], 'scope': ['openid profile email offline_access'],
        }
        return responses[response_kind]

    monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
    if response_kind == 'ok':
        assert asyncio.run(configured.acquire_microsoft_tokens(code, verifier)) == {'access_token': ACCESS}
    else:
        with pytest.raises(configured.MicrosoftAuthError) as error:
            asyncio.run(configured.acquire_microsoft_tokens(code, verifier))
        assert error.value.reason == str(error.value) == 'token_exchange_failed'
        assert error.value.args == ('token_exchange_failed',)


def test_jwks_cache_refreshes_when_kid_is_unknown(configured, signing_key, monkeypatch):
    pem, jwk = signing_key
    calls = []

    def handler(request):
        calls.append(str(request.url))
        return httpx.Response(200, json={'keys': [jwk if len(calls) == 1 else jwk | {'kid': 'rotated'}]})

    monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
    now = datetime.now(UTC)
    claims = {'aud': settings.microsoft_client_id, 'iss': f'{AZURE}/{TENANT}/v2.0', 'tid': TENANT,
              'iat': now, 'exp': now + timedelta(minutes=5), 'nonce': 'nonce'}
    for kid in ('test-key', 'test-key', 'rotated', 'rotated'):
        signed = jwt.encode(claims, pem, algorithm='RS256', headers={'kid': kid})
        assert asyncio.run(configured.verify_microsoft_id_token(signed, 'nonce'))['tid'] == TENANT
    assert calls == [f'{AZURE}/{TENANT}/discovery/v2.0/keys'] * 2


def test_access_log_omits_microsoft_callback_query(caplog):
    import logging

    with caplog.at_level(logging.INFO, logger='uvicorn.access'):
        logging.getLogger('uvicorn.access').info('%s - "%s %s HTTP/%s" %d',
                                                'testclient', 'GET', CALLBACK + '?code=private-code', '1.1', 302)
    assert CALLBACK in caplog.text
    assert 'private-code' not in caplog.text


def test_token_decrypt_handles_rotation_and_tampering(data_dir, monkeypatch):
    from app.secure_tokens import decrypt_token, encrypt_token

    value = encrypt_token(ACCESS)
    assert decrypt_token(None) is None
    assert decrypt_token('') is None
    assert decrypt_token(value[1:]) is None
    assert decrypt_token(value + '!') is None
    monkeypatch.setattr(settings, 'jwt_secret', 'new-test-signing-secret')
    assert decrypt_token(value) is None


def test_legacy_db_migrates_without_losing_users(data_dir):
    import sqlite3

    data_dir.mkdir()
    with get_db() as conn:
        conn.execute('''CREATE TABLE users (
            id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT,
            role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL, last_login TEXT
        )''')
        conn.execute('INSERT INTO users (email, created_at) VALUES (?, ?)', (EMAIL, datetime.now(UTC).isoformat()))
    init_db()
    init_db()
    with get_db() as conn:
        assert conn.execute('SELECT email, microsoft_id FROM users').fetchone()[:] == (EMAIL, None)
        assert conn.execute('SELECT COUNT(*) FROM oauth_states').fetchone()[0] == 0
        assert conn.execute('SELECT COUNT(*) FROM user_oauth_tokens').fetchone()[0] == 0
        conn.execute('UPDATE users SET microsoft_id = ?', (SUBJECT,))
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute('INSERT INTO users (email, microsoft_id, created_at) VALUES (?, ?, ?)',
                         ('other@example.test', SUBJECT, datetime.now(UTC).isoformat()))


@pytest.fixture
def signal_requests(monkeypatch):
    from app import alerts

    monkeypatch.setattr(settings, 'signal_api_url', 'http://signal.test:8081')
    monkeypatch.setattr(settings, 'signal_account', '+12025550100')
    monkeypatch.setattr(settings, 'signal_recipients', '+12025550101')
    monkeypatch.setattr(settings, 'signal_alert_window_seconds', 300)
    requests = []
    threads = []
    thread_class = alerts.Thread

    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={'result': {}})

    def capture_thread(**kwargs):
        thread = thread_class(**kwargs)
        threads.append(thread)
        return thread

    def collect():
        for thread in threads:
            thread.join(timeout=5)
            assert not thread.is_alive()
        return requests

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    monkeypatch.setattr(alerts, 'Thread', capture_thread)
    yield collect
    collect()


def test_token_exchange_failure_sends_one_signal_alert(anonymous_client, configured, monkeypatch, signal_requests):
    import json

    def handler(request):
        return httpx.Response(500, json={'error': 'upstream error', 'error_description': EMAIL + ' ' + ACCESS})

    monkeypatch.setattr(configured, '_transport', httpx.MockTransport(handler))
    for _ in range(2):
        _, params = start(anonymous_client)
        response = callback(anonymous_client, params, code='private-oauth-code')
        assert_error(response, 'microsoft_unavailable')
        request, = signal_requests()
        message = json.loads(request.content)['params']['message']
        assert 'reason: ms_token_exchange_failed' in message
        for private in (EMAIL, ACCESS, 'private-oauth-code', settings.microsoft_client_secret):
            assert private not in message


@pytest.mark.parametrize('case', ['mismatch', 'consumed'])
def test_invalid_state_sends_signal_alert(anonymous_client, configured, signal_requests, case):
    import json

    _, params = start(anonymous_client)
    if case == 'mismatch':
        response = callback(anonymous_client, params, state='mismatched-state')
    else:
        assert configured.consume_sign_in_state(params['state'][0]) is not None
        response = callback(anonymous_client, params)
    assert_error(response, 'invalid_state')
    request, = signal_requests()
    assert 'reason: microsoft_invalid_state' in json.loads(request.content)['params']['message']


def test_invalid_id_token_sends_signal_alert(anonymous_client, mock_microsoft, signal_requests):
    import json

    _, params = start(anonymous_client)
    mock_microsoft(params, nonce='wrong-nonce')
    assert_error(callback(anonymous_client, params), 'invalid_state')
    request, = signal_requests()
    assert 'reason: microsoft_invalid_id_token' in json.loads(request.content)['params']['message']


def test_cancellation_does_not_send_signal_alert(anonymous_client, configured, signal_requests):
    _, params = start(anonymous_client)
    assert_error(callback(anonymous_client, error='access_denied', state=params['state'][0]), 'microsoft_cancelled')
    assert signal_requests() == []
