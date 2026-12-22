import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from sqlite3 import Connection, Row
from typing import Literal
from urllib.parse import parse_qs, unquote, urlencode, urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from jose import ExpiredSignatureError, JWTError, jwt
from passlib.context import CryptContext

from . import alerts
from . import microsoft_auth
from .config import settings
from .database import find_user_by_email, get_db
from .email import send_google_linked, send_google_welcome, send_password_reset
from .models import (
    AcceptInviteRequest, LoginRequest, LoginResponse, McpTokenRequest, PasswordResetComplete,
    PasswordResetRequest, ProfileUpdateRequest, UserResponse
)

router = APIRouter(prefix='/api/auth', tags=['auth'])
logger = logging.getLogger(__name__)
pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')
COOKIE_NAME = 'plantpad_session'
CSRF_COOKIE_NAME = 'plantpad_csrf'
CSRF_HEADER = 'X-CSRF-Token'
SessionKind = Literal['web', 'mcp']


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(
    conn: Connection, user_id: int, kind: SessionKind, user_agent: str | None = None,
    ttl_seconds: int | None = None,
) -> tuple[str, datetime, int]:
    secret = settings.jwt_secret
    if not secret:
        raise HTTPException(status_code=503, detail='Session authentication is not configured')
    now = datetime.now(timezone.utc).replace(microsecond=0)
    ttl = settings.session_ttl_seconds if ttl_seconds is None else ttl_seconds
    expires_at = now + timedelta(seconds=ttl)
    token = jwt.encode(
        {'sub': str(user_id), 'iat': now, 'exp': expires_at, 'jti': secrets.token_urlsafe(16), 'kind': kind},
        secret, algorithm='HS256',
    )
    conn.execute('''
        INSERT INTO sessions (user_id, token_hash, created_at, expires_at, kind, user_agent, ttl_seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (user_id, _hash_token(token), now.isoformat(), expires_at.isoformat(), kind, user_agent, ttl))
    return token, expires_at, ttl


def _prune_sessions(conn: Connection, user_id: int) -> None:
    now = datetime.now(timezone.utc)
    conn.execute('''
        DELETE FROM sessions WHERE user_id = ? AND (
            revoked_at IS NOT NULL OR julianday(expires_at) <= julianday(?)
            OR julianday(created_at) + COALESCE(ttl_seconds, ?) / 86400.0 <= julianday(?)
        )
    ''', (user_id, now.isoformat(), settings.session_ttl_seconds, now.isoformat()))


def _session_error(detail: str = 'Invalid session') -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={'WWW-Authenticate': 'Bearer'})


def _row_ttl(row: Row, default: int) -> int:
    try:
        stored = row['ttl_seconds']
    except (IndexError, KeyError):
        return default
    if type(stored) is int and stored > 0:
        return stored
    return default


def _session_times(row: Row, ttl: int) -> tuple[datetime, datetime]:
    issued_at = datetime.fromisoformat(row['created_at'])
    expires_at = datetime.fromisoformat(row['expires_at'])
    if issued_at.tzinfo is None:
        issued_at = issued_at.replace(tzinfo=timezone.utc)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    effective_ttl = _row_ttl(row, ttl)
    return issued_at, min(expires_at, issued_at + timedelta(seconds=effective_ttl))


def _user_data(row: Row) -> dict:
    data = dict(row)
    data['has_password'] = bool(data['password_hash'])
    data['has_google'] = bool(data['google_id'])
    return data


def resolve_session(raw_token: str, auth_via: Literal['cookie', 'bearer']) -> tuple[dict, dict]:
    if not settings.jwt_secret:
        raise _session_error()
    try:
        payload = jwt.decode(raw_token, settings.jwt_secret, algorithms=['HS256'],
                             options={'require_exp': True, 'require_iat': True, 'require_sub': True,
                                      'require_jti': True})
        token_exp = int(payload['exp'])
    except ExpiredSignatureError:
        raise _session_error('Session expired') from None
    except (JWTError, TypeError, ValueError, OverflowError):
        raise _session_error() from None

    with get_db() as conn:
        row = conn.execute('SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL',
                           (_hash_token(raw_token),)).fetchone()
        if (row is None or payload['sub'] != str(row['user_id'])
                or payload.get('kind') not in ('web', 'mcp') or payload['kind'] != row['kind']):
            raise _session_error()
        now = datetime.now(timezone.utc)
        ttl = _row_ttl(row, settings.session_ttl_seconds)
        try:
            issued_at, expires_at = _session_times(row, ttl)
        except (TypeError, ValueError, OverflowError):
            raise _session_error() from None
        if expires_at <= now or token_exp <= now.timestamp():
            raise _session_error('Session expired')
        user = conn.execute(
            'SELECT id, email, display_name, role, password_hash, google_id, avatar_url FROM users WHERE id = ?',
            (row['user_id'],),
        ).fetchone()
        if user is None:
            raise _session_error()
        seen = conn.execute('UPDATE sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL',
                            (now.isoformat(), row['id']))
        if not seen.rowcount:
            raise _session_error()

    return {
        'id': row['id'], 'kind': row['kind'], 'auth_via': auth_via,
        'issued_at': issued_at.isoformat(), 'expires_at': expires_at.isoformat(),
        'ttl_seconds': ttl, 'remaining_seconds': int((expires_at - now).total_seconds()),
    }, _user_data(user)


def get_current_user(request: Request) -> dict:
    authorization = request.headers.get('Authorization')
    if authorization is not None:
        parts = authorization.split()
        if len(parts) != 2 or parts[0].lower() != 'bearer':
            raise _session_error()
        session, user = resolve_session(parts[1], 'bearer')
    else:
        token = request.cookies.get(COOKIE_NAME)
        if not token:
            raise _session_error()
        session, user = resolve_session(token, 'cookie')
    request.state.session = session
    return user


def _set_csrf_cookie(response: Response, expires_at: datetime, ttl: int) -> str:
    token = f'{int(expires_at.timestamp())}.{secrets.token_urlsafe(32)}'
    response.set_cookie(CSRF_COOKIE_NAME, token, httponly=False, samesite='lax',
                        secure=settings.secure_session_cookies, path='/', max_age=ttl)
    response.headers['Cache-Control'] = 'no-store'
    return token


def _set_web_cookies(response: Response, session: tuple[str, datetime, int]) -> str:
    token, expires_at, ttl = session
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite='lax',
                        secure=settings.secure_session_cookies, path='/', max_age=ttl)
    return _set_csrf_cookie(response, expires_at, ttl)


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user['role'] != 'admin':
        raise HTTPException(status_code=403, detail='Admin required')
    return user

@router.get('/csrf')
def csrf(request: Request, response: Response) -> dict:
    token = request.cookies.get(CSRF_COOKIE_NAME)
    ttl = settings.session_ttl_seconds
    try:
        expires_at = datetime.fromtimestamp(int((token or '').partition('.')[0]), timezone.utc)
    except (ValueError, OverflowError, OSError):
        expires_at = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(seconds=ttl)
        token = _set_csrf_cookie(response, expires_at, ttl)
    response.headers['Cache-Control'] = 'no-store'
    return {'csrf_token': token, 'expires_at': expires_at.isoformat()}


@router.post('/login')
def login(payload: LoginRequest, request: Request, response: Response) -> LoginResponse:
    with get_db() as conn:
        row = find_user_by_email(conn, payload.email)
        if not row or not row['password_hash'] or not pwd_ctx.verify(payload.password, row['password_hash']):
            raise HTTPException(status_code=401, detail='Invalid credentials')
        updated = conn.execute('UPDATE users SET last_login = ? WHERE id = ? AND password_hash = ?',
                               (datetime.now(timezone.utc).isoformat(), row['id'], row['password_hash']))
        if not updated.rowcount:
            raise HTTPException(status_code=401, detail='Invalid credentials')
        _prune_sessions(conn, row['id'])
        session = create_session(conn, row['id'], 'web', request.headers.get('User-Agent'))
    csrf_token = _set_web_cookies(response, session)
    return LoginResponse(**_user_data(row), csrf_token=csrf_token,
                         expires_at=session[1].isoformat(), session_ttl_seconds=session[2])


@router.post('/logout')
def logout(request: Request, response: Response, user: dict = Depends(get_current_user)) -> dict:
    with get_db() as conn:
        conn.execute('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
                     (datetime.now(timezone.utc).isoformat(), request.state.session['id']))
    try:
        microsoft_auth.delete_microsoft_tokens(user['id'])
    except Exception:
        logger.warning('could not delete stored Microsoft tokens at logout')
    for name, httponly in ((COOKIE_NAME, True), (CSRF_COOKIE_NAME, False)):
        response.delete_cookie(name, httponly=httponly, samesite='lax',
                               secure=settings.secure_session_cookies, path='/')
    response.headers['Cache-Control'] = 'no-store'
    return {'ok': True, 'revoked': True}


@router.get('/session')
def introspect_session(request: Request, response: Response, user: dict = Depends(get_current_user)) -> dict:
    response.headers['Cache-Control'] = 'no-store'
    return {'authenticated': True, 'user': UserResponse(**user), 'session': request.state.session}


@router.post('/session/mcp-token')
def create_mcp_token(
    request: Request, response: Response, user: dict = Depends(get_current_user),
    payload: McpTokenRequest | None = None,
) -> dict:
    ttl_seconds = payload.ttl_seconds if payload is not None else None
    if ttl_seconds is not None:
        if ttl_seconds <= 0:
            raise HTTPException(status_code=400, detail='ttl_seconds must be a positive integer')
        if ttl_seconds > settings.mcp_token_max_ttl_seconds:
            raise HTTPException(
                status_code=400,
                detail=f'ttl_seconds must not exceed {settings.mcp_token_max_ttl_seconds} seconds (366 days)',
            )
    with get_db() as conn:
        token, expires_at, ttl = create_session(
            conn, user['id'], 'mcp', request.headers.get('User-Agent'), ttl_seconds,
        )
    response.headers['Cache-Control'] = 'no-store'
    return {
        'token': token, 'token_type': 'Bearer', 'audience': 'plantpad-mcp',
        'expires_at': expires_at.isoformat(), 'ttl_seconds': ttl, 'usage': 'Authorization: Bearer <token>',
    }


@router.get('/sessions')
def list_sessions(request: Request, response: Response, user: dict = Depends(get_current_user)) -> list[dict]:
    response.headers['Cache-Control'] = 'no-store'
    now = datetime.now(timezone.utc)
    with get_db() as conn:
        rows = conn.execute('''
            SELECT id, kind, created_at, expires_at, ttl_seconds FROM sessions
            WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC
        ''', (user['id'],)).fetchall()
    active = []
    for row in rows:
        try:
            _, expires_at = _session_times(row, settings.session_ttl_seconds)
        except (TypeError, ValueError, OverflowError):
            continue
        if expires_at > now:
            active.append({'id': row['id'], 'kind': row['kind'], 'created_at': row['created_at'],
                           'expires_at': expires_at.isoformat(), 'current': row['id'] == request.state.session['id']})
    return active


@router.delete('/sessions/{session_id}')
def revoke_session(session_id: int, user: dict = Depends(get_current_user)) -> dict:
    with get_db() as conn:
        updated = conn.execute('''
            UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ?
        ''', (datetime.now(timezone.utc).isoformat(), session_id, user['id']))
        if not updated.rowcount:
            raise HTTPException(status_code=404, detail='Session not found')
    return {'ok': True, 'revoked': True}

@router.get('/me', response_model=UserResponse)
def me(user: dict = Depends(get_current_user)) -> UserResponse:
    return UserResponse(**user)

@router.patch('/me', response_model=UserResponse)
def update_profile(
    payload: ProfileUpdateRequest, request: Request, user: dict = Depends(get_current_user),
) -> UserResponse:
    updates: list[tuple] = []
    if payload.display_name is not None:
        updates.append(('display_name', payload.display_name.strip()))
    if payload.avatar_url is not None:
        updates.append(('avatar_url', payload.avatar_url.strip() or None))
    if payload.new_password:
        with get_db() as conn:
            row = conn.execute('SELECT password_hash FROM users WHERE id = ?', (user['id'],)).fetchone()
        has_existing = bool(row['password_hash'])
        # Only require current_password if the user already had one. Google-only accounts
        # don't have a password yet and are setting one for the first time.
        if has_existing:
            if not payload.current_password:
                raise HTTPException(status_code=400, detail='current_password required to change password')
            if not pwd_ctx.verify(payload.current_password, row['password_hash']):
                raise HTTPException(status_code=400, detail='Current password is incorrect')
        updates.append(('password_hash', pwd_ctx.hash(payload.new_password)))
    if updates:
        set_clause = ', '.join(f'{col} = ?' for col, _ in updates)
        values = [v for _, v in updates] + [user['id']]
        with get_db() as conn:
            conn.execute(f'UPDATE users SET {set_clause} WHERE id = ?', values)
            if payload.new_password:
                conn.execute('''
                    UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL
                ''', (datetime.now(timezone.utc).isoformat(), user['id'], request.state.session['id']))
    return _user_response_from_id(user['id'])


def _user_response_from_id(user_id: int) -> UserResponse:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, display_name, role, password_hash, google_id, avatar_url FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='User not found')
    return UserResponse(
        id=row['id'], email=row['email'], display_name=row['display_name'], role=row['role'],
        has_password=bool(row['password_hash']),
        has_google=bool(row['google_id']),
        avatar_url=row['avatar_url'],
    )

@router.post('/password-reset/request')
def password_reset_request(payload: PasswordResetRequest) -> dict:
    """Always returns 200 — never reveal whether the email is registered."""
    email = payload.email.lower().strip()
    with get_db() as conn:
        row = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()
    if row:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
        now = datetime.now(timezone.utc).isoformat()
        expires = (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat()
        with get_db() as conn:
            conn.execute(
                'INSERT INTO password_resets (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
                (row['id'], token_hash, now, expires),
            )
        reset_url = f'{settings.app_url.rstrip("/")}/reset-password?token={raw_token}'
        send_password_reset(email, reset_url)
    return {'ok': True}


@router.post('/password-reset/complete', response_model=UserResponse)
def password_reset_complete(payload: PasswordResetComplete, request: Request, response: Response) -> UserResponse:
    if not payload.new_password or len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail='Password must be at least 8 characters')
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute(
            'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?',
            (token_hash,),
        ).fetchone()
        if not row or row['used_at'] is not None or row['expires_at'] < now:
            raise HTTPException(status_code=400, detail='Reset link is invalid or expired')
        conn.execute(
            'UPDATE users SET password_hash = ? WHERE id = ?',
            (pwd_ctx.hash(payload.new_password), row['user_id']),
        )
        conn.execute('UPDATE password_resets SET used_at = ? WHERE id = ?', (now, row['id']))
        conn.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
                     (now, row['user_id']))
        session = create_session(conn, row['user_id'], 'web', request.headers.get('User-Agent'))
    _set_web_cookies(response, session)
    return _user_response_from_id(row['user_id'])


@router.post('/accept-invite', response_model=UserResponse)
def accept_invite(payload: AcceptInviteRequest, request: Request, response: Response) -> UserResponse:
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        invite = conn.execute(
            'SELECT id, email, role FROM invites WHERE token = ? AND accepted_at IS NULL',
            (payload.token,)
        ).fetchone()
        if not invite:
            raise HTTPException(status_code=404, detail='Invalid or already used invite token')
        if find_user_by_email(conn, invite['email']):
            raise HTTPException(status_code=409, detail='A user with this email already exists')
        user_id = conn.execute(
            'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
            (invite['email'], payload.display_name, pwd_ctx.hash(payload.password), invite['role'], now)
        ).lastrowid
        assert user_id is not None
        conn.execute('UPDATE invites SET accepted_at = ? WHERE id = ?', (now, invite['id']))
        session = create_session(conn, user_id, 'web', request.headers.get('User-Agent'))
    _set_web_cookies(response, session)
    return _user_response_from_id(user_id)



# ---------------------------------------------------------------------------
# Public auth config — frontend uses this to decide whether to show Google button
# ---------------------------------------------------------------------------

@router.get('/config')
def auth_config() -> dict:
    return {
        'google_enabled': bool(settings.google_client_id and settings.google_client_secret),
        'microsoft_enabled': bool(settings.microsoft_client_id and settings.microsoft_client_secret),
        'auth_enabled': settings.auth_enabled,
        'session_ttl_seconds': settings.session_ttl_seconds,
    }


# ---------------------------------------------------------------------------
# Google OAuth
# ---------------------------------------------------------------------------

GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'


def _google_redirect_uri() -> str:
    return f'{settings.app_url.rstrip("/")}/api/auth/google/callback'


def _make_state_token() -> str:
    # Short-lived signed state token to protect against CSRF on the callback.
    exp = datetime.now(timezone.utc) + timedelta(minutes=10)
    nonce = secrets.token_urlsafe(16)
    return jwt.encode({'nonce': nonce, 'exp': exp}, settings.jwt_secret or 'plantpad-dev', algorithm='HS256')


def _verify_state_token(token: str) -> bool:
    try:
        jwt.decode(token, settings.jwt_secret or 'plantpad-dev', algorithms=['HS256'])
        return True
    except JWTError:
        return False


@router.get('/google/url')
def google_oauth_url(response: Response) -> dict:
    if not (settings.google_client_id and settings.google_client_secret):
        raise HTTPException(status_code=503, detail='Google sign-in is not configured')
    state = _make_state_token()
    params = {
        'client_id': settings.google_client_id,
        'redirect_uri': _google_redirect_uri(),
        'response_type': 'code',
        'scope': 'openid email profile',
        'state': state,
        'prompt': 'select_account',
        'access_type': 'online',
    }
    response.headers['Cache-Control'] = 'no-store'
    return {'url': f'{GOOGLE_AUTH_URL}?{urlencode(params)}'}


@router.get('/google/callback')
async def google_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    app_root = settings.app_url.rstrip('/')
    if error:
        return RedirectResponse(url=f'{app_root}/?auth_error={error}')
    if not code or not state or not _verify_state_token(state):
        return RedirectResponse(url=f'{app_root}/?auth_error=invalid_state')
    if not (settings.google_client_id and settings.google_client_secret):
        return RedirectResponse(url=f'{app_root}/?auth_error=not_configured')

    # Exchange code for tokens.
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token_resp = await client.post(GOOGLE_TOKEN_URL, data={
                'code': code,
                'client_id': settings.google_client_id,
                'client_secret': settings.google_client_secret,
                'redirect_uri': _google_redirect_uri(),
                'grant_type': 'authorization_code',
            })
            token_resp.raise_for_status()
            access_token = token_resp.json().get('access_token')
            if not access_token:
                return RedirectResponse(url=f'{app_root}/?auth_error=no_access_token')
            userinfo_resp = await client.get(
                GOOGLE_USERINFO_URL,
                headers={'Authorization': f'Bearer {access_token}'},
            )
            userinfo_resp.raise_for_status()
            info = userinfo_resp.json()
    except httpx.HTTPError:
        return RedirectResponse(url=f'{app_root}/?auth_error=google_unreachable')

    google_email = (info.get('email') or '').lower().strip()
    google_sub = info.get('sub')
    google_name = info.get('name') or info.get('given_name')
    if not google_email or not info.get('email_verified', False):
        return RedirectResponse(url=f'{app_root}/?auth_error=unverified_email')

    now = datetime.now(timezone.utc).isoformat()
    is_newly_linked = False
    is_new_user = False
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        # Prefer an already linked Google subject, then fall back to email.
        existing = conn.execute('SELECT * FROM users WHERE google_id = ?', (google_sub,)).fetchone()
        existing = existing or find_user_by_email(conn, google_email)

        if existing:
            user_id = existing['id']
            if existing['google_id'] not in (None, '', google_sub):
                # Another Google identity owns this account; an alias must not hand it over.
                return RedirectResponse(url=f'{app_root}/?auth_error=account_conflict')
            if not existing['google_id'] and google_email == existing['email'].lower():
                # Link primary-email sign-ins only. An alias grants revocable access by email.
                conn.execute(
                    'UPDATE users SET google_id = ?, last_login = ? WHERE id = ?',
                    (google_sub, now, user_id),
                )
                is_newly_linked = True
            else:
                conn.execute('UPDATE users SET last_login = ? WHERE id = ?', (now, user_id))
        else:
            # Check for a pending invite — only then create the account.
            invite = conn.execute(
                'SELECT id, role FROM invites WHERE lower(email) = ? AND accepted_at IS NULL',
                (google_email,),
            ).fetchone()
            if invite is None:
                return RedirectResponse(url=f'{app_root}/?auth_error=not_invited')
            user_id = conn.execute(
                'INSERT INTO users (email, display_name, google_id, role, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)',
                (google_email, google_name, google_sub, invite['role'], now, now),
            ).lastrowid
            assert user_id is not None
            conn.execute('UPDATE invites SET accepted_at = ? WHERE id = ?', (now, invite['id']))
            is_new_user = True

    if is_new_user:
        send_google_welcome(google_email)
    elif is_newly_linked:
        send_google_linked(google_email)

    with get_db() as conn:
        _prune_sessions(conn, user_id)
        session = create_session(conn, user_id, 'web', request.headers.get('User-Agent'))
    redirect_to = (app_root or '/') + ('?google_linked=1' if is_newly_linked else '')
    response = RedirectResponse(url=redirect_to)
    _set_web_cookies(response, session)
    return response


# Microsoft OAuth
MICROSOFT_STATE_COOKIE = 'plantpad_microsoft_state'


class _MicrosoftCallbackLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # Uvicorn includes the query string in the second access-log argument.
        if isinstance(record.args, tuple) and len(record.args) == 5:
            client, method, target, version, status = record.args
            path = str(target).partition('?')[0]
            if unquote(path).rstrip('/') == microsoft_auth.CALLBACK_PATH:
                record.args = (client, method, path, version, status)
        return True


logging.getLogger('uvicorn.access').addFilter(_MicrosoftCallbackLogFilter())


@router.get('/microsoft/url')
def microsoft_oauth_url(response: Response) -> dict:
    if not microsoft_auth.is_microsoft_configured():
        alerts.notify_signin_unavailable('microsoft_not_configured')
        raise HTTPException(status_code=503, detail='Microsoft sign-in is not configured')
    url = microsoft_auth.microsoft_authorize_url()
    state = parse_qs(urlsplit(url).query)['state'][0]
    # Bind the server-side transaction to the browser that initiated it.
    response.set_cookie(MICROSOFT_STATE_COOKIE, state, httponly=True, samesite='lax',
                        secure=settings.app_url.startswith('https://'), path=microsoft_auth.CALLBACK_PATH,
                        max_age=int(microsoft_auth.STATE_TTL.total_seconds()))
    response.headers['Cache-Control'] = 'no-store'
    return {'url': url}


def _microsoft_redirect(reason: str | None = None) -> RedirectResponse:
    app_root = settings.app_url.rstrip('/')
    suffix = f'?auth_error={reason}' if reason else ''
    response = RedirectResponse(f'{app_root}/{suffix}', status_code=302,
                                headers={'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'})
    response.delete_cookie(MICROSOFT_STATE_COOKIE, path=microsoft_auth.CALLBACK_PATH)
    return response


def _microsoft_user(claims: dict, email: str, now: str) -> int | None:
    subject = claims.get('sub') or claims.get('oid')
    if not isinstance(subject, str) or not subject:
        raise microsoft_auth.MicrosoftAuthError('invalid_id_token')
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        existing = conn.execute('SELECT * FROM users WHERE microsoft_id = ?', (subject,)).fetchone()
        existing = existing or find_user_by_email(conn, email)
        if existing:
            user_id = existing['id']
            if existing['microsoft_id'] not in (None, '', subject):
                # A different Microsoft identity already owns this account; an alias must not
                # hand it to another subject.
                raise microsoft_auth.MicrosoftAuthError('invalid_id_token')
            if email != existing['email'].lower():
                # Do not let an alias create or replace a permanent subject link.
                conn.execute('UPDATE users SET last_login = ? WHERE id = ?', (now, user_id))
                return user_id
            conn.execute('UPDATE users SET microsoft_id = ?, last_login = ? WHERE id = ?',
                         (subject, now, user_id))
            return user_id
        invite = conn.execute('SELECT id, role FROM invites WHERE lower(email) = ? AND accepted_at IS NULL',
                              (email,)).fetchone()
        if invite is None:
            return None
        name = claims.get('name') or claims.get('given_name')
        user_id = conn.execute('''
            INSERT INTO users (email, display_name, microsoft_id, role, created_at, last_login)
            VALUES (?, ?, ?, ?, ?, ?)
        ''', (email, name if isinstance(name, str) else None, subject, invite['role'], now, now)).lastrowid
        conn.execute('UPDATE invites SET accepted_at = ? WHERE id = ?', (now, invite['id']))
        return user_id


@router.get('/microsoft/callback')
async def microsoft_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
) -> RedirectResponse:
    if error is not None:
        return _microsoft_redirect('microsoft_cancelled' if error == 'access_denied' else 'microsoft_sign_in_failed')
    if not microsoft_auth.is_microsoft_configured():
        alerts.notify_signin_unavailable('microsoft_not_configured')
        return _microsoft_redirect('microsoft_not_configured')
    try:
        if not code or not state or request.cookies.get(MICROSOFT_STATE_COOKIE) != state:
            alerts.notify_signin_unavailable('microsoft_invalid_state')
            return _microsoft_redirect('invalid_state')
        sign_in = microsoft_auth.consume_sign_in_state(state)
        if sign_in is None:
            alerts.notify_signin_unavailable('microsoft_invalid_state')
            return _microsoft_redirect('invalid_state')
        try:
            tokens = await microsoft_auth.acquire_microsoft_tokens(code, sign_in['code_verifier'])
        except microsoft_auth.MicrosoftAuthError as exc:
            logger.warning('microsoft sign-in failed: %s', exc.reason)
            if exc.reason == 'microsoft_unreachable':
                alerts.notify_signin_unavailable('microsoft_unreachable')
                return _microsoft_redirect('microsoft_unavailable')
            alerts.notify_signin_unavailable('ms_token_exchange_failed')
            if exc.reason == 'token_exchange_failed':
                return _microsoft_redirect('microsoft_unavailable')
            return _microsoft_redirect('microsoft_sign_in_failed')

        claims = await microsoft_auth.verify_microsoft_id_token(tokens.get('id_token', ''), sign_in['nonce'])
        tenant = settings.microsoft_tenant.lower()
        allowed = {t.strip().lower() for t in (settings.microsoft_allowed_tenants or '').split(',') if t.strip()}
        if not allowed and re.fullmatch(r'[0-9a-f-]{36}', tenant):
            allowed = {tenant}
        tid = claims.get('tid')
        if allowed and (not isinstance(tid, str) or tid.lower() not in allowed):
            return _microsoft_redirect('tenant_mismatch')
        email = claims.get('email') or claims.get('preferred_username') or claims.get('upn')
        if not isinstance(email, str) or '@' not in email:
            return _microsoft_redirect('microsoft_no_email')
        if not settings.jwt_secret:
            alerts.notify_signin_unavailable('microsoft_missing_session_secret')
            return _microsoft_redirect('microsoft_unavailable')
        now = datetime.now(timezone.utc).isoformat()
        user_id = _microsoft_user(claims, email.lower().strip(), now)
        if user_id is None:
            return _microsoft_redirect('not_invited')

        try:
            microsoft_auth.store_microsoft_tokens(user_id, tokens)
        except Exception:
            logger.warning('could not store Microsoft tokens')

        with get_db() as conn:
            _prune_sessions(conn, user_id)
            session = create_session(conn, user_id, 'web', request.headers.get('User-Agent'))
        response = _microsoft_redirect()
        _set_web_cookies(response, session)
        return response
    except microsoft_auth.MicrosoftAuthError:
        alerts.notify_signin_unavailable('microsoft_invalid_id_token')
        return _microsoft_redirect('invalid_state')
    except Exception:
        logger.warning('microsoft sign-in failed: internal_error')
        alerts.notify_signin_unavailable('microsoft_internal_error')
        return _microsoft_redirect('microsoft_unavailable')
