"""Project-level tools: list, create, delete.

Implementation lands in the "project management MCP tools" task; the schemas
here are the contract. To implement, add a handler function in this module,
pass it as ``handler=...`` and set ``implemented=True`` on the spec. Use
``plantpad_mcp.plantpad.import_backend("projects", ctx.config)`` and the
``user_context``/``ctx.user`` actor record so MCP-created projects appear in the
web app exactly like UI-created ones.
"""

from __future__ import annotations

from ..registry import ToolRegistry, ToolSpec
from ..schemas import (
    CreateProjectInput,
    CreateProjectOutput,
    DeleteProjectInput,
    DeleteProjectOutput,
    ListProjectsInput,
    ListProjectsOutput,
)

LIST_PROJECTS_DESCRIPTION = """\
List the PlantPad projects the server's configured user can see.

Returns each project's numeric id (the identifier every file and render tool
takes), its name, its diagram directory relative to the storage root, creation
time, the timestamp of its newest file, and how many .puml files it holds.
Archived projects are hidden unless `include_archived` is true. Call this first
to discover project ids.
"""

CREATE_PROJECT_DESCRIPTION = """\
Create a new PlantPad project with an empty diagram directory.

The name is trimmed and must be 1-120 characters without path separators.
Projects are owned by the server's configured user and are immediately visible
in the web app's sidebar. Returns the new project's id, name and diagram path.
"""

DELETE_PROJECT_DESCRIPTION = """\
Permanently delete a PlantPad project: its database row and every file in its
diagram directory. This cannot be undone.

Destructive: the call is rejected with error code `validation_failed` unless
`confirm` is explicitly true, and with `not_found` when the project id does not
exist. Prefer archiving in the web app when the content may be needed later.
"""


def register(registry: ToolRegistry) -> None:
    """Register the project tool group."""
    registry.register(
        ToolSpec(
            name="list_projects",
            title="List projects",
            description=LIST_PROJECTS_DESCRIPTION,
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
            implemented=False,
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
            implemented=False,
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
            implemented=False,
            destructive=True,
            tags=("projects",),
        )
    )
