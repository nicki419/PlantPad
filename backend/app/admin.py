import os
import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException

from .config import settings
from .models import StorageOverview, UserStorageStats
from .security import resolve_workspace_file

router = APIRouter(prefix='/api/admin', tags=['admin'])


def require_admin() -> dict:
    """Stub: replace with JWT/session check when Plan A auth is implemented."""
    if not os.getenv("ADMIN_AUTH_STUB_ENABLED"):
        raise HTTPException(status_code=501, detail="Admin auth not yet implemented — set ADMIN_AUTH_STUB_ENABLED=1 for local testing")
    return {"role": "admin"}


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
