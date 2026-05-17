import re
import shutil
from datetime import UTC, datetime
from pathlib import Path

from fastapi import HTTPException

from .config import settings
from .models import TreeNode, VersionInfo
from .security import ALLOWED_EXTENSIONS, resolve_workspace_file

VERSION_ID_PATTERN = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{6}Z(?:-\d{2})?$')


def diagrams_root(project_id: int) -> Path:
    root = settings.projects_diagrams_dir(project_id)
    root.mkdir(parents=True, exist_ok=True)
    return root


def versions_root(project_id: int) -> Path:
    return settings.projects_versions_dir(project_id)


def _relative(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def _version_directory(raw_path: str, project_id: int) -> Path:
    diagram_path = resolve_workspace_file(diagrams_root(project_id), raw_path)
    relative = diagram_path.relative_to(diagrams_root(project_id))
    base = versions_root(project_id).resolve(strict=False)
    candidate = (base / relative).resolve(strict=False)
    if candidate == base or base not in candidate.parents:
        raise HTTPException(status_code=400, detail='Path must stay inside version storage')
    return candidate


def _validate_version_id(version_id: str) -> str:
    if not VERSION_ID_PATTERN.fullmatch(version_id):
        raise HTTPException(status_code=400, detail='Invalid version id')
    return version_id


def _next_version_path(version_dir: Path) -> Path:
    base_id = datetime.now(UTC).strftime('%Y-%m-%dT%H%M%SZ')
    candidate = version_dir / f'{base_id}.puml'
    suffix = 1
    while candidate.exists():
        candidate = version_dir / f'{base_id}-{suffix:02d}.puml'
        suffix += 1
    return candidate


def create_version_snapshot(raw_path: str, content: str, project_id: int) -> str:
    version_dir = _version_directory(raw_path, project_id)
    version_dir.mkdir(parents=True, exist_ok=True)
    version_path = _next_version_path(version_dir)
    version_path.write_text(content, encoding='utf-8')
    return version_path.stem


def list_versions(raw_path: str, project_id: int) -> list[VersionInfo]:
    version_dir = _version_directory(raw_path, project_id)
    if not version_dir.exists():
        return []
    versions: list[VersionInfo] = []
    for vp in version_dir.glob('*.puml'):
        vid = vp.stem
        if not VERSION_ID_PATTERN.fullmatch(vid):
            continue
        stat = vp.stat()
        versions.append(VersionInfo(id=vid, created_at=vid, size=stat.st_size))
    return sorted(versions, key=lambda v: v.id, reverse=True)


def restore_version(raw_path: str, version_id: str, project_id: int) -> tuple[str, str]:
    version_id = _validate_version_id(version_id)
    vp = _version_directory(raw_path, project_id) / f'{version_id}.puml'
    if not vp.exists() or not vp.is_file():
        raise HTTPException(status_code=404, detail='Version not found')
    content = vp.read_text(encoding='utf-8')
    saved_path = write_file(raw_path, content, project_id, overwrite=True)
    return saved_path, content


def read_version(raw_path: str, version_id: str, project_id: int) -> str:
    """Non-destructive read of a single version snapshot. Used by the diff
    UI to compare against the live file without restoring."""
    version_id = _validate_version_id(version_id)
    vp = _version_directory(raw_path, project_id) / f'{version_id}.puml'
    if not vp.exists() or not vp.is_file():
        raise HTTPException(status_code=404, detail='Version not found')
    return vp.read_text(encoding='utf-8')


def list_tree(project_id: int) -> list[TreeNode]:
    root = diagrams_root(project_id)

    def build(path: Path) -> TreeNode | None:
        if path.is_dir():
            children = [
                node
                for child in sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
                if not child.name.startswith('.')
                for node in [build(child)]
                if node is not None
            ]
            return TreeNode(type='folder', name=path.name, path=_relative(path, root), children=children)
        if path.suffix.lower() in ALLOWED_EXTENSIONS:
            return TreeNode(type='file', name=path.name, path=_relative(path, root))
        return None

    return [
        node
        for child in sorted(root.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        if not child.name.startswith('.')
        for node in [build(child)]
        if node is not None
    ]


def read_file(raw_path: str, project_id: int) -> str:
    path = resolve_workspace_file(diagrams_root(project_id), raw_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    return path.read_text(encoding='utf-8')


def write_file(raw_path: str, content: str, project_id: int, *, overwrite: bool = True) -> str:
    root = diagrams_root(project_id)
    path = resolve_workspace_file(root, raw_path)
    if path.exists() and not overwrite:
        raise HTTPException(status_code=409, detail='File already exists')
    if path.exists() and path.is_file() and overwrite:
        previous = path.read_text(encoding='utf-8')
        if previous != content:
            create_version_snapshot(raw_path, previous, project_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding='utf-8')
    return path.relative_to(root).as_posix()


def delete_file(raw_path: str, project_id: int) -> str:
    path = resolve_workspace_file(diagrams_root(project_id), raw_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    rel = path.relative_to(diagrams_root(project_id)).as_posix()
    path.unlink()
    return rel


def create_folder(raw_path: str, project_id: int) -> str:
    root = diagrams_root(project_id)
    path = resolve_workspace_file(root, raw_path, require_allowed_extension=False)
    if path.exists():
        raise HTTPException(status_code=409, detail='Folder already exists')
    path.mkdir(parents=True, exist_ok=False)
    return path.relative_to(root).as_posix()


def delete_folder(raw_path: str, project_id: int) -> str:
    root = diagrams_root(project_id)
    path = resolve_workspace_file(root, raw_path, require_allowed_extension=False)
    if not path.exists() or not path.is_dir():
        raise HTTPException(status_code=404, detail='Folder not found')
    rel = path.relative_to(root).as_posix()
    shutil.rmtree(path)
    return rel


def duplicate_file(source_raw_path: str, target_raw_path: str, project_id: int) -> str:
    root = diagrams_root(project_id)
    source = resolve_workspace_file(root, source_raw_path)
    target = resolve_workspace_file(root, target_raw_path)
    if not source.exists() or not source.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    if target.exists():
        raise HTTPException(status_code=409, detail='Destination exists')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(source.read_text(encoding='utf-8'), encoding='utf-8')
    return target.relative_to(root).as_posix()


def rename_file(old_raw_path: str, new_raw_path: str, project_id: int) -> str:
    root = diagrams_root(project_id)
    old_path = resolve_workspace_file(root, old_raw_path)
    new_path = resolve_workspace_file(root, new_raw_path)
    if not old_path.exists() or not old_path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    if new_path.exists():
        raise HTTPException(status_code=409, detail='Destination exists')
    new_path.parent.mkdir(parents=True, exist_ok=True)
    old_path.rename(new_path)
    return new_path.relative_to(root).as_posix()


def _build_tree(path: Path, root: Path) -> TreeNode | None:
    if path.is_dir():
        children = [
            node
            for child in sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
            if not child.name.startswith('.')
            for node in [_build_tree(child, root)]
            if node is not None
        ]
        return TreeNode(type='folder', name=path.name, path=_relative(path, root), children=children)
    if path.suffix.lower() in ALLOWED_EXTENSIONS:
        return TreeNode(type='file', name=path.name, path=_relative(path, root))
    return None


def list_tree_for_user(user_id: int) -> list[TreeNode]:
    """Aggregate a user's storage across every project they own. Each owned
    project becomes a virtual top-level folder named after the project, and
    its child nodes are the actual files. Paths are project-qualified
    (e.g. `__p5/diagrams/foo.puml`) so delete_file_for_user can resolve them."""
    from .database import get_db
    with get_db() as conn:
        projects = conn.execute(
            'SELECT id, name FROM projects WHERE owner_id = ? ORDER BY id',
            (user_id,),
        ).fetchall()
    result: list[TreeNode] = []
    for p in projects:
        pid = int(p['id'])
        pname = p['name']
        root = settings.projects_diagrams_dir(pid)
        if not root.exists():
            continue
        children = [
            node
            for child in sorted(root.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
            if not child.name.startswith('.')
            for node in [_build_tree(child, root)]
            if node is not None
        ]
        if not children:
            continue
        # Prefix descendant paths with the project tag so admin_delete_* can
        # route the path back to the right project root.
        def add_prefix(node: TreeNode, tag: str) -> TreeNode:
            new_path = f'{tag}/{node.path}' if node.path else tag
            if node.type == 'folder' and node.children:
                return TreeNode(
                    type='folder', name=node.name, path=new_path,
                    children=[add_prefix(c, tag) for c in node.children],
                )
            return TreeNode(type=node.type, name=node.name, path=new_path)
        tag = f'__p{pid}'
        prefixed = [add_prefix(c, tag) for c in children]
        result.append(TreeNode(
            type='folder',
            name=f'{pname} (project {pid})',
            path=tag,
            children=prefixed,
        ))
    return result


def _resolve_admin_path(user_id: int, path: str) -> tuple[int, Path]:
    """Decode a path returned by list_tree_for_user back to (project_id, abs_path),
    enforcing ownership by user_id."""
    from .database import get_db
    if not path.startswith('__p'):
        raise HTTPException(status_code=400, detail='Invalid path (missing project prefix)')
    pid_str, _, rel = path[3:].partition('/')
    try:
        pid = int(pid_str)
    except ValueError:
        raise HTTPException(status_code=400, detail='Invalid project id in path')
    with get_db() as conn:
        row = conn.execute(
            'SELECT owner_id FROM projects WHERE id = ?', (pid,),
        ).fetchone()
    if not row or int(row['owner_id']) != user_id:
        raise HTTPException(status_code=404, detail='Project not found for user')
    return pid, settings.projects_diagrams_dir(pid) if not rel else resolve_workspace_file(
        settings.projects_diagrams_dir(pid), rel, require_allowed_extension=False)


def delete_file_for_user(user_id: int, path: str) -> str:
    pid, target = _resolve_admin_path(user_id, path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    target.unlink()
    return f'__p{pid}/' + target.relative_to(settings.projects_diagrams_dir(pid)).as_posix()
