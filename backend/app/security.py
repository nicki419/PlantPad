import re
from pathlib import Path, PurePosixPath

from fastapi import HTTPException

ALLOWED_EXTENSIONS = {'.puml', '.plantuml', '.iuml', '.md', '.txt'}

# Characters that cannot appear in a Content-Disposition filename without
# breaking the header or leaking a directory component.
_UNSAFE_FILENAME_CHARS = re.compile(r'[\x00-\x1f\x7f"\\/]+')


def sanitize_download_filename(filename: str, *, fallback: str = 'diagram.puml') -> str:
    """Reduce a filename to a safe single-component download name.

    Keeps unicode letters (Starlette encodes non-ASCII names with RFC 5987),
    but drops control characters, quotes, and any path separators so the
    Content-Disposition header cannot be broken or redirected elsewhere.
    """
    base = _UNSAFE_FILENAME_CHARS.sub('-', Path(filename or '').name).strip(' .-')
    return base or fallback


def validate_relative_file_path(raw_path: str, *, require_allowed_extension: bool = True) -> PurePosixPath:
    if not raw_path or '\x00' in raw_path:
        raise HTTPException(status_code=400, detail='Invalid path')
    path = PurePosixPath(raw_path)
    if not path.parts or path.is_absolute() or any(part in {'..', '', '.'} for part in path.parts):
        raise HTTPException(status_code=400, detail='Path must stay inside workspace')
    if any(part.startswith('.') for part in path.parts):
        raise HTTPException(status_code=400, detail='Hidden paths are not allowed')
    if require_allowed_extension and Path(path.name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail='File extension is not allowed')
    return path


def resolve_workspace_file(root: Path, raw_path: str, *, require_allowed_extension: bool = True) -> Path:
    relative = validate_relative_file_path(raw_path, require_allowed_extension=require_allowed_extension)
    base = root.resolve()
    candidate = (base / Path(*relative.parts)).resolve(strict=False)
    if candidate == base or base not in candidate.parents:
        raise HTTPException(status_code=400, detail='Path must stay inside workspace')
    return candidate
