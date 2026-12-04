"""Project-level tools: list, create, delete.

The handlers deliberately go through ``backend/app/projects.py`` and the shared
SQLite database instead of copying its queries, so projects created here are the
same rows and directories the web app serves. Only the rules MCP clients need
beyond the web API live in this module: name validation with path separators,
case-insensitive duplicate rejection, and the ``confirm`` gate on delete.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .. import plantpad
from ..context import ToolContext
from ..errors import ToolError
from ..registry import ToolRegistry, ToolSpec
from ..schemas import (
    CreateProjectInput,
    CreateProjectOutput,
    DeleteProjectInput,
    DeleteProjectOutput,
    ListProjectsInput,
    ListProjectsOutput,
    ProjectSummary,
)

# Characters that make a project name look like a path. Names are never used as
# directory names (directories are keyed by id), but a separator in a name is
# always a mistake and would confuse clients that echo it into paths.
_NAME_SEPARATORS = ("/", "\\")

_DUPLICATE_PROJECT_SQL = """
SELECT p.id, p.name
FROM projects p
LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
WHERE p.name = ? COLLATE NOCASE
  AND (p.owner_id = ? OR pm.user_id = ?)
ORDER BY p.id
LIMIT 1
"""

LIST_PROJECTS_DESCRIPTION = """\
List the PlantPad projects the acting user can see.

Returns each project's numeric id (the identifier every file and render tool
takes), its name, its diagram directory relative to the storage root, creation
time, the timestamp of its newest file, and how many .puml files it holds.
Archived projects are hidden unless `include_archived` is true. Call this first
to discover project ids.

This is a read-only call: unlike opening the web app, it never creates a
starter project.
"""

CREATE_PROJECT_DESCRIPTION = """\
Create a new PlantPad project with an empty diagram directory.

The name is trimmed and must be 1-120 characters without path separators.
Names are matched case-insensitively: creating a project whose name is already
taken by a project the user can see fails with error code `conflict` and
`details.existing_project_id`. Projects are owned by the acting user and are
immediately visible in the web app's sidebar. Returns the new
project's id, name and diagram path.
"""

DELETE_PROJECT_DESCRIPTION = """\
Permanently delete a PlantPad project: its database row and every file in its
diagram directory. This cannot be undone.

