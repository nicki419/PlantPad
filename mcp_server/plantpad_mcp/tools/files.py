"""File and folder tools: list, read, create, rename, delete.

Every handler goes through PlantPad's own storage layer
(``backend/app/workspace.py``) and path guard
(``backend/app/security.py``), imported via
:func:`plantpad_mcp.plantpad.import_backend`. Nothing here re-implements
storage: MCP writes land in the same ``projects/<id>/diagrams`` tree the web app
serves — and ``workspace.write_file`` takes the same version snapshots — so the
two views cannot drift apart.

The only rules this module adds are the ones an MCP client needs beyond the web
API: the ``create_parents`` / ``overwrite`` / ``recursive`` gates and turning
missing paths into structured ``not_found`` errors instead of raw exceptions.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

from .. import plantpad
from ..context import ToolContext
from ..errors import ToolError
from ..registry import ToolRegistry, ToolSpec
from ..schemas import (
    CreateFileInput,
    CreateFileOutput,
    CreateFolderInput,
    CreateFolderOutput,
    DeleteFileInput,
    DeleteFileOutput,
    DeleteFolderInput,
    DeleteFolderOutput,
    FileNode,
    ListFilesInput,
    ListFilesOutput,
    ReadFileInput,
    ReadFileOutput,
    RenameFileInput,
    RenameFileOutput,
)

LIST_FILES_DESCRIPTION = """\
List a project's files and folders as a tree.

