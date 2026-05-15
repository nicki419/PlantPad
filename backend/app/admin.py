import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException

from .auth import require_admin, get_current_user
from .config import settings
from .database import get_db
from .models import StorageOverview, UserStorageStats, InviteRequest, InviteResponse, UserResponse
from .security import resolve_workspace_file

router = APIRouter(prefix='/api/admin', tags=['admin'])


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


_invite_pwd_ctx = None  # Lazy-loaded in invite_user


@router.get('/users', response_model=list[UserResponse])
def list_users(admin: dict = Depends(require_admin)) -> list[UserResponse]:
    with get_db() as conn:
        rows = conn.execute('SELECT id, email, display_name, role FROM users ORDER BY id').fetchall()
    return [UserResponse(**dict(r)) for r in rows]


@router.post('/users/invite', response_model=InviteResponse, status_code=201)
def invite_user(payload: InviteRequest, admin: dict = Depends(require_admin)) -> InviteResponse:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc).isoformat()
    try:
        with get_db() as conn:
            conn.execute(
                'INSERT INTO invites (email, token, role, created_at) VALUES (?, ?, ?, ?)',
                (payload.email.lower().strip(), token, payload.role, now)
            )
            row = conn.execute('SELECT id FROM invites WHERE token = ?', (token,)).fetchone()
    except Exception:
        raise HTTPException(status_code=409, detail='Invite already exists for this email')
    return InviteResponse(id=row['id'], email=payload.email, role=payload.role, token=token, accepted=False)


@router.get('/users/invites', response_model=list[InviteResponse])
def list_invites(admin: dict = Depends(require_admin)) -> list[InviteResponse]:
    with get_db() as conn:
        rows = conn.execute('SELECT id, email, role, token, accepted_at FROM invites ORDER BY id').fetchall()
    return [InviteResponse(id=r['id'], email=r['email'], role=r['role'], token=r['token'], accepted=r['accepted_at'] is not None) for r in rows]


@router.delete('/users/{user_id}')
def delete_user(user_id: int, admin: dict = Depends(require_admin)) -> dict:
    if user_id == admin['id']:
        raise HTTPException(status_code=400, detail='Cannot delete your own account')
    with get_db() as conn:
        row = conn.execute('SELECT id FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        conn.execute('DELETE FROM users WHERE id = ?', (user_id,))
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
            'SELECT id, email, display_name, role FROM users WHERE lower(email) LIKE ? OR lower(coalesce(display_name,"")) LIKE ? ORDER BY display_name, email LIMIT 20',
            (pattern, pattern)
        ).fetchall()
    return [UserResponse(**dict(r)) for r in rows]
