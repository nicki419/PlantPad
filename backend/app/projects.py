import os
import shutil
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .auth import get_current_user
from .config import settings
from .database import get_db
from .email import send_project_invite
from .plantuml_versions import get_version, resolve_effective_plantuml_jar

router = APIRouter(prefix='/api/projects', tags=['projects'])

ProjectRole = Literal['owner', 'editor', 'viewer']


class ProjectOut(BaseModel):
    id: int
    name: str
    owner_id: int
    role: ProjectRole
    created_at: str | None = None
    updated_at: str | None = None
    file_count: int = 0
    archived_at: str | None = None
    default_plantuml_version: str | None = None


class ProjectSettingsOut(BaseModel):
    default_plantuml_version: str | None = None
    effective_plantuml_version: str | None = None
    effective_plantuml_version_source: str | None = None
    warnings: list[str] = []


class ProjectSettingsRequest(BaseModel):
    default_plantuml_version: str | None = None


class ProjectRequest(BaseModel):
    name: str


class ArchiveRequest(BaseModel):
    archived: bool = True


class MemberRequest(BaseModel):
    email: str
    role: Literal['editor', 'viewer'] = 'viewer'


class MemberOut(BaseModel):
    id: int
    email: str
    role: Literal['editor', 'viewer']


def _normalize_name(name: str) -> str:
    normalized = name.strip()
    if not normalized:
        raise HTTPException(status_code=400, detail='Project name is required')
    return normalized[:120]


def _role_rank(role: str) -> int:
    return {'viewer': 1, 'editor': 2, 'owner': 3}.get(role, 0)


def _project_role(project_id: int, user_id: int) -> str | None:
    with get_db() as conn:
        owner = conn.execute(
            'SELECT owner_id FROM projects WHERE id = ?',
            (project_id,),
        ).fetchone()
        if owner is None:
            return None
        if owner['owner_id'] == user_id:
            return 'owner'
        member = conn.execute(
            'SELECT role FROM project_members WHERE project_id = ? AND user_id = ?',
            (project_id, user_id),
        ).fetchone()
    return member['role'] if member else None


def require_project_access(project_id: int, user: dict, minimum: Literal['viewer', 'editor', 'owner'] = 'viewer') -> str:
    role = _project_role(project_id, user['id'])
    if role is None:
        raise HTTPException(status_code=404, detail='Project not found')
    if _role_rank(role) < _role_rank(minimum):
        raise HTTPException(status_code=403, detail='Project access denied')
    return role


def _ensure_personal_project(user: dict) -> None:
    """Every user gets a 'My Diagrams' project on first request. Idempotent."""
    with get_db() as conn:
        existing = conn.execute(
            '''
            SELECT 1 FROM projects WHERE owner_id = ?
            UNION
            SELECT 1 FROM project_members WHERE user_id = ?
            LIMIT 1
            ''',
            (user['id'], user['id']),
        ).fetchone()
        if existing:
            return
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            'INSERT INTO projects (name, owner_id, created_at) VALUES (?, ?, ?)',
            ('My Diagrams', user['id'], now),
        )
        project_id = conn.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    settings.projects_diagrams_dir(project_id).mkdir(parents=True, exist_ok=True)


def _project_stats(project_id: int) -> tuple[int, str | None]:
    """Count .puml files and the newest file mtime in the project directory.

    Cheap enough to run per list request (one stat walk per project) and it keeps
    "n files · edited 2 h ago" honest without a new column.
    """
    root = settings.projects_diagrams_dir(project_id)
    if not root.exists():
        return 0, None
    count = 0
    newest = 0.0
    for dirpath, _dirnames, filenames in os.walk(root):
        for filename in filenames:
            if filename.endswith('.puml'):
                count += 1
            try:
                newest = max(newest, os.path.getmtime(os.path.join(dirpath, filename)))
            except OSError:
                continue
    updated_at = datetime.fromtimestamp(newest, tz=timezone.utc).isoformat() if newest else None
    return count, updated_at


def _project_out(row, role: str) -> ProjectOut:
    file_count, updated_at = _project_stats(row['id'])
    return ProjectOut(
        id=row['id'],
        name=row['name'],
        owner_id=row['owner_id'],
        role=role,  # type: ignore[arg-type]
        created_at=row['created_at'],
        updated_at=updated_at,
        file_count=file_count,
        archived_at=row['archived_at'],
        default_plantuml_version=row['default_plantuml_version'],
    )


