import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from passlib.context import CryptContext

from .auth import require_admin, get_current_user
from .config import settings
from .database import get_db
from .email import send_welcome_password, send_welcome_google_only
from .models import StorageOverview, UserStorageStats, InviteRequest, InviteResponse, UserResponse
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
            avatar_url=r['avatar_url'],
        )
        for r in rows
    ]


@router.post('/users/invite', response_model=InviteResponse, status_code=201)
def invite_user(payload: InviteRequest, admin: dict = Depends(require_admin)) -> InviteResponse:
    email = payload.email.lower().strip()
    if not email or '@' not in email:
        raise HTTPException(status_code=400, detail='Valid email required')
    now = datetime.now(timezone.utc).isoformat()

    if payload.password:
        # Flow B: admin sets initial password. Create user immediately, send welcome email.
        with get_db() as conn:
            existing = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail='A user with this email already exists')
            # Wipe any stale invite row for this email so re-inviting after delete works.
            conn.execute('DELETE FROM invites WHERE lower(email) = ?', (email,))
            conn.execute(
                'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
                (email, None, _pwd_ctx.hash(payload.password), payload.role, now),
            )
            user_id = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()['id']
        send_welcome_password(email, payload.password)
        return InviteResponse(id=user_id, email=email, role=payload.role, token='', accepted=True)

    # Flow A: email-only invite. Generate token, user picks Google or password on accept.
    token = secrets.token_urlsafe(32)
    with get_db() as conn:
        existing_user = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()
        if existing_user:
            raise HTTPException(status_code=409, detail='A user with this email already exists')
        existing_invite = conn.execute(
            'SELECT id, accepted_at FROM invites WHERE lower(email) = ?', (email,)
        ).fetchone()
        if existing_invite and existing_invite['accepted_at'] is None:
            raise HTTPException(status_code=409, detail='Invite already exists for this email')
        # Replace any orphaned accepted-invite row (user was deleted) with a fresh invite.
        if existing_invite:
            conn.execute('DELETE FROM invites WHERE id = ?', (existing_invite['id'],))
        conn.execute(
            'INSERT INTO invites (email, token, role, created_at) VALUES (?, ?, ?, ?)',
            (email, token, payload.role, now)
        )
        row = conn.execute('SELECT id FROM invites WHERE token = ?', (token,)).fetchone()
    send_welcome_google_only(email, accept_token=token)
    return InviteResponse(id=row['id'], email=email, role=payload.role, token=token, accepted=False)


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
    return [UserResponse(**dict(r)) for r in rows]
