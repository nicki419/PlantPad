from pathlib import Path, PurePosixPath

from fastapi import HTTPException

ALLOWED_EXTENSIONS = {'.puml', '.plantuml', '.iuml', '.md', '.txt'}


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
