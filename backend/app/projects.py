import io
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile, File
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
    # Sprint 11 plan-limit gate. No-op on self-hosted instances without
    # billing configured; on billed instances free-tier users hit 402.
    from . import billing
    billing.enforce_project_limit(user)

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


# ── Project share links ────────────────────────────────────────────────────
# Mirror of the style-share infra, but richer: per-share password, expiry,
# access level (viewer/editor). Accepting a share adds the user to
# project_members so the rest of the app's permission checks Just Work.

import secrets
from passlib.context import CryptContext
_pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')


class ProjectShareOut(BaseModel):
    id: int
    project_id: int
    token: str
    access: Literal['viewer', 'editor']
    expires_at: str | None
    has_password: bool
    created_at: str
    revoked: bool


class CreateShareRequest(BaseModel):
    access: Literal['viewer', 'editor'] = 'viewer'
    password: str | None = None
    expires_in_days: int | None = None  # null = never expires


class AcceptShareRequest(BaseModel):
    password: str | None = None


class SharedProjectPreview(BaseModel):
    """Public metadata shown on the accept page before the user accepts."""
    project_name: str
    owner_email: str
    access: Literal['viewer', 'editor']
    requires_password: bool
    expires_at: str | None
    file_count: int


def _share_to_out(row, has_password: bool) -> ProjectShareOut:
    return ProjectShareOut(
        id=row['id'], project_id=row['project_id'], token=row['token'],
        access=row['access'], expires_at=row['expires_at'],
        has_password=has_password, created_at=row['created_at'],
        revoked=bool(row['revoked']),
    )


def _is_expired(expires_at: str | None) -> bool:
    if not expires_at:
        return False
    try:
        return datetime.fromisoformat(expires_at) < datetime.now(timezone.utc)
    except ValueError:
        return False


@router.post('/{project_id}/shares', response_model=ProjectShareOut, status_code=201)
def create_project_share(
    project_id: int,
    payload: CreateShareRequest,
    user: dict = Depends(get_current_user),
) -> ProjectShareOut:
    """Generate a share link for the project. Owners and editors can create
    viewer shares; only owners can create editor shares."""
    role = require_project_access(project_id, user, 'editor')
    if payload.access == 'editor' and role != 'owner':
        raise HTTPException(status_code=403, detail='Only owners can create editor-level share links')
    token = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc).isoformat()
    expires_at = None
    if payload.expires_in_days and payload.expires_in_days > 0:
        from datetime import timedelta
        expires_at = (datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days)).isoformat()
    pw_hash = _pwd_ctx.hash(payload.password) if payload.password else None
    with get_db() as conn:
        conn.execute(
            'INSERT INTO project_shares (project_id, token, access, password_hash, expires_at, created_by, created_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            (project_id, token, payload.access, pw_hash, expires_at, user['id'], now),
        )
        row = conn.execute('SELECT * FROM project_shares WHERE token = ?', (token,)).fetchone()
    return _share_to_out(row, bool(pw_hash))


@router.get('/{project_id}/shares', response_model=list[ProjectShareOut])
def list_project_shares(project_id: int, user: dict = Depends(get_current_user)) -> list[ProjectShareOut]:
    require_project_access(project_id, user, 'editor')
    with get_db() as conn:
        rows = conn.execute(
            'SELECT * FROM project_shares WHERE project_id = ? ORDER BY id DESC',
            (project_id,),
        ).fetchall()
    return [_share_to_out(r, bool(r['password_hash'])) for r in rows]


