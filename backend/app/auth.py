import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from jose import JWTError, jwt
from passlib.context import CryptContext

from .config import settings
from .database import get_db
from .email import send_google_linked, send_google_welcome, send_password_reset
from .models import (
    AcceptInviteRequest, LoginRequest, PasswordResetComplete, PasswordResetRequest,
    ProfileUpdateRequest, UserResponse
)

router = APIRouter(prefix='/api/auth', tags=['auth'])
pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')
COOKIE_NAME = 'plantpad_session'
TOKEN_EXPIRE_DAYS = 30

def _make_token(user_id: int) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS)
    return jwt.encode({'sub': str(user_id), 'exp': exp}, settings.jwt_secret, algorithm='HS256')

def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

def get_current_user(plantpad_session: str | None = Cookie(default=None)) -> dict:
    if not plantpad_session:
        raise HTTPException(status_code=401, detail='Not authenticated')
    try:
        payload = jwt.decode(plantpad_session, settings.jwt_secret, algorithms=['HS256'])
        user_id = int(payload['sub'])
    except (JWTError, ValueError, KeyError):
        raise HTTPException(status_code=401, detail='Invalid session')
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled, password_hash, google_id, avatar_url FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail='User not found')
    data = dict(row)
    data['planty_enabled'] = bool(data.get('planty_enabled') or 0)
    data['has_password'] = bool(data.get('password_hash'))
    data['has_google'] = bool(data.get('google_id'))
    return data

def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user['role'] != 'admin':
        raise HTTPException(status_code=403, detail='Admin required')
    return user

@router.post('/login')
def login(payload: LoginRequest, response: Response) -> UserResponse:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, display_name, password_hash, role FROM users WHERE email = ?',
            (payload.email.lower().strip(),)
        ).fetchone()
    if not row or not pwd_ctx.verify(payload.password, row['password_hash']):
        raise HTTPException(status_code=401, detail='Invalid credentials')
    token = _make_token(row['id'])
    now = datetime.now(timezone.utc).isoformat()
    exp = (datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS)).isoformat()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
            (row['id'], _hash_token(token), now, exp)
        )
        conn.execute('UPDATE users SET last_login = ? WHERE id = ?', (now, row['id']))
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite='lax', max_age=TOKEN_EXPIRE_DAYS * 86400)
    return UserResponse(id=row['id'], email=row['email'], display_name=row['display_name'], role=row['role'])

@router.post('/logout')
def logout(response: Response, user: dict = Depends(get_current_user)) -> dict:
    response.delete_cookie(COOKIE_NAME)
    return {'ok': True}

@router.get('/me', response_model=UserResponse)
def me(user: dict = Depends(get_current_user)) -> UserResponse:
    return UserResponse(**user)

@router.patch('/me', response_model=UserResponse)
def update_profile(payload: ProfileUpdateRequest, user: dict = Depends(get_current_user)) -> UserResponse:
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
    return _user_response_from_id(user['id'])


def _user_response_from_id(user_id: int) -> UserResponse:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled, password_hash, google_id, avatar_url FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='User not found')
    return UserResponse(
        id=row['id'], email=row['email'], display_name=row['display_name'], role=row['role'],
        planty_enabled=bool(row['planty_enabled'] or 0),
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
def password_reset_complete(payload: PasswordResetComplete, response: Response) -> UserResponse:
    if not payload.new_password or len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail='Password must be at least 8 characters')
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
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

    # Auto-login after successful reset.
    token = _make_token(row['user_id'])
    exp = (datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS)).isoformat()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
            (row['user_id'], _hash_token(token), now, exp),
        )
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite='lax', max_age=TOKEN_EXPIRE_DAYS * 86400)
    return _user_response_from_id(row['user_id'])


@router.post('/accept-invite', response_model=UserResponse)
def accept_invite(payload: AcceptInviteRequest, response: Response) -> UserResponse:
    with get_db() as conn:
        invite = conn.execute(
            'SELECT id, email, role FROM invites WHERE token = ? AND accepted_at IS NULL',
            (payload.token,)
        ).fetchone()
    if not invite:
        raise HTTPException(status_code=404, detail='Invalid or already used invite token')
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
            (invite['email'], payload.display_name, pwd_ctx.hash(payload.password), invite['role'], now)
        )
        user_id = conn.execute('SELECT id FROM users WHERE email = ?', (invite['email'],)).fetchone()['id']
        conn.execute('UPDATE invites SET accepted_at = ? WHERE id = ?', (now, invite['id']))
    token = _make_token(user_id)
    exp = (datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS)).isoformat()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
            (user_id, _hash_token(token), now, exp)
        )
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite='lax', max_age=TOKEN_EXPIRE_DAYS * 86400)
    return UserResponse(id=user_id, email=invite['email'], display_name=payload.display_name, role=invite['role'])

def create_admin_user_if_needed() -> None:
    if not settings.admin_email or not settings.admin_password:
        return
    with get_db() as conn:
        existing = conn.execute('SELECT id FROM users WHERE email = ?', (settings.admin_email.lower(),)).fetchone()
        if existing:
            return
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
            (settings.admin_email.lower(), 'Admin', pwd_ctx.hash(settings.admin_password), 'admin', now)
        )


# ---------------------------------------------------------------------------
# Public auth config — frontend uses this to decide whether to show Google button
# ---------------------------------------------------------------------------

@router.get('/config')
def auth_config() -> dict:
    return {
        'google_enabled': bool(settings.google_client_id and settings.google_client_secret),
        'auth_enabled': settings.auth_enabled,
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
def google_oauth_url() -> dict:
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
    with get_db() as conn:
        existing = conn.execute(
            'SELECT id, email, role, google_id FROM users WHERE lower(email) = ? OR google_id = ?',
            (google_email, google_sub),
        ).fetchone()

        if existing:
            user_id = existing['id']
            if not existing['google_id']:
                # Link Google ID to existing account (covers email-only invite + password account flows).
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
                # Block unknown Google accounts — only invited users get in.
                return RedirectResponse(url=f'{app_root}/?auth_error=not_invited')
            conn.execute(
                'INSERT INTO users (email, display_name, google_id, role, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)',
                (google_email, google_name, google_sub, invite['role'], now, now),
            )
            user_id = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (google_email,)).fetchone()['id']
            conn.execute('UPDATE invites SET accepted_at = ? WHERE id = ?', (now, invite['id']))
            send_google_welcome(google_email)

    if is_newly_linked:
        send_google_linked(google_email)

    # Issue session cookie + redirect home.
    token = _make_token(user_id)
    exp = (datetime.now(timezone.utc) + timedelta(days=TOKEN_EXPIRE_DAYS)).isoformat()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
            (user_id, _hash_token(token), now, exp),
        )
    redirect_to = (app_root or '/') + ('?google_linked=1' if is_newly_linked else '')
    response = RedirectResponse(url=redirect_to)
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite='lax', max_age=TOKEN_EXPIRE_DAYS * 86400)
    return response
