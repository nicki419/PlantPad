import base64
import hashlib
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from jose import JWTError, jwt

from .config import settings
from .database import get_db
from .secure_tokens import encrypt_token

AZURE_BASE = 'https://login.microsoftonline.com'
SCOPE = 'openid profile email offline_access'
CALLBACK_PATH = '/api/auth/microsoft/callback'
STATE_TTL = timedelta(minutes=10)
JWKS_TTL = 3600
GUID_RE = re.compile(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', re.IGNORECASE | re.ASCII)
CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

_transport: httpx.AsyncBaseTransport | None = None
_jwks_cache: dict[str, tuple[float, dict]] = {}


class MicrosoftAuthError(Exception):
    def __init__(self, reason: str):
        self.reason = reason
        super().__init__(reason)


def _http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=15.0, transport=_transport)


def _redirect_uri() -> str:
    return settings.app_url.rstrip('/') + CALLBACK_PATH


def is_microsoft_configured() -> bool:
    return bool(settings.microsoft_client_id and settings.microsoft_client_secret)


def create_sign_in_state() -> dict:
    now = datetime.now(timezone.utc)
    state = {
        'state': secrets.token_urlsafe(32),
        'code_verifier': secrets.token_urlsafe(64),
        'nonce': secrets.token_urlsafe(32),
    }
    with get_db() as conn:
        conn.execute("DELETE FROM oauth_states WHERE provider = 'microsoft' AND expires_at <= ?", (now.isoformat(),))
        conn.execute('''
            INSERT INTO oauth_states (state, provider, code_verifier, nonce, created_at, expires_at)
            VALUES (?, 'microsoft', ?, ?, ?, ?)
        ''', (state['state'], state['code_verifier'], state['nonce'], now.isoformat(), (now + STATE_TTL).isoformat()))
    return state


def consume_sign_in_state(state: str) -> dict | None:
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        result = conn.execute('''
            UPDATE oauth_states SET consumed_at = ?
            WHERE state = ? AND provider = 'microsoft' AND consumed_at IS NULL AND expires_at > ?
        ''', (now, state, now))
        if result.rowcount != 1:
            return None
        row = conn.execute('SELECT code_verifier, nonce FROM oauth_states WHERE state = ?', (state,)).fetchone()
        return dict(row)


def microsoft_authorize_url() -> str:
    if not is_microsoft_configured():
        raise MicrosoftAuthError('not_configured')
    state = create_sign_in_state()
    digest = hashlib.sha256(state['code_verifier'].encode()).digest()
    params = {
        'client_id': settings.microsoft_client_id,
        'response_type': 'code',
        'redirect_uri': _redirect_uri(),
        'response_mode': 'query',
        'scope': SCOPE,
        'state': state['state'],
        'nonce': state['nonce'],
        'code_challenge': base64.urlsafe_b64encode(digest).rstrip(b'=').decode('ascii'),
        'code_challenge_method': 'S256',
        'prompt': 'select_account',
    }
    return f'{AZURE_BASE}/{settings.microsoft_tenant}/oauth2/v2.0/authorize?{urlencode(params)}'


async def acquire_microsoft_tokens(code: str, code_verifier: str) -> dict:
    if not is_microsoft_configured():
        raise MicrosoftAuthError('not_configured')
    try:
        async with _http_client() as client:
            response = await client.post(f'{AZURE_BASE}/{settings.microsoft_tenant}/oauth2/v2.0/token', data={
                'client_id': settings.microsoft_client_id,
                'client_secret': settings.microsoft_client_secret,
                'code': code,
                'grant_type': 'authorization_code',
                'redirect_uri': _redirect_uri(),
                'code_verifier': code_verifier,
                'scope': SCOPE,
            })
    except httpx.HTTPError:
        raise MicrosoftAuthError('microsoft_unreachable') from None
    if not response.is_success:
        raise MicrosoftAuthError('token_exchange_failed')
    try:
        tokens = response.json()
    except ValueError:
        raise MicrosoftAuthError('token_exchange_failed') from None
    if (not isinstance(tokens, dict) or 'error' in tokens
            or not isinstance(tokens.get('access_token'), str) or not tokens['access_token']):
        raise MicrosoftAuthError('token_exchange_failed')
    return tokens


