"""Zip archive downloads for folders and whole projects.

Storage model: every project owns a directory tree at
``<data_dir>/projects/<project_id>/diagrams``. Files live directly on disk, so a
download is a walk of that tree.

Archive layout: entry names are relative to the download target.
- whole project -> names relative to ``diagrams/`` (``arch/system.puml``)
- folder        -> names relative to that folder (``detail/sequence.puml``)

An empty folder (or a project with no diagrams) yields a valid zip with zero
entries rather than an error. Directory entries are not stored, so nested empty
subfolders are omitted. Hidden files/dirs and extensions outside
``ALLOWED_EXTENSIONS`` are skipped, mirroring what the workspace tree shows.
"""

import re
import tempfile
import unicodedata
import zipfile
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

from .database import get_db
from .security import ALLOWED_EXTENSIONS, resolve_workspace_file
from .workspace import diagrams_root

# Archives up to this size are built in memory; larger ones spill to a temp file
# so huge projects never sit fully in RAM.
SPOOL_MEMORY_BYTES = 8 * 1024 * 1024
STREAM_CHUNK_BYTES = 64 * 1024
FALLBACK_ARCHIVE_NAME = 'archive'

_CONTROL_CHARS = re.compile(r'[\x00-\x1f\x7f]')
_UNSAFE_SLUG_CHARS = re.compile(r'[^A-Za-z0-9._-]+')


def _project_name(project_id: int) -> str:
    with get_db() as conn:
        row = conn.execute('SELECT name FROM projects WHERE id = ?', (project_id,)).fetchone()
    return row['name'] if row else f'project-{project_id}'


def _slugify(name: str) -> str:
    """ASCII-safe archive basename: no quotes, slashes, or control chars."""
    normalized = unicodedata.normalize('NFKD', name)
    ascii_name = normalized.encode('ascii', 'ignore').decode('ascii')
    slug = _UNSAFE_SLUG_CHARS.sub('-', ascii_name).strip('-._')
    slug = re.sub(r'-{2,}', '-', slug)
    return slug[:80] or FALLBACK_ARCHIVE_NAME


def _content_disposition(name: str) -> str:
    filename = f'{_slugify(name)}.zip'
    if filename.isascii():
        return f'attachment; filename="{filename}"'
    return (
        f'attachment; filename="{FALLBACK_ARCHIVE_NAME}.zip"; '
        f"filename*=UTF-8''{quote(filename, safe='')}"
    )


def _sanitize_entry_component(part: str) -> str | None:
    """Make one path segment safe to store as a zip entry component."""
    cleaned = _CONTROL_CHARS.sub('_', part).replace('\\', '_')
    if cleaned in {'', '.', '..'}:
        return None
    return cleaned


def _entry_name(relative: Path) -> str | None:
    parts = [_sanitize_entry_component(part) for part in relative.parts]
    if not parts or any(part is None for part in parts):
        return None
    return '/'.join(part for part in parts if part is not None)


def iter_archive_entries(base: Path) -> Iterator[tuple[Path, str]]:
    """Yield ``(file_on_disk, entry_name)`` for every downloadable file under base.

    Skips hidden entries, unsupported extensions and symlinks that escape the
    download root, so an archive can never contain a path outside the workspace.
    """
    base_resolved = base.resolve()
    for path in sorted(base.rglob('*'), key=lambda p: p.as_posix().lower()):
        relative = path.relative_to(base)
        if any(part.startswith('.') for part in relative.parts):
            continue
        if path.suffix.lower() not in ALLOWED_EXTENSIONS:
            continue
        resolved = path.resolve(strict=False)
        if resolved == base_resolved or base_resolved not in resolved.parents:
            continue
        if not resolved.is_file():
            continue
        entry_name = _entry_name(relative)
        if entry_name is None:
            continue
        yield resolved, entry_name


def _stream_spool(spool) -> Iterator[bytes]:
    try:
        while True:
            chunk = spool.read(STREAM_CHUNK_BYTES)
            if not chunk:
                break
            yield chunk
    finally:
        spool.close()


def build_archive_response(project_id: int, raw_path: str | None = None) -> StreamingResponse:
    """Build a zip of a folder (``raw_path``) or the whole project (``raw_path`` empty)."""
    root = diagrams_root(project_id)
    if raw_path is None or not raw_path.strip():
        target = root
        archive_name = _project_name(project_id)
    else:
        target = resolve_workspace_file(root, raw_path, require_allowed_extension=False)
        if not target.exists() or not target.is_dir():
            raise HTTPException(status_code=404, detail='Folder not found')
        archive_name = target.name

    spool = tempfile.SpooledTemporaryFile(max_size=SPOOL_MEMORY_BYTES, mode='w+b')
    try:
        with zipfile.ZipFile(spool, 'w', compression=zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
            for file_path, entry_name in iter_archive_entries(target):
                try:
                    archive.write(file_path, arcname=entry_name)
                except OSError:
                    # File vanished between walk and read — skip it instead of failing the download.
                    continue
        size = spool.tell()
        spool.seek(0)
    except BaseException:
        spool.close()
        raise

    return StreamingResponse(
        _stream_spool(spool),
        media_type='application/zip',
        headers={
            'Content-Disposition': _content_disposition(archive_name),
            'Content-Length': str(size),
            'X-Content-Type-Options': 'nosniff',
        },
    )
