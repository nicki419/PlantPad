import secrets
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from passlib.context import CryptContext

from .auth import require_admin, get_current_user
from .avatars import user_response_fields
from .config import settings
from .database import find_user_by_email, get_db
from .email import send_welcome_password, send_welcome_google_only
from .models import (
    InviteRequest, InviteResponse, StorageOverview, UserEmailRequest, UserEmailResponse,
    UserResponse, UserStorageStats,
)
from .security import resolve_workspace_file

router = APIRouter(prefix='/api/admin', tags=['admin'])
_pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')


def _dir_stats(dirpath: Path) -> tuple[int, int]:
    """Returns (file_count, total_bytes) for a directory, ignoring hidden files."""
    if not dirpath.exists():
        return 0, 0
    files = [f for f in dirpath.rglob('*') if f.is_file() and not f.name.startswith('.')]
    return len(files), sum(f.stat().st_size for f in files)


@router.get('/storage', response_model=StorageOverview)
def storage_overview(admin: dict = Depends(require_admin)) -> StorageOverview:
    users_dir = settings.data_dir / 'users'
    result: list[UserStorageStats] = []
    if users_dir.exists():
        for user_dir in sorted(users_dir.iterdir()):
            if not user_dir.is_dir() or not user_dir.name.isdigit():
                continue
            uid = int(user_dir.name)
            file_count, total_bytes = _dir_stats(user_dir / 'diagrams')
            result.append(UserStorageStats(
                user_id=uid,
                email=None,
                display_name=None,
                file_count=file_count,
                total_bytes=total_bytes,
            ))
    total = sum(u.total_bytes for u in result)
    return StorageOverview(users=result, total_bytes=total)


@router.get('/files', response_model=list)
def admin_list_files(user_id: int, admin: dict = Depends(require_admin)) -> list:
    """Return the workspace file tree for any user."""
    from .workspace import list_tree_for_user
    return list_tree_for_user(user_id)


@router.delete('/files')
def admin_delete_file(user_id: int, path: str, admin: dict = Depends(require_admin)) -> dict:
    from .workspace import delete_file_for_user
    delete_file_for_user(user_id, path)
    return {'ok': True}


@router.delete('/folders')
def admin_delete_folder(user_id: int, path: str, admin: dict = Depends(require_admin)) -> dict:
    user_diagrams = settings.data_dir / 'users' / str(user_id) / 'diagrams'
    target = resolve_workspace_file(user_diagrams, path, require_allowed_extension=False)
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail='Folder not found')
    shutil.rmtree(target)
    return {'ok': True}


@router.get('/users', response_model=list[UserResponse])
def list_users(admin: dict = Depends(require_admin)) -> list[UserResponse]:
    with get_db() as conn:
        rows = conn.execute(
            'SELECT id, email, display_name, role, avatar_url FROM users ORDER BY id'
        ).fetchall()
    return [
        UserResponse(
            id=r['id'],
            email=r['email'],
            display_name=r['display_name'],
            role=r['role'],
            avatar_url=data['avatar_url'],
            custom_avatar_url=data['custom_avatar_url'],
            has_custom_avatar=data['has_custom_avatar'],
        )
        for r in rows
        for data in (user_response_fields(r),)
    ]


