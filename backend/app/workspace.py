from datetime import UTC, datetime
from pathlib import Path
import re

from fastapi import HTTPException

from .config import settings
from .models import TreeNode, VersionInfo
from .security import ALLOWED_EXTENSIONS, resolve_workspace_file


VERSION_ID_PATTERN = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{6}Z(?:-\d{2})?$')

# Module-level sentinel to prevent migration from running multiple times per process
_migration_done: bool = False


def _migrate_legacy_data() -> None:
    """Move /data/diagrams -> /data/users/1/diagrams on first run after upgrade."""
    global _migration_done
    if _migration_done:
        return

    legacy = settings.data_dir / 'diagrams'
    new_root = settings.diagrams_dir
    if legacy.exists() and not new_root.exists():
        new_root.parent.mkdir(parents=True, exist_ok=True)
        try:
            legacy.rename(new_root)
        except FileNotFoundError:
            pass  # another worker already moved it
        except OSError as exc:
            import errno as errno_mod
            if exc.errno != errno_mod.EXDEV:
                raise
            import shutil
            shutil.copytree(legacy, new_root)
            shutil.rmtree(legacy)

    legacy_versions = settings.data_dir / '.versions'
    new_versions = settings.versions_dir
    if legacy_versions.exists() and not new_versions.exists():
        new_versions.parent.mkdir(parents=True, exist_ok=True)
        try:
            legacy_versions.rename(new_versions)
        except FileNotFoundError:
            pass  # another worker already moved it
        except OSError as exc:
            import errno as errno_mod
            if exc.errno != errno_mod.EXDEV:
                raise
            import shutil
            shutil.copytree(legacy_versions, new_versions)
            shutil.rmtree(legacy_versions)

    _migration_done = True


def diagrams_root() -> Path:
    _migrate_legacy_data()
    root = settings.diagrams_dir
    root.mkdir(parents=True, exist_ok=True)
    return root


def _relative(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def versions_root() -> Path:
    return settings.versions_dir


def _version_directory(raw_path: str) -> Path:
    diagram_path = resolve_workspace_file(diagrams_root(), raw_path)
    relative = diagram_path.relative_to(diagrams_root())
    base = versions_root().resolve(strict=False)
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


def create_version_snapshot(raw_path: str, content: str) -> str:
    version_dir = _version_directory(raw_path)
    version_dir.mkdir(parents=True, exist_ok=True)
    version_path = _next_version_path(version_dir)
    version_path.write_text(content, encoding='utf-8')
    return version_path.stem


def list_versions(raw_path: str) -> list[VersionInfo]:
    version_dir = _version_directory(raw_path)
    if not version_dir.exists():
        return []
    versions: list[VersionInfo] = []
    for version_path in version_dir.glob('*.puml'):
        version_id = version_path.stem
        if not VERSION_ID_PATTERN.fullmatch(version_id):
            continue
        stat = version_path.stat()
        versions.append(VersionInfo(id=version_id, created_at=version_id, size=stat.st_size))
    return sorted(versions, key=lambda version: version.id, reverse=True)


def restore_version(raw_path: str, version_id: str) -> tuple[str, str]:
    version_id = _validate_version_id(version_id)
    version_path = _version_directory(raw_path) / f'{version_id}.puml'
    if not version_path.exists() or not version_path.is_file():
        raise HTTPException(status_code=404, detail='Version not found')
    content = version_path.read_text(encoding='utf-8')
    saved_path = write_file(raw_path, content, overwrite=True)
    return saved_path, content


def list_tree() -> list[TreeNode]:
    root = diagrams_root()

    def build(path: Path) -> TreeNode | None:
        if path.is_dir():
            children = [node for child in sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())) if not child.name.startswith('.') for node in [build(child)] if node is not None]
            return TreeNode(type='folder', name=path.name, path=_relative(path, root), children=children)
        if path.suffix.lower() in ALLOWED_EXTENSIONS:
            return TreeNode(type='file', name=path.name, path=_relative(path, root))
        return None

    return [node for child in sorted(root.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())) if not child.name.startswith('.') for node in [build(child)] if node is not None]


def read_file(raw_path: str) -> str:
    path = resolve_workspace_file(diagrams_root(), raw_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    return path.read_text(encoding='utf-8')


def write_file(raw_path: str, content: str, *, overwrite: bool = True) -> str:
    root = diagrams_root()
    path = resolve_workspace_file(root, raw_path)
    if path.exists() and not overwrite:
        raise HTTPException(status_code=409, detail='File already exists')
    if path.exists() and path.is_file() and overwrite:
        previous_content = path.read_text(encoding='utf-8')
        if previous_content != content:
            create_version_snapshot(raw_path, previous_content)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding='utf-8')
    return path.relative_to(root).as_posix()


def delete_file(raw_path: str) -> str:
    path = resolve_workspace_file(diagrams_root(), raw_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    rel = path.relative_to(diagrams_root()).as_posix()
    path.unlink()
    return rel


def create_folder(raw_path: str) -> str:
    root = diagrams_root()
    path = resolve_workspace_file(root, raw_path, require_allowed_extension=False)
    if path.exists():
        raise HTTPException(status_code=409, detail='Folder already exists')
    path.mkdir(parents=True, exist_ok=False)
    return path.relative_to(root).as_posix()



def delete_folder(raw_path: str) -> str:
    import shutil
    root = diagrams_root()
    path = resolve_workspace_file(root, raw_path, require_allowed_extension=False)
    if not path.exists() or not path.is_dir():
        raise HTTPException(status_code=404, detail='Folder not found')
    rel = path.relative_to(root).as_posix()
    shutil.rmtree(path)
    return rel
def duplicate_file(source_raw_path: str, target_raw_path: str) -> str:
    root = diagrams_root()
    source = resolve_workspace_file(root, source_raw_path)
    target = resolve_workspace_file(root, target_raw_path)
    if not source.exists() or not source.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    if target.exists():
        raise HTTPException(status_code=409, detail='Destination exists')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(source.read_text(encoding='utf-8'), encoding='utf-8')
    return target.relative_to(root).as_posix()


def rename_file(old_raw_path: str, new_raw_path: str) -> str:
    old_path = resolve_workspace_file(diagrams_root(), old_raw_path)
    new_path = resolve_workspace_file(diagrams_root(), new_raw_path)
    if not old_path.exists() or not old_path.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    if new_path.exists():
        raise HTTPException(status_code=409, detail='Destination exists')
    new_path.parent.mkdir(parents=True, exist_ok=True)
    old_path.rename(new_path)
    return new_path.relative_to(diagrams_root()).as_posix()


def _build_tree(path: Path, root: Path) -> TreeNode | None:
    """Recursively build a TreeNode for path, relative to root."""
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


def list_tree_for_user(user_id: int) -> list:
    """List the file tree for a specific user (admin use)."""
    _migrate_legacy_data()  # ensure one-time migration has run
    root = settings.data_dir / 'users' / str(user_id) / 'diagrams'
    if not root.exists():
        return []
    return [
        node
        for child in sorted(root.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        if not child.name.startswith('.')
        for node in [_build_tree(child, root)]
        if node is not None
    ]


def delete_file_for_user(user_id: int, path: str) -> str:
    """Delete a file belonging to a specific user (admin use)."""
    _migrate_legacy_data()  # ensure one-time migration has run
    root = settings.data_dir / 'users' / str(user_id) / 'diagrams'
    target = resolve_workspace_file(root, path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail='File not found')
    target.unlink()
    return target.relative_to(root).as_posix()