Destructive: the call is rejected with error code `validation_failed` unless
`confirm` is explicitly true, and with `not_found` when the project id does not
exist (or the acting user cannot see it). Prefer archiving in the web app when
the content may be needed later.
"""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _diagram_path(ctx: ToolContext, project_id: int) -> str:
    """Diagram directory relative to the storage root, e.g. ``projects/3/diagrams``."""
    settings = plantpad.backend_settings(ctx.config)
    root = Path(settings.projects_diagrams_dir(project_id)).resolve(strict=False)
    try:
        return root.relative_to(ctx.config.storage_root).as_posix()
    except ValueError as exc:  # pragma: no cover - only on a misconfigured backend
        raise ToolError(
            "config_error",
            "The backend's project directory is outside the MCP storage root. "
            "PLANTPAD_DATA_DIR and PLANTPAD_MCP_STORAGE_ROOT disagree.",
            details={"project_dir": str(root), "storage_root": str(ctx.config.storage_root)},
        ) from exc


def _validate_name(raw: str) -> str:
    """Trim and validate a project name, raising ``validation_failed``."""
    name = raw.strip()
    if not name:
        raise ToolError(
            "validation_failed",
            "Project name must not be empty or whitespace only.",
            details={"field": "name"},
        )
    if any(separator in name for separator in _NAME_SEPARATORS):
        raise ToolError(
            "validation_failed",
            "Project name must not contain path separators ('/' or '\\').",
            details={"field": "name", "name": name},
        )
    if any(character in name for character in ("\x00", "\r", "\n")):
        raise ToolError(
            "validation_failed",
            "Project name must not contain control characters.",
            details={"field": "name", "name": name},
        )
    return name


def _require_actor(ctx: ToolContext, database: Any) -> None:
    """Fail clearly when the acting user is not in this database."""
    user_id = ctx.user["id"]
    with database.get_db() as conn:
        row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        if ctx.config.transport == "http":
            raise ToolError("forbidden", "Authenticated user is not in this PlantPad database")
        raise ToolError(
            "config_error",
            (
                f"PlantPad user {user_id} does not exist in {ctx.config.database_path}. "
                "Set PLANTPAD_MCP_USER_ID to a user from this install, or let the web "
                "app initialise the database once with PLANTPAD_ADMIN_EMAIL set."
            ),
            details={"user_id": user_id, "database": str(ctx.config.database_path)},
        )


def _find_duplicate(ctx: ToolContext, database: Any, name: str) -> Any:
    """Return the visible project whose name matches ``name`` case-insensitively."""
    user_id = ctx.user["id"]
    with database.get_db() as conn:
        return conn.execute(
            _DUPLICATE_PROJECT_SQL,
            (user_id, name, user_id, user_id),
        ).fetchone()


# ---------------------------------------------------------------------------
# Handlers
# ---------------------------------------------------------------------------


def _list_projects(ctx: ToolContext, args: ListProjectsInput) -> ListProjectsOutput:
    plantpad.ensure_database(ctx.config)
    projects = plantpad.import_backend("projects", ctx.config)
    rows = projects.list_projects_for_user(ctx.user, include_archived=args.include_archived)
    return ListProjectsOutput(
        projects=[
            ProjectSummary(
                id=row.id,
                name=row.name,
                path=_diagram_path(ctx, row.id),
                created_at=row.created_at,
                updated_at=row.updated_at,
                file_count=row.file_count,
                archived_at=row.archived_at,
            )
            for row in rows
        ]
    )


def _create_project(ctx: ToolContext, args: CreateProjectInput) -> CreateProjectOutput:
    name = _validate_name(args.name)
    plantpad.ensure_database(ctx.config)
    database = plantpad.import_backend("database", ctx.config)
    _require_actor(ctx, database)

    duplicate = _find_duplicate(ctx, database, name)
    if duplicate is not None:
        raise ToolError(
            "conflict",
            f"A project named {duplicate['name']!r} already exists (id {duplicate['id']}).",
            details={"field": "name", "name": name, "existing_project_id": duplicate["id"]},
        )

    projects = plantpad.import_backend("projects", ctx.config)
    created = projects.create_project(projects.ProjectRequest(name=name), user=ctx.user)
    return CreateProjectOutput(
        id=created.id,
        name=created.name,
        path=_diagram_path(ctx, created.id),
        created_at=created.created_at,
    )


def _delete_project(ctx: ToolContext, args: DeleteProjectInput) -> DeleteProjectOutput:
    if args.confirm is not True:
        raise ToolError(
            "validation_failed",
            (
                "Deleting a project removes its database row and every diagram file. "
                "Repeat the call with confirm=true to proceed."
            ),
            details={"field": "confirm", "project_id": args.project_id},
        )

    plantpad.ensure_database(ctx.config)
    projects = plantpad.import_backend("projects", ctx.config)
    # Reuses the web app's ACL: raises HTTPException(404/403), which the registry
    # maps to not_found/forbidden, so MCP cannot delete projects the UI would hide.
    projects.require_project_access(args.project_id, ctx.user, "owner")

    database = plantpad.import_backend("database", ctx.config)
    with database.get_db() as conn:
        row = conn.execute(
            "SELECT name FROM projects WHERE id = ?", (args.project_id,)
        ).fetchone()
    if row is None:  # pragma: no cover - require_project_access already guarantees it
        raise ToolError(
            "not_found",
            f"Project {args.project_id} does not exist.",
            details={"project_id": args.project_id},
        )

    projects.delete_project(args.project_id, user=ctx.user)
    return DeleteProjectOutput(id=args.project_id, name=row["name"], deleted=True)


def register(registry: ToolRegistry) -> None:
    """Register the project tool group."""
    registry.register(
        ToolSpec(
            name="list_projects",
            title="List projects",
            description=LIST_PROJECTS_DESCRIPTION,
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
            handler=_list_projects,
            implemented=True,
            read_only=True,
            idempotent=True,
            tags=("projects",),
        )
    )
    registry.register(
        ToolSpec(
            name="create_project",
            title="Create project",
            description=CREATE_PROJECT_DESCRIPTION,
            input_model=CreateProjectInput,
            output_model=CreateProjectOutput,
            handler=_create_project,
            implemented=True,
            idempotent=False,
            tags=("projects",),
        )
    )
    registry.register(
        ToolSpec(
            name="delete_project",
            title="Delete project",
            description=DELETE_PROJECT_DESCRIPTION,
            input_model=DeleteProjectInput,
            output_model=DeleteProjectOutput,
            handler=_delete_project,
            implemented=True,
            destructive=True,
            tags=("projects",),
        )
    )