def _user_primary_email(conn: sqlite3.Connection, user_id: int) -> str:
    row = conn.execute('SELECT email FROM users WHERE id = ?', (user_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail='User not found')
    return row['email']


@router.get('/users/{user_id}/emails', response_model=list[UserEmailResponse])
def list_user_emails(user_id: int, admin: dict = Depends(require_admin)) -> list[UserEmailResponse]:
    with get_db() as conn:
        primary = _user_primary_email(conn, user_id)
        rows = conn.execute('''
            SELECT email FROM user_emails WHERE user_id = ? AND email <> ? COLLATE NOCASE
            ORDER BY email COLLATE NOCASE
        ''', (user_id, primary)).fetchall()
    return [UserEmailResponse(email=primary, primary=True),
            *(UserEmailResponse(email=row['email'], primary=False) for row in rows)]


@router.post('/users/{user_id}/emails', response_model=UserEmailResponse, status_code=201)
def add_user_email(user_id: int, payload: UserEmailRequest, admin: dict = Depends(require_admin)) -> UserEmailResponse:
    email = payload.email.lower().strip()
    local, separator, domain = email.partition('@')
    if not (local and separator and domain) or '@' in domain or any(c.isspace() for c in email):
        raise HTTPException(status_code=400, detail='Valid email required')
    with get_db() as conn:
        # Reserve the write lock before checking ownership across both tables.
        conn.execute('BEGIN IMMEDIATE')
        _user_primary_email(conn, user_id)
        if find_user_by_email(conn, email):
            raise HTTPException(status_code=409, detail='A user with this email already exists')
        conn.execute('INSERT INTO user_emails (user_id, email, created_at) VALUES (?, ?, ?)',
                     (user_id, email, datetime.now(timezone.utc).isoformat()))
    return UserEmailResponse(email=email, primary=False)


@router.delete('/users/{user_id}/emails')
def delete_user_email(user_id: int, email: str, admin: dict = Depends(require_admin)) -> dict:
    email = email.lower().strip()
    with get_db() as conn:
        primary = _user_primary_email(conn, user_id)
        if email == primary.lower():
            raise HTTPException(status_code=400, detail='Cannot remove the primary email')
        result = conn.execute('DELETE FROM user_emails WHERE user_id = ? AND email = ? COLLATE NOCASE',
                              (user_id, email))
        if not result.rowcount:
            raise HTTPException(status_code=404, detail='Email alias not found')
    return {'ok': True}


@router.post('/users/invite', response_model=InviteResponse, status_code=201)
def invite_user(payload: InviteRequest, admin: dict = Depends(require_admin)) -> InviteResponse:
    email = payload.email.lower().strip()
    if not email or '@' not in email:
        raise HTTPException(status_code=400, detail='Valid email required')
    now = datetime.now(timezone.utc).isoformat()
    password = payload.password
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        if find_user_by_email(conn, email):
            raise HTTPException(status_code=409, detail='A user with this email already exists')
        if password:
            # Flow B: create a password account immediately.
            conn.execute('DELETE FROM invites WHERE lower(email) = ?', (email,))
            record_id = conn.execute(
                'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
                (email, None, _pwd_ctx.hash(password), payload.role, now),
            ).lastrowid
            token = ''
        else:
            # Flow A: email-only invite; the user picks a sign-in method when accepting.
            token = secrets.token_urlsafe(32)
            existing_invite = conn.execute(
                'SELECT id, accepted_at FROM invites WHERE lower(email) = ?', (email,)
            ).fetchone()
            if existing_invite and existing_invite['accepted_at'] is None:
                raise HTTPException(status_code=409, detail='Invite already exists for this email')
            # Replace any orphaned accepted-invite row (user was deleted) with a fresh invite.
            if existing_invite:
                conn.execute('DELETE FROM invites WHERE id = ?', (existing_invite['id'],))
            record_id = conn.execute(
                'INSERT INTO invites (email, token, role, created_at) VALUES (?, ?, ?, ?)',
                (email, token, payload.role, now),
            ).lastrowid
        assert record_id is not None
    if password:
        send_welcome_password(email, password)
    else:
        send_welcome_google_only(email, accept_token=token)
    return InviteResponse(id=record_id, email=email, role=payload.role, token=token, accepted=bool(password))


@router.get('/users/invites', response_model=list[InviteResponse])
def list_invites(admin: dict = Depends(require_admin)) -> list[InviteResponse]:
    with get_db() as conn:
        rows = conn.execute('SELECT id, email, role, token, accepted_at FROM invites ORDER BY id DESC').fetchall()
    return [InviteResponse(id=r['id'], email=r['email'], role=r['role'], token=r['token'], accepted=r['accepted_at'] is not None) for r in rows]


@router.delete('/users/invites/{invite_id}')
def delete_invite(invite_id: int, admin: dict = Depends(require_admin)) -> dict:
    with get_db() as conn:
        row = conn.execute('SELECT id, accepted_at FROM invites WHERE id = ?', (invite_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Invite not found')
        if row['accepted_at'] is not None:
            raise HTTPException(status_code=400, detail='Invite was already accepted; delete the user instead')
        conn.execute('DELETE FROM invites WHERE id = ?', (invite_id,))
    return {'ok': True}


@router.post('/users/invites/{invite_id}/resend', response_model=InviteResponse)
def resend_invite(invite_id: int, admin: dict = Depends(require_admin)) -> InviteResponse:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, role, token, accepted_at FROM invites WHERE id = ?',
            (invite_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Invite not found')
        if row['accepted_at'] is not None:
            raise HTTPException(status_code=400, detail='Invite was already accepted')
    send_welcome_google_only(row['email'], accept_token=row['token'])
    return InviteResponse(id=row['id'], email=row['email'], role=row['role'], token=row['token'], accepted=False)


@router.delete('/users/{user_id}')
def delete_user(user_id: int, admin: dict = Depends(require_admin)) -> dict:
    if user_id == admin['id']:
        raise HTTPException(status_code=400, detail='Cannot delete your own account')
    with get_db() as conn:
        row = conn.execute('SELECT id, email FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        conn.execute('DELETE FROM users WHERE id = ?', (user_id,))
        # Clean up any invite rows for this email so the address can be re-invited later.
        conn.execute('DELETE FROM invites WHERE lower(email) = ?', (row['email'].lower(),))
    user_dir = settings.data_dir / 'users' / str(user_id)
    if user_dir.exists():
        shutil.rmtree(user_dir)
    return {'ok': True}


@router.get('/users/search', response_model=list[UserResponse])
def search_users(q: str = '', user: dict = Depends(get_current_user)) -> list[UserResponse]:
    """Any authenticated user can search for other users (for sharing styles)."""
    pattern = f'%{q.lower()}%'
    with get_db() as conn:
        rows = conn.execute(
            'SELECT id, email, display_name, role, avatar_url FROM users WHERE lower(email) LIKE ? OR lower(coalesce(display_name,"")) LIKE ? ORDER BY display_name, email LIMIT 20',
            (pattern, pattern)
        ).fetchall()
    return [UserResponse(**user_response_fields(r)) for r in rows]