def _select_project(conn, project_id: int):
    return conn.execute(
        'SELECT id, name, owner_id, created_at, archived_at, default_plantuml_version '
        'FROM projects WHERE id = ?',
        (project_id,),
    ).fetchone()


@router.get('', response_model=list[ProjectOut])
def list_projects(include_archived: bool = False, user: dict = Depends(get_current_user)) -> list[ProjectOut]:
    _ensure_personal_project(user)
    return list_projects_for_user(user, include_archived)


def list_projects_for_user(user: dict, include_archived: bool = False) -> list[ProjectOut]:
    """Projects the user owns or is a member of, without changing any state.

    Split out of the route so read-only callers (the MCP server) can list
    projects without triggering the first-visit 'My Diagrams' bootstrap that
    ``_ensure_personal_project`` performs for the web app.
    """
    with get_db() as conn:
        rows = conn.execute(
            '''
            SELECT p.id, p.name, p.owner_id, p.created_at, p.archived_at,
                   p.default_plantuml_version,
                   CASE WHEN p.owner_id = ? THEN 'owner' ELSE pm.role END AS role
            FROM projects p
            LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
            WHERE (p.owner_id = ? OR pm.user_id = ?)
              AND (? = 1 OR p.archived_at IS NULL)
            ORDER BY p.id
            ''',
            (user['id'], user['id'], user['id'], user['id'], 1 if include_archived else 0),
        ).fetchall()
    return [_project_out(row, row['role']) for row in rows]


@router.post('', response_model=ProjectOut, status_code=201)
def create_project(payload: ProjectRequest, user: dict = Depends(get_current_user)) -> ProjectOut:
    now = datetime.now(timezone.utc).isoformat()
    name = _normalize_name(payload.name)
    with get_db() as conn:
        conn.execute(
            'INSERT INTO projects (name, owner_id, created_at) VALUES (?, ?, ?)',
            (name, user['id'], now),
        )
        project_id = conn.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
        row = _select_project(conn, project_id)
    settings.projects_diagrams_dir(project_id).mkdir(parents=True, exist_ok=True)
    return _project_out(row, 'owner')


@router.patch('/{project_id}', response_model=ProjectOut)
def rename_project(project_id: int, payload: ProjectRequest, user: dict = Depends(get_current_user)) -> ProjectOut:
    require_project_access(project_id, user, 'owner')
    name = _normalize_name(payload.name)
    with get_db() as conn:
        conn.execute('UPDATE projects SET name = ? WHERE id = ?', (name, project_id))
        row = _select_project(conn, project_id)
    return _project_out(row, 'owner')


def _project_settings(project_id: int) -> ProjectSettingsOut:
    with get_db() as conn:
        row = conn.execute(
            'SELECT default_plantuml_version FROM projects WHERE id = ?', (project_id,),
        ).fetchone()
    resolution, warnings = resolve_effective_plantuml_jar(project_id)
    return ProjectSettingsOut(
        default_plantuml_version=row['default_plantuml_version'] if row else None,
        effective_plantuml_version=resolution.slug if resolution is not None else None,
        effective_plantuml_version_source=resolution.source if resolution is not None else None,
        warnings=warnings,
    )


@router.get('/{project_id}/settings', response_model=ProjectSettingsOut)
def get_project_settings(project_id: int, user: dict = Depends(get_current_user)) -> ProjectSettingsOut:
    require_project_access(project_id, user, 'viewer')
    return _project_settings(project_id)


@router.patch('/{project_id}/settings', response_model=ProjectSettingsOut)
def update_project_settings(
    project_id: int, payload: ProjectSettingsRequest, user: dict = Depends(get_current_user),
) -> ProjectSettingsOut:
    require_project_access(project_id, user, 'owner')
    with get_db() as conn:
        if 'default_plantuml_version' in payload.model_fields_set:
            slug = payload.default_plantuml_version
            if slug is not None:
                row = get_version(conn, slug)
                if row is None:
                    raise HTTPException(status_code=422, detail='Unknown PlantUML version')
                if not row['is_enabled']:
                    raise HTTPException(status_code=422, detail='PlantUML version is disabled')
            conn.execute(
                'UPDATE projects SET default_plantuml_version = ? WHERE id = ?', (slug, project_id),
            )
    return _project_settings(project_id)


