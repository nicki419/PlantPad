"""File and folder tools: list, create, delete.

Implementation lands in the "file and folder MCP tools" task; the schemas here
are the contract. Implemented handlers should go through
``backend/app/workspace.py`` (and ``backend/app/security.py`` for path
containment) via ``plantpad_mcp.plantpad.import_backend`` so MCP writes are
subject to the same traversal guard and extension allow-list as the web app.
"""

from __future__ import annotations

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
    ListFilesInput,
    ListFilesOutput,
)

LIST_FILES_DESCRIPTION = """\
List a project's files and folders as a tree.

Paths are project-relative. With `path` omitted the whole project is listed;
`recursive` (default true) nests each folder's children instead of returning
folders as empty leaves. File sizes and modification times are included, so a
client can decide what to read or replace.
"""

CREATE_FILE_DESCRIPTION = """\
Create a PlantUML (or .md/.txt) file inside a project, optionally with initial
content. Parent folders must exist unless `create_parents` is true, and an
existing file is only replaced when `overwrite` is true (otherwise the call
fails with `conflict`). The path is project-relative; absolute paths, `..`
segments and hidden `.folder` components are rejected. Returns the stored
path, size, modification time and whether the file was new.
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


def register(registry: ToolRegistry) -> None:
    """Register the file/folder tool group."""
    registry.register(
        ToolSpec(
            name="list_files",
            title="List files",
            description=LIST_FILES_DESCRIPTION,
            input_model=ListFilesInput,
            output_model=ListFilesOutput,
            implemented=False,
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
            implemented=False,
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
            implemented=False,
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
            implemented=False,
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
            implemented=False,
            destructive=True,
            tags=("files",),
        )
    )