Paths are project-relative. With `path` omitted the whole project is listed;
`recursive` (default true) nests each folder's children instead of returning
folders as empty leaves. File sizes and modification times are included, so a
client can decide what to read or replace. Hidden entries and file types the
editor does not open are skipped, exactly as in the web app's sidebar.
"""

CREATE_FILE_DESCRIPTION = """\
Create a PlantUML (or .md/.txt) file inside a project, optionally with initial
content. Parent folders must exist unless `create_parents` is true, and an
existing file is only replaced when `overwrite` is true (otherwise the call
fails with `conflict`). The path is project-relative; absolute paths, `..`
segments, hidden `.folder` components and symlinks that lead outside the
project are rejected. Returns the stored path, size, modification time and
whether the file was new.
"""

DELETE_FILE_DESCRIPTION = """\
Delete a single file from a project. Fails with `not_found` when the path does
not exist or is a folder. Version history snapshots are left untouched.
"""

CREATE_FOLDER_DESCRIPTION = """\
Create a folder inside a project. Parents must exist unless `create_parents` is
true; creating a path that already exists fails with `conflict`. The path is
project-relative and subject to the same traversal guard as file writes.
"""

DELETE_FOLDER_DESCRIPTION = """\
Delete a folder from a project. An empty folder is removed directly; a folder
that still contains files or subfolders is only removed when `recursive` is
true, otherwise the call fails with `validation_failed`. Fails with `not_found`
when the path is missing or is a file.
"""

READ_FILE_DESCRIPTION = """\
Read a text file from a project (PlantUML source, .md or .txt) and return its
contents together with its size and modification time. The path is
project-relative and cannot escape the project; only the editor's text
extensions are readable. Fails with `not_found` when nothing exists at the path
and with `invalid_arguments` when it is not a readable file.
"""

RENAME_FILE_DESCRIPTION = """\
Move or rename a file inside a project. The destination must not exist yet and
its parent folder must exist unless `create_parents` is true. Both paths are
project-relative and subject to the traversal guard. Returns the new path, the
previous path, size and modification time. Version history is stored per file
path, so moving a diagram starts a fresh history at the new location.
"""


# ---------------------------------------------------------------------------
# Storage helpers
# ---------------------------------------------------------------------------


def _workspace(ctx: ToolContext):
    return plantpad.import_backend("workspace", ctx.config)


def _diagrams_root(ctx: ToolContext, project_id: int, minimum: str) -> Path:
    """Authorise the configured user and return the project's diagram root.

    Reuses the web app's ACL (``projects.require_project_access``), so an
    unknown project id becomes ``not_found`` and a user with viewer rights
    cannot write, exactly like the HTTP API.
    """
    plantpad.ensure_database(ctx.config)
    projects = plantpad.import_backend("projects", ctx.config)
    projects.require_project_access(project_id, ctx.user, minimum)
    return _workspace(ctx).diagrams_root(project_id).resolve()


def _resolve(ctx: ToolContext, base: Path, raw_path: str, *, allow_extension: bool = True) -> Path:
    """Resolve a project-relative path, rejecting anything outside ``base``.

    Delegates to ``backend/app/security.resolve_workspace_file``: no absolute
    paths, no ``..``/``.``/empty components, no hidden components, an extension
    allow-list for files, and a ``resolve()`` containment check that also stops
    symlink escapes. Its HTTP 400 becomes ``invalid_arguments`` so clients get a
    structured error naming the offending path.
    """
    security = plantpad.import_backend("security", ctx.config)
    try:
        return security.resolve_workspace_file(
            base, raw_path, require_allowed_extension=allow_extension
        )
    except Exception as exc:  # noqa: BLE001 - duck-typed HTTPException, see registry
        if getattr(exc, "status_code", None) == 400:
            detail = getattr(exc, "detail", None) or "Invalid path"
            raise ToolError(
                "invalid_arguments",
                str(detail),
                details={"field": "path", "path": raw_path},
            ) from exc
        raise


def _relative(base: Path, path: Path) -> str:
    return path.relative_to(base).as_posix()


def _iso(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, UTC).isoformat()


def _require_parent(
    ctx: ToolContext,
    base: Path,
    path: Path,
    raw_path: str,
    create_parents: bool,
    *,
    field: str = "path",
) -> None:
    """Enforce the ``create_parents`` gate for a path about to be written.

    Walks the resolved parent chain so a component that is an existing *file*
    becomes ``conflict`` (instead of an opaque ``NotADirectoryError``), and a
    missing parent becomes ``not_found`` unless the caller asked for it to be
    created.
    """
    current = base
    for part in path.relative_to(base).parts[:-1]:
        current = current / part
        if current.exists():
            if not current.is_dir():
                raise ToolError(
                    "conflict",
                    f"{_relative(base, current)!r} is a file, not a folder.",
                    details={"field": field, "path": raw_path},
                )
            continue
        if not create_parents:
            raise ToolError(
                "not_found",
                (
                    f"Parent folder {_relative(base, current)!r} does not exist. "
                    "Repeat the call with create_parents=true to create it."
                ),
                details={
                    "field": "create_parents",
                    "path": raw_path,
                    "missing_parent": _relative(base, current),
                },
            )
        return


def _visible_entries(base: Path, folder: Path) -> list[Path]:
    """Children of ``folder`` the web app would show, in the same order.

    Hidden names are skipped (the path guard refuses them anyway) and symlinks
    that resolve outside the project are ignored, so a listing can never leak
    paths from outside the workspace.
    """
    try:
        entries = sorted(
            folder.iterdir(), key=lambda entry: (not entry.is_dir(), entry.name.lower())
        )
    except OSError:
        return []
    visible: list[Path] = []
    for entry in entries:
        if entry.name.startswith("."):
            continue
        if entry.is_symlink():
            try:
                target = entry.resolve(strict=True)
            except OSError:
                continue
            if target != base and base not in target.parents:
                continue
        visible.append(entry)
    return visible


def _build_nodes(
    ctx: ToolContext,
    base: Path,
    folder: Path,
    *,
    recursive: bool,
    seen: frozenset[Path],
) -> list[FileNode]:
    security = plantpad.import_backend("security", ctx.config)
    nodes: list[FileNode] = []
    for entry in _visible_entries(base, folder):
        try:
            stat = entry.stat()
        except OSError:  # pragma: no cover - raced with a concurrent delete
            continue
        if entry.is_dir():
            resolved = entry.resolve()
            nodes.append(
                FileNode(
                    type="folder",
                    name=entry.name,
                    path=_relative(base, entry),
                    modified=_iso(stat.st_mtime),
                    children=(
                        None
                        if resolved in seen or not recursive
                        else _build_nodes(
                            ctx,
                            base,
                            entry,
                            recursive=recursive,
                            seen=seen | {resolved},
                        )
                    ),
                )
            )
            continue
        if entry.suffix.lower() not in security.ALLOWED_EXTENSIONS:
            continue
        nodes.append(
            FileNode(
                type="file",
                name=entry.name,
                path=_relative(base, entry),
                size=stat.st_size,
                modified=_iso(stat.st_mtime),
            )
        )
    return nodes


def _count_tree(
    ctx: ToolContext, base: Path, folder: Path, *, seen: frozenset[Path]
) -> tuple[int, int]:
    """Count ``(files, folders)`` below ``folder`` with the same filters as the listing."""
    security = plantpad.import_backend("security", ctx.config)
    files = folders = 0
    for entry in _visible_entries(base, folder):
        if entry.is_dir():
            resolved = entry.resolve()
            if resolved in seen:
                continue
            folders += 1
            nested_files, nested_folders = _count_tree(ctx, base, entry, seen=seen | {resolved})
            files += nested_files
            folders += nested_folders
        elif entry.suffix.lower() in security.ALLOWED_EXTENSIONS:
            files += 1
    return files, folders


def _count_entries(path: Path) -> int:
    """Number of files and folders ``shutil.rmtree`` would remove."""
    total = 0
    for _dirpath, dirnames, filenames in os.walk(path, followlinks=False):
        total += len(dirnames) + len(filenames)
    return total


# ---------------------------------------------------------------------------
# Handlers
# ---------------------------------------------------------------------------


def _list_files(ctx: ToolContext, args: ListFilesInput) -> ListFilesOutput:
    base = _diagrams_root(ctx, args.project_id, "viewer")
    if args.path:
        folder = _resolve(ctx, base, args.path, allow_extension=False)
        if not folder.exists():
            raise ToolError(
                "not_found",
                f"Folder {args.path!r} does not exist in project {args.project_id}.",
                details={"path": args.path, "project_id": args.project_id},
            )
        if not folder.is_dir():
            raise ToolError(
                "validation_failed",
                f"{args.path!r} is a file, not a folder.",
                details={"path": args.path, "project_id": args.project_id},
            )
    else:
        folder = base

    seen = frozenset({folder.resolve()})
    nodes = _build_nodes(ctx, base, folder, recursive=args.recursive, seen=seen)
    file_count, folder_count = _count_tree(ctx, base, folder, seen=seen)
    return ListFilesOutput(
        project_id=args.project_id,
        path="" if folder == base else _relative(base, folder),
        nodes=nodes,
        file_count=file_count,
        folder_count=folder_count,
    )


def _create_file(ctx: ToolContext, args: CreateFileInput) -> CreateFileOutput:
    base = _diagrams_root(ctx, args.project_id, "editor")
    path = _resolve(ctx, base, args.path)
    _require_parent(ctx, base, path, args.path, args.create_parents)

    existed = path.exists()
    if existed and path.is_dir():
        raise ToolError(
            "conflict",
            f"{args.path!r} is a folder, not a file.",
            details={"path": args.path, "project_id": args.project_id},
        )
    if existed and not args.overwrite:
        raise ToolError(
            "conflict",
            (
                f"File {args.path!r} already exists. "
                "Repeat the call with overwrite=true to replace it."
            ),
            details={"field": "overwrite", "path": args.path, "project_id": args.project_id},
        )

    # workspace.write_file also snapshots the previous content into the project's
    # version history when overwriting, so MCP edits stay recoverable in the app.
    _workspace(ctx).write_file(args.path, args.content, args.project_id, overwrite=args.overwrite)
    stat = path.stat()
    return CreateFileOutput(
        path=_relative(base, path),
        type="file",
        size=stat.st_size,
        modified=_iso(stat.st_mtime),
        created=not existed,
    )


def _delete_file(ctx: ToolContext, args: DeleteFileInput) -> DeleteFileOutput:
    base = _diagrams_root(ctx, args.project_id, "editor")
    path = _resolve(ctx, base, args.path)
    if not path.exists() or not path.is_file():
        raise ToolError(
            "not_found",
            f"File {args.path!r} does not exist in project {args.project_id}.",
            details={"path": args.path, "project_id": args.project_id},
        )
    stat = path.stat()
    saved_path = _workspace(ctx).delete_file(args.path, args.project_id)
    return DeleteFileOutput(
        path=saved_path,
        type="file",
        deleted=True,
        size=stat.st_size,
        modified=_iso(stat.st_mtime),
    )


def _create_folder(ctx: ToolContext, args: CreateFolderInput) -> CreateFolderOutput:
    base = _diagrams_root(ctx, args.project_id, "editor")
    path = _resolve(ctx, base, args.path, allow_extension=False)
    if path.exists():
        kind = "folder" if path.is_dir() else "file"
        raise ToolError(
            "conflict",
            f"{args.path!r} already exists as a {kind}.",
            details={"path": args.path, "project_id": args.project_id, "existing_type": kind},
        )
    _require_parent(ctx, base, path, args.path, args.create_parents)
    try:
        path.mkdir(parents=True, exist_ok=False)
    except FileExistsError as exc:  # pragma: no cover - raced with a concurrent create
        raise ToolError(
            "conflict",
            f"{args.path!r} already exists.",
            details={"path": args.path, "project_id": args.project_id},
        ) from exc
    stat = path.stat()
    return CreateFolderOutput(
        path=_relative(base, path),
        type="folder",
        created=True,
        size=None,
        modified=_iso(stat.st_mtime),
    )


def _delete_folder(ctx: ToolContext, args: DeleteFolderInput) -> DeleteFolderOutput:
    base = _diagrams_root(ctx, args.project_id, "editor")
    path = _resolve(ctx, base, args.path, allow_extension=False)
    if not path.exists() or not path.is_dir():
        raise ToolError(
            "not_found",
            f"Folder {args.path!r} does not exist in project {args.project_id}.",
            details={"path": args.path, "project_id": args.project_id},
        )
    stat = path.stat()
    removed_entries = _count_entries(path)
    if removed_entries and not args.recursive:
        raise ToolError(
            "validation_failed",
            (
                f"Folder {args.path!r} still contains {removed_entries} entries. "
                "Repeat the call with recursive=true to delete them as well."
            ),
            details={
                "field": "recursive",
                "path": args.path,
                "project_id": args.project_id,
                "entries": removed_entries,
            },
        )
    saved_path = _workspace(ctx).delete_folder(args.path, args.project_id)
    return DeleteFolderOutput(
        path=saved_path,
        type="folder",
        deleted=True,
        removed_entries=removed_entries,
        size=None,
        modified=_iso(stat.st_mtime),
    )


def _read_file(ctx: ToolContext, args: ReadFileInput) -> ReadFileOutput:
    base = _diagrams_root(ctx, args.project_id, "viewer")
    path = _resolve(ctx, base, args.path)
    if not path.exists() or not path.is_file():
        raise ToolError(
            "not_found",
            f"File {args.path!r} does not exist in project {args.project_id}.",
            details={"path": args.path, "project_id": args.project_id},
        )
    stat = path.stat()
    content = _workspace(ctx).read_file(args.path, args.project_id)
    return ReadFileOutput(
        path=_relative(base, path),
        type="file",
        size=stat.st_size,
        modified=_iso(stat.st_mtime),
        content=content,
    )


def _rename_file(ctx: ToolContext, args: RenameFileInput) -> RenameFileOutput:
    base = _diagrams_root(ctx, args.project_id, "editor")
    source = _resolve(ctx, base, args.path)
    target = _resolve(ctx, base, args.new_path)
    if not source.exists() or not source.is_file():
        raise ToolError(
            "not_found",
            f"File {args.path!r} does not exist in project {args.project_id}.",
            details={"path": args.path, "project_id": args.project_id},
        )
    if target.exists():
        raise ToolError(
            "conflict",
            f"{args.new_path!r} already exists.",
            details={"field": "new_path", "path": args.new_path, "project_id": args.project_id},
        )
    _require_parent(ctx, base, target, args.new_path, args.create_parents, field="new_path")

    _workspace(ctx).rename_file(args.path, args.new_path, args.project_id)
    stat = target.stat()
    return RenameFileOutput(
        path=_relative(base, target),
        previous_path=_relative(base, source),
        type="file",
        size=stat.st_size,
        modified=_iso(stat.st_mtime),
    )


def register(registry: ToolRegistry) -> None:
    """Register the file/folder tool group."""
    registry.register(
        ToolSpec(
            name="list_files",
            title="List files",
            description=LIST_FILES_DESCRIPTION,
            input_model=ListFilesInput,
            output_model=ListFilesOutput,
            handler=_list_files,
            implemented=True,
            read_only=True,
            idempotent=True,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="read_file",
            title="Read file",
            description=READ_FILE_DESCRIPTION,
            input_model=ReadFileInput,
            output_model=ReadFileOutput,
            handler=_read_file,
            implemented=True,
            read_only=True,
            idempotent=True,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="create_file",
            title="Create file",
            description=CREATE_FILE_DESCRIPTION,
            input_model=CreateFileInput,
            output_model=CreateFileOutput,
            handler=_create_file,
            implemented=True,
            idempotent=False,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="rename_file",
            title="Rename or move file",
            description=RENAME_FILE_DESCRIPTION,
            input_model=RenameFileInput,
            output_model=RenameFileOutput,
            handler=_rename_file,
            implemented=True,
            idempotent=False,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="delete_file",
            title="Delete file",
            description=DELETE_FILE_DESCRIPTION,
            input_model=DeleteFileInput,
            output_model=DeleteFileOutput,
            handler=_delete_file,
            implemented=True,
            destructive=True,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="create_folder",
            title="Create folder",
            description=CREATE_FOLDER_DESCRIPTION,
            input_model=CreateFolderInput,
            output_model=CreateFolderOutput,
            handler=_create_folder,
            implemented=True,
            idempotent=False,
            tags=("files",),
        )
    )
    registry.register(
        ToolSpec(
            name="delete_folder",
            title="Delete folder",
            description=DELETE_FOLDER_DESCRIPTION,
            input_model=DeleteFolderInput,
            output_model=DeleteFolderOutput,
            handler=_delete_folder,
            implemented=True,
            destructive=True,
            tags=("files",),
        )
    )