@router.delete('/shares/{share_id}')
def revoke_project_share(share_id: int, user: dict = Depends(get_current_user)) -> dict:
    """Revoke a share link AND remove every member who joined through it.

    Previously this only flipped `revoked=1` on the row, leaving everyone
    who had already accepted the link as a permanent project_members
    entry. That meant `revoke` did nothing to actively-using sharees,
    which is the opposite of what the word implies.

    Now: we set `revoked=1` so new accepts fail and *also* delete every
    project_members row whose `joined_via_share_id` matches this share.
    Direct members (added through MemberModal with `joined_via_share_id
    IS NULL`) are left alone.
    """
    with get_db() as conn:
        row = conn.execute('SELECT project_id FROM project_shares WHERE id = ?', (share_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Share not found')
        require_project_access(int(row['project_id']), user, 'editor')
        conn.execute('UPDATE project_shares SET revoked = 1 WHERE id = ?', (share_id,))
        kicked = conn.execute(
            'DELETE FROM project_members WHERE project_id = ? AND joined_via_share_id = ? RETURNING user_id',
            (int(row['project_id']), share_id),
        ).fetchall()
    from . import privacy
    privacy.record_audit(user, 'project.share.revoke',
                         target_type='project_share', target_id=share_id,
                         details={'kicked_user_ids': [int(r['user_id']) for r in kicked]})
    return {'ok': True, 'members_kicked': len(kicked)}


class ShareMemberOut(BaseModel):
    user_id: int
    email: str
    display_name: str | None
    joined_at: str | None


@router.get('/shares/{share_id}/members', response_model=list[ShareMemberOut])
def list_share_members(share_id: int, user: dict = Depends(get_current_user)) -> list[ShareMemberOut]:
    """Who has accepted this specific share link. Lets the owner see the
    real impact before revoking."""
    with get_db() as conn:
        share = conn.execute('SELECT project_id FROM project_shares WHERE id = ?', (share_id,)).fetchone()
        if not share:
            raise HTTPException(status_code=404, detail='Share not found')
        require_project_access(int(share['project_id']), user, 'editor')
        rows = conn.execute(
            'SELECT u.id, u.email, u.display_name, pm.joined_at '
            'FROM project_members pm JOIN users u ON u.id = pm.user_id '
            'WHERE pm.joined_via_share_id = ? ORDER BY pm.joined_at',
            (share_id,),
        ).fetchall()
    return [
        ShareMemberOut(user_id=r['id'], email=r['email'], display_name=r['display_name'], joined_at=r['joined_at'])
        for r in rows
    ]


@router.get('/shared/{token}', response_model=SharedProjectPreview)
def preview_shared_project(token: str) -> SharedProjectPreview:
    """Public — does NOT require login. Returns the metadata the accept page
    shows before the user decides to claim the share. Does not reveal file
    contents or owner identity beyond email."""
    with get_db() as conn:
        row = conn.execute(
            'SELECT s.*, p.name AS project_name, p.owner_id, u.email AS owner_email '
            'FROM project_shares s '
            'JOIN projects p ON s.project_id = p.id '
            'JOIN users u ON p.owner_id = u.id '
            'WHERE s.token = ?', (token,),
        ).fetchone()
        if not row or int(row['revoked']) == 1:
            raise HTTPException(status_code=404, detail='Share not found or revoked')
        if _is_expired(row['expires_at']):
            raise HTTPException(status_code=410, detail='Share link has expired')
        # File count for a friendlier preview.
        diagrams_dir = settings.projects_diagrams_dir(int(row['project_id']))
        file_count = sum(1 for _ in diagrams_dir.rglob('*.puml')) if diagrams_dir.exists() else 0
    return SharedProjectPreview(
        project_name=row['project_name'],
        owner_email=row['owner_email'],
        access=row['access'],
        requires_password=bool(row['password_hash']),
        expires_at=row['expires_at'],
        file_count=file_count,
    )


@router.get('/embed/{token}/files')
def embed_list_files(token: str) -> dict:
    """Public — lists diagram files in a shared project so the embed page can
    build a picker. Password-protected shares are NOT embeddable: anyone with
    the URL can render them, so a password would be meaningless."""
    with get_db() as conn:
        share = conn.execute('SELECT * FROM project_shares WHERE token = ?', (token,)).fetchone()
        if not share or int(share['revoked']) == 1:
            raise HTTPException(status_code=404, detail='Share not found or revoked')
        if _is_expired(share['expires_at']):
            raise HTTPException(status_code=410, detail='Share link has expired')
        if share['password_hash']:
            raise HTTPException(status_code=403, detail='Password-protected shares cannot be embedded')
        project_id = int(share['project_id'])
    diagrams_dir = settings.projects_diagrams_dir(project_id)
    if not diagrams_dir.exists():
        return {'files': []}
    files = sorted(
        str(p.relative_to(diagrams_dir).as_posix())
        for p in diagrams_dir.rglob('*.puml')
        if p.is_file()
    )
    return {'files': files}


@router.get('/embed/{token}/render')
def embed_render(token: str, file: str | None = None) -> Response:
    """Public — renders a single diagram from a shared project as SVG. No
    auth required because the token itself is the capability. Use with
    `<img src=...>` or `<iframe>` for embeds."""
    with get_db() as conn:
        share = conn.execute('SELECT * FROM project_shares WHERE token = ?', (token,)).fetchone()
        if not share or int(share['revoked']) == 1:
            raise HTTPException(status_code=404, detail='Share not found or revoked')
        if _is_expired(share['expires_at']):
            raise HTTPException(status_code=410, detail='Share link has expired')
        if share['password_hash']:
            raise HTTPException(status_code=403, detail='Password-protected shares cannot be embedded')
        project_id = int(share['project_id'])

    diagrams_dir = settings.projects_diagrams_dir(project_id)
    if not diagrams_dir.exists():
        raise HTTPException(status_code=404, detail='Project has no diagrams')
    if not file:
        first = next((p for p in diagrams_dir.rglob('*.puml') if p.is_file()), None)
        if first is None:
            raise HTTPException(status_code=404, detail='Project has no diagrams')
        target = first
    else:
        rel = file.lstrip('/').replace('\\', '/')
        target = (diagrams_dir / rel).resolve()
        try:
            target.relative_to(diagrams_dir.resolve())
        except ValueError:
            raise HTTPException(status_code=400, detail='Invalid file path')
        if not target.exists() or not target.is_file():
            raise HTTPException(status_code=404, detail='File not found')

    from . import renderer
    source = target.read_text(encoding='utf-8')
    result = renderer.render_svg(source, target.name, None)
    if not result.ok or not result.svg:
        err = (result.error or 'render failed').replace('<', '&lt;').replace('>', '&gt;')
        fallback = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="60">'
            f'<text x="10" y="30" font-family="monospace" fill="#c00">{err}</text></svg>'
        )
        return Response(content=fallback, media_type='image/svg+xml')
    return Response(content=result.svg, media_type='image/svg+xml')


@router.post('/shared/{token}/accept', response_model=ProjectOut)
def accept_shared_project(
    token: str,
    payload: AcceptShareRequest,
    user: dict = Depends(get_current_user),
) -> ProjectOut:
    """Claim a share — adds the current user to project_members with the
    share's access level. Idempotent: re-accepting is a no-op."""
    with get_db() as conn:
        share = conn.execute(
            'SELECT * FROM project_shares WHERE token = ?', (token,),
        ).fetchone()
        if not share or int(share['revoked']) == 1:
            raise HTTPException(status_code=404, detail='Share not found or revoked')
        if _is_expired(share['expires_at']):
            raise HTTPException(status_code=410, detail='Share link has expired')
        if share['password_hash']:
            if not payload.password or not _pwd_ctx.verify(payload.password, share['password_hash']):
                raise HTTPException(status_code=401, detail='Incorrect password')
        project = conn.execute(
            'SELECT id, name, owner_id FROM projects WHERE id = ?', (share['project_id'],),
        ).fetchone()
        if not project:
            raise HTTPException(status_code=404, detail='Project no longer exists')
        # Self-share is a no-op.
        if int(project['owner_id']) != int(user['id']):
            now = datetime.now(timezone.utc).isoformat()
            # If the user is already a member with a *higher* role (eg.
            # editor) than what this share grants, don't downgrade them —
            # they may have been added via a direct invite. But do update
            # joined_via_share_id so a later revoke can still kick them
            # if both happened to be true.
            existing = conn.execute(
                'SELECT role FROM project_members WHERE project_id = ? AND user_id = ?',
                (project['id'], user['id']),
            ).fetchone()
            if existing is None:
                conn.execute(
                    'INSERT INTO project_members (project_id, user_id, role, joined_via_share_id, joined_at) '
                    'VALUES (?, ?, ?, ?, ?)',
                    (project['id'], user['id'], share['access'], share['id'], now),
                )
            elif _role_rank(share['access']) > _role_rank(existing['role']):
                # New share grants more than they had — upgrade.
                conn.execute(
                    'UPDATE project_members SET role = ?, joined_via_share_id = ?, joined_at = ? '
                    'WHERE project_id = ? AND user_id = ?',
                    (share['access'], share['id'], now, project['id'], user['id']),
                )
    role = 'owner' if int(project['owner_id']) == int(user['id']) else share['access']
    return ProjectOut(id=project['id'], name=project['name'], owner_id=project['owner_id'], role=role)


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
