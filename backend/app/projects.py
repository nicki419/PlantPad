import io
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .auth import get_current_user
from .config import settings
from .database import get_db
from .email import send_project_invite

router = APIRouter(prefix='/api/projects', tags=['projects'])

ProjectRole = Literal['owner', 'editor', 'viewer']


class ProjectOut(BaseModel):
    id: int
    name: str
    owner_id: int
    role: ProjectRole


class ProjectRequest(BaseModel):
    name: str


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


@router.get('', response_model=list[ProjectOut])
def list_projects(user: dict = Depends(get_current_user)) -> list[ProjectOut]:
    _ensure_personal_project(user)
    with get_db() as conn:
        rows = conn.execute(
            '''
            SELECT id, name, owner_id, 'owner' AS role
            FROM projects
            WHERE owner_id = ?
            UNION
            SELECT p.id, p.name, p.owner_id, pm.role
            FROM projects p
            JOIN project_members pm ON pm.project_id = p.id
            WHERE pm.user_id = ?
            ORDER BY id
            ''',
            (user['id'], user['id']),
        ).fetchall()
    return [ProjectOut(**dict(row)) for row in rows]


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
    settings.projects_diagrams_dir(project_id).mkdir(parents=True, exist_ok=True)
    return ProjectOut(id=project_id, name=name, owner_id=user['id'], role='owner')


@router.patch('/{project_id}', response_model=ProjectOut)
def rename_project(project_id: int, payload: ProjectRequest, user: dict = Depends(get_current_user)) -> ProjectOut:
    require_project_access(project_id, user, 'owner')
    name = _normalize_name(payload.name)
    with get_db() as conn:
        conn.execute('UPDATE projects SET name = ? WHERE id = ?', (name, project_id))
        row = conn.execute('SELECT id, name, owner_id FROM projects WHERE id = ?', (project_id,)).fetchone()
    return ProjectOut(**dict(row), role='owner')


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


# ── Zip export / import ────────────────────────────────────────────────────

_SAFE_FILENAME_RE = re.compile(r'[^A-Za-z0-9._-]+')


@router.get('/{project_id}/export.zip')
def export_project_zip(project_id: int, user: dict = Depends(get_current_user)):
    """Stream a zip of every .puml-ish file in the project's diagrams folder.
    Versions and hidden files are excluded."""
    require_project_access(project_id, user, 'viewer')
    diagrams_dir = settings.projects_diagrams_dir(project_id)
    if not diagrams_dir.exists():
        raise HTTPException(status_code=404, detail='Project diagrams folder not found')
    with get_db() as conn:
        row = conn.execute('SELECT name FROM projects WHERE id = ?', (project_id,)).fetchone()
    name = row['name'] if row else f'project-{project_id}'
    safe = _SAFE_FILENAME_RE.sub('-', name).strip('.-') or f'project-{project_id}'

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        for file in diagrams_dir.rglob('*'):
            if not file.is_file() or file.name.startswith('.'):
                continue
            arcname = str(file.relative_to(diagrams_dir).as_posix())
            zf.write(file, arcname)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type='application/zip',
        headers={'Content-Disposition': f'attachment; filename="{safe}.zip"'},
    )


@router.post('/import-zip', response_model=ProjectOut, status_code=201)
async def import_project_zip(
    name: str,
    archive: UploadFile = File(...),
    user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Create a new project from an uploaded zip. Each file in the archive
    becomes a diagram under the new project's diagrams folder. Files outside
    `*.puml/.plantuml/.wsd/.iuml/.txt` are ignored. Defends against zip-slip
    by resolving each entry inside the project root."""
    raw = await archive.read()
    if not raw:
        raise HTTPException(status_code=400, detail='Empty upload')
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail='Not a valid zip file')

    # Create the project row first so we have an id for the folder.
    now = datetime.now(timezone.utc).isoformat()
    project_name = _normalize_name(name)
    with get_db() as conn:
        conn.execute(
            'INSERT INTO projects (name, owner_id, created_at) VALUES (?, ?, ?)',
            (project_name, user['id'], now),
        )
        project_id = conn.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    root = settings.projects_diagrams_dir(project_id)
    root.mkdir(parents=True, exist_ok=True)

    allowed_ext = {'.puml', '.plantuml', '.wsd', '.iuml', '.txt'}
    for info in zf.infolist():
        if info.is_dir():
            continue
        # Drop any path that resolves outside root (zip-slip defense).
        member_path = (root / info.filename).resolve()
        try:
            member_path.relative_to(root.resolve())
        except ValueError:
            continue
        if member_path.suffix.lower() not in allowed_ext:
            continue
        member_path.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(info) as src:
            data = src.read()
        member_path.write_bytes(data)

    return ProjectOut(id=project_id, name=project_name, owner_id=user['id'], role='owner')


@router.get('/{project_id}/export-all.zip')
def export_all_diagrams(
    project_id: int,
    format: Literal['svg', 'png', 'pdf', 'tex'] = 'svg',
    user: dict = Depends(get_current_user),
):
    """Render every .puml diagram in the project to the requested format and
    stream them as a single zip. Failures per file are inlined as
    `<path>.error.txt` so the user still gets the rest."""
    require_project_access(project_id, user, 'viewer')
    from .export import export_diagram, EXPORT_FORMATS
    from .models import ExportOptions, ExportRequest
    if format not in EXPORT_FORMATS:
        raise HTTPException(status_code=400, detail='Unsupported format')
    diagrams_dir = settings.projects_diagrams_dir(project_id)
    if not diagrams_dir.exists():
        raise HTTPException(status_code=404, detail='Project diagrams folder not found')
    with get_db() as conn:
        row = conn.execute('SELECT name FROM projects WHERE id = ?', (project_id,)).fetchone()
    name = row['name'] if row else f'project-{project_id}'
    safe = _SAFE_FILENAME_RE.sub('-', name).strip('.-') or f'project-{project_id}'

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        for file in diagrams_dir.rglob('*.puml'):
            if not file.is_file() or file.name.startswith('.'):
                continue
            rel = file.relative_to(diagrams_dir).as_posix()
            source = file.read_text(encoding='utf-8')
            req = ExportRequest(source=source, filename=Path(rel).stem, options=ExportOptions())
            try:
                artifact = export_diagram(req, format)
                # Mirror the source's folder structure inside the zip.
                arcname = str(Path(rel).with_suffix(EXPORT_FORMATS[format].extension).as_posix())
                zf.writestr(arcname, artifact.content)
            except HTTPException as e:
                detail = e.detail if isinstance(e.detail, str) else str(e.detail)
                zf.writestr(f'{rel}.error.txt', f'Export of {rel} failed:\n{detail}')
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type='application/zip',
        headers={'Content-Disposition': f'attachment; filename="{safe}-{format}.zip"'},
    )


# Unused-import guard — keeps Path / shutil reachable for the linters since
# they're already imported above for other uses; no-op at runtime.
_ = (Path, shutil)