@router.patch('/{project_id}/archive', response_model=ProjectOut)
def archive_project(project_id: int, payload: ArchiveRequest, user: dict = Depends(get_current_user)) -> ProjectOut:
    """Archive (hide) or restore a project. Archive is non-destructive; delete is separate."""
    require_project_access(project_id, user, 'owner')
    archived_at = datetime.now(timezone.utc).isoformat() if payload.archived else None
    with get_db() as conn:
        conn.execute('UPDATE projects SET archived_at = ? WHERE id = ?', (archived_at, project_id))
        row = _select_project(conn, project_id)
    if row is None:
        raise HTTPException(status_code=404, detail='Project not found')
    return _project_out(row, 'owner')


@router.delete('/{project_id}')
def delete_project(project_id: int, user: dict = Depends(get_current_user)) -> dict:
    require_project_access(project_id, user, 'owner')
    with get_db() as conn:
        conn.execute('DELETE FROM projects WHERE id = ?', (project_id,))
    project_path = settings.data_dir / 'projects' / str(project_id)
    if project_path.exists():
        shutil.rmtree(project_path)
    return {'ok': True}


@router.get('/{project_id}/members', response_model=list[MemberOut])
def list_members(project_id: int, user: dict = Depends(get_current_user)) -> list[MemberOut]:
    require_project_access(project_id, user, 'owner')
    with get_db() as conn:
        rows = conn.execute(
            '''
            SELECT u.id, u.email, pm.role
            FROM project_members pm
            JOIN users u ON u.id = pm.user_id
            WHERE pm.project_id = ?
            ORDER BY u.email
            ''',
            (project_id,),
        ).fetchall()
    return [MemberOut(**dict(row)) for row in rows]


@router.post('/{project_id}/members', response_model=MemberOut, status_code=201)
def add_member(project_id: int, payload: MemberRequest, user: dict = Depends(get_current_user)) -> MemberOut:
    require_project_access(project_id, user, 'owner')
    email = payload.email.lower().strip()
    with get_db() as conn:
        target = conn.execute('SELECT id, email FROM users WHERE lower(email) = ?', (email,)).fetchone()
        if target is None:
            raise HTTPException(status_code=404, detail='User not found')
        owner_row = conn.execute('SELECT owner_id, name FROM projects WHERE id = ?', (project_id,)).fetchone()
        if owner_row and owner_row['owner_id'] == target['id']:
            raise HTTPException(status_code=400, detail='Owner is already a project member')
        already_member = conn.execute(
            'SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?',
            (project_id, target['id']),
        ).fetchone()
        conn.execute(
            '''
            INSERT INTO project_members (project_id, user_id, role)
            VALUES (?, ?, ?)
            ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role
            ''',
            (project_id, target['id'], payload.role),
        )
        project_name = owner_row['name'] if owner_row else f'project {project_id}'
        inviter_name = user.get('display_name') or user.get('email') or 'A teammate'
    if not already_member:
        send_project_invite(target['email'], inviter_name, project_name, payload.role)
    return MemberOut(id=target['id'], email=target['email'], role=payload.role)


@router.patch('/{project_id}/members/{user_id}', response_model=MemberOut)
def update_member(project_id: int, user_id: int, payload: MemberRequest, user: dict = Depends(get_current_user)) -> MemberOut:
    require_project_access(project_id, user, 'owner')
    with get_db() as conn:
        row = conn.execute(
            '''
            SELECT u.id, u.email
            FROM project_members pm
            JOIN users u ON u.id = pm.user_id
            WHERE pm.project_id = ? AND pm.user_id = ?
            ''',
            (project_id, user_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail='Member not found')
        conn.execute(
            'UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?',
            (payload.role, project_id, user_id),
        )
    return MemberOut(id=row['id'], email=row['email'], role=payload.role)


@router.delete('/{project_id}/members/{user_id}')
def remove_member(project_id: int, user_id: int, user: dict = Depends(get_current_user)) -> dict:
    require_project_access(project_id, user, 'owner')
    with get_db() as conn:
        conn.execute(
            'DELETE FROM project_members WHERE project_id = ? AND user_id = ?',
            (project_id, user_id),
        )
    return {'ok': True}