async def _get_jwks(tenant: str, *, refresh: bool = False) -> dict:
    cached = _jwks_cache.get(tenant)
    if not refresh and cached and cached[0] > time.monotonic():
        return cached[1]
    async with _http_client() as client:
        response = await client.get(f'{AZURE_BASE}/{tenant}/discovery/v2.0/keys')
        response.raise_for_status()
        jwks = response.json()
    if not isinstance(jwks, dict) or not isinstance(jwks.get('keys'), list):
        raise MicrosoftAuthError('invalid_id_token')
    _jwks_cache[tenant] = (time.monotonic() + JWKS_TTL, jwks)
    return jwks


def _issuer_matches(tenant: str, claims: dict, key: dict) -> bool:
    tid = claims.get('tid')
    if not isinstance(tid, str):
        return False
    tid = tid.lower()
    issuer = f'{AZURE_BASE}/{tid}/v2.0'
    if claims.get('iss') != issuer:
        return False
    key_issuer = key.get('issuer')
    if key_issuer is not None and key_issuer.replace('{tenantid}', tid) != issuer:
        return False
    if GUID_RE.fullmatch(tenant):
        return tid == tenant
    if tenant == 'organizations':
        return (bool(GUID_RE.fullmatch(tid)) and tid != CONSUMER_TENANT) or tid == 'organizations'
    if tenant == 'consumers':
        return tid in {CONSUMER_TENANT, 'consumers'}
    if tenant == 'common':
        return bool(GUID_RE.fullmatch(tid)) or tid in {'common', 'organizations', 'consumers'}
    return False


async def verify_microsoft_id_token(id_token: str, expected_nonce: str) -> dict:
    try:
        header = jwt.get_unverified_header(id_token)
        kid = header.get('kid')
        if header.get('alg') != 'RS256' or not isinstance(kid, str) or not kid:
            raise MicrosoftAuthError('invalid_id_token')
        tenant = settings.microsoft_tenant.lower()
        for refresh in (False, True):
            jwks = await _get_jwks(tenant, refresh=refresh)
            keys = [key for key in jwks['keys'] if isinstance(key, dict) and key.get('kid') == kid]
            if keys:
                break
        if not keys:
            raise MicrosoftAuthError('invalid_id_token')
        for key in keys:
            if key.get('kty') != 'RSA' or key.get('use', 'sig') != 'sig' or key.get('alg', 'RS256') != 'RS256':
                continue
            try:
                # python-jose uses individual require_<claim> flags.
                claims = jwt.decode(id_token, key, algorithms=['RS256'], audience=settings.microsoft_client_id,
                                    options={'require_exp': True, 'require_iat': True, 'require_aud': True,
                                             'require_iss': True, 'verify_iss': False})
            except JWTError:
                continue
            if claims.get('nonce') == expected_nonce and _issuer_matches(tenant, claims, key):
                return claims
    except Exception:
        # Never pass parsing, crypto, or upstream exceptions to the caller.
        raise MicrosoftAuthError('invalid_id_token') from None
    raise MicrosoftAuthError('invalid_id_token')


def store_microsoft_tokens(user_id: int, tokens: dict) -> None:
    now = datetime.now(timezone.utc)
    expires_at = None
    if tokens.get('expires_in') is not None:
        expires_at = (now + timedelta(seconds=int(tokens['expires_in']))).isoformat()
    encrypted = [encrypt_token(tokens[key]) if tokens.get(key) else None
                 for key in ('access_token', 'refresh_token', 'id_token')]
    with get_db() as conn:
        conn.execute('''
            INSERT INTO user_oauth_tokens (user_id, provider, access_token, refresh_token, id_token,
                                           token_type, scope, expires_at, created_at, updated_at)
            VALUES (?, 'microsoft', ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (user_id, provider) DO UPDATE SET
                access_token = excluded.access_token, refresh_token = excluded.refresh_token,
                id_token = excluded.id_token, token_type = excluded.token_type, scope = excluded.scope,
                expires_at = excluded.expires_at, updated_at = excluded.updated_at
        ''', (user_id, *encrypted, tokens.get('token_type'), tokens.get('scope'), expires_at,
              now.isoformat(), now.isoformat()))


def delete_microsoft_tokens(user_id: int) -> None:
    with get_db() as conn:
        conn.execute("DELETE FROM user_oauth_tokens WHERE user_id = ? AND provider = 'microsoft'", (user_id,))
