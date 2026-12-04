"""Pydantic models for every tool's arguments and result payload.

The registry turns these models into the MCP ``inputSchema``/``outputSchema``
JSON documents, so field descriptions here are what an MCP client (and the LLM
driving it) actually reads. Keep them explicit: no bare ``dict`` payloads.

Conventions
-----------
* All paths are **project-relative** POSIX paths (``docs/sequence.puml``). The
  server never accepts absolute paths and rejects ``..`` segments.
* Timestamps are ISO-8601 UTC strings, or ``null`` when unknown.
* ``Result`` models describe the ``data`` member of the success envelope; the
  envelope itself (``ok``/``tool``/``data``) is added by the registry.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

PathString = str


class _Input(BaseModel):
    """Base for tool arguments: unknown keys are rejected, not ignored."""

    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------


class ListProjectsInput(_Input):
    include_archived: bool = Field(
        default=False,
        description="Include projects that are archived (hidden in the app).",
    )


class ProjectSummary(BaseModel):
    id: int = Field(description="Numeric project id, used by every other tool.")
    name: str = Field(description="Project display name.")
    path: PathString = Field(
        description="Diagram directory, relative to the storage root (for example 'projects/3/diagrams').",
    )
    created_at: str | None = Field(default=None, description="ISO-8601 creation timestamp.")
    updated_at: str | None = Field(
        default=None,
        description="ISO-8601 timestamp of the newest file in the project, null when empty.",
    )
    file_count: int = Field(default=0, description="Number of .puml files in the project.")
    archived_at: str | None = Field(default=None, description="Set when the project is archived.")


class ListProjectsOutput(BaseModel):
    projects: list[ProjectSummary] = Field(description="Projects visible to the configured user.")


class CreateProjectInput(_Input):
    name: str = Field(
        min_length=1,
        max_length=120,
        description="Project name. Must be non-empty and must not contain path separators.",
    )


class CreateProjectOutput(BaseModel):
    id: int = Field(description="Id of the created project.")
    name: str = Field(description="Stored (trimmed) project name.")
    path: PathString = Field(description="Diagram directory relative to the storage root.")
    created_at: str | None = Field(default=None, description="ISO-8601 creation timestamp.")


class DeleteProjectInput(_Input):
    project_id: int = Field(ge=1, description="Id of the project to delete.")
    confirm: bool = Field(
        default=False,
        description=(
            "Destructive operations require this to be true. A call without it is "
            "rejected with error code 'validation_failed' and nothing is deleted."
        ),
    )


class DeleteProjectOutput(BaseModel):
    id: int = Field(description="Id of the deleted project.")
    name: str = Field(description="Name the deleted project had.")
    deleted: Literal[True] = Field(default=True, description="Always true on success.")


# ---------------------------------------------------------------------------
# Files and folders
# ---------------------------------------------------------------------------


class FileNode(BaseModel):
    type: Literal["file", "folder"] = Field(description="Entry kind.")
    name: str = Field(description="Base name (no path).")
    path: PathString = Field(description="Project-relative path of the entry.")
    size: int | None = Field(default=None, description="File size in bytes; null for folders.")
    modified: str | None = Field(default=None, description="ISO-8601 modification timestamp.")
    children: list["FileNode"] | None = Field(
        default=None, description="Child entries; present for folders when listing recursively."
    )


FileNode.model_rebuild()


class ListFilesInput(_Input):
    project_id: int = Field(ge=1, description="Project to inspect.")
    path: PathString | None = Field(
        default=None,
        description="Folder to list, relative to the project root. Defaults to the whole project.",
    )
    recursive: bool = Field(default=True, description="Include nested folders' contents.")


class ListFilesOutput(BaseModel):
    project_id: int = Field(description="Project that was listed.")
    path: PathString = Field(default="", description="Folder that was listed; empty means the project root.")
    nodes: list[FileNode] = Field(description="Top-level entries (folders nest their children).")
    file_count: int = Field(default=0, description="Number of files under the listed folder.")
    folder_count: int = Field(default=0, description="Number of folders under the listed folder.")


class CreateFileInput(_Input):
    project_id: int = Field(ge=1, description="Project that receives the file.")
    path: PathString = Field(
        min_length=1,
        description="Project-relative file path, for example 'sequence/login.puml'.",
    )
    content: str = Field(default="", description="Initial PlantUML (or .md/.txt) source.")
    create_parents: bool = Field(
        default=False,
        description="Create missing parent folders. When false, a missing parent is an error.",
    )
    overwrite: bool = Field(
        default=False,
        description="Replace the file when it already exists. When false, an existing path is an error.",
    )


class CreateFileOutput(BaseModel):
    path: PathString = Field(description="Project-relative path of the file.")
    type: Literal["file"] = Field(default="file", description="Always 'file'.")
    size: int = Field(description="Size of the written file in bytes.")
    modified: str = Field(description="ISO-8601 modification timestamp.")
    created: bool = Field(description="True when the file was new, false when it was overwritten.")


class DeleteFileInput(_Input):
    project_id: int = Field(ge=1, description="Project containing the file.")
    path: PathString = Field(min_length=1, description="Project-relative path of the file to delete.")


class DeleteFileOutput(BaseModel):
    path: PathString = Field(description="Project-relative path that was removed.")
    type: Literal["file"] = Field(default="file", description="Always 'file'.")
    deleted: Literal[True] = Field(default=True, description="Always true on success.")
    size: int | None = Field(default=None, description="Size in bytes the file had before deletion.")
    modified: str | None = Field(
        default=None, description="ISO-8601 modification timestamp the file had before deletion."
    )


class CreateFolderInput(_Input):
    project_id: int = Field(ge=1, description="Project that receives the folder.")
    path: PathString = Field(min_length=1, description="Project-relative folder path, for example 'flows'.")
    create_parents: bool = Field(
        default=False,
        description="Create missing parent folders. When false, a missing parent is an error.",
    )


class CreateFolderOutput(BaseModel):
    path: PathString = Field(description="Project-relative path of the folder.")
    type: Literal["folder"] = Field(default="folder", description="Always 'folder'.")
    created: Literal[True] = Field(default=True, description="Always true on success.")
    size: int | None = Field(default=None, description="Always null: folders have no size.")
    modified: str | None = Field(
        default=None, description="ISO-8601 modification timestamp of the created folder."
    )


class DeleteFolderInput(_Input):
    project_id: int = Field(ge=1, description="Project containing the folder.")
    path: PathString = Field(min_length=1, description="Project-relative path of the folder to delete.")
    recursive: bool = Field(
        default=False,
        description=(
            "Delete a non-empty folder and everything inside it. When false, deleting a "
            "folder that still has entries fails with error code 'validation_failed'."
        ),
    )


class DeleteFolderOutput(BaseModel):
    path: PathString = Field(description="Project-relative path that was removed.")
    type: Literal["folder"] = Field(default="folder", description="Always 'folder'.")
    deleted: Literal[True] = Field(default=True, description="Always true on success.")
    removed_entries: int = Field(default=0, description="Number of files and folders removed with it.")
    size: int | None = Field(default=None, description="Always null: folders have no size.")
    modified: str | None = Field(
        default=None, description="ISO-8601 modification timestamp the folder had before deletion."
    )


class ReadFileInput(_Input):
    project_id: int = Field(ge=1, description="Project containing the file.")
    path: PathString = Field(min_length=1, description="Project-relative path of the file to read.")


class ReadFileOutput(BaseModel):
    path: PathString = Field(description="Project-relative path of the file that was read.")
    type: Literal["file"] = Field(default="file", description="Always 'file'.")
    size: int = Field(description="File size in bytes.")
    modified: str = Field(description="ISO-8601 modification timestamp.")
    content: str = Field(description="UTF-8 file contents (PlantUML source, Markdown or plain text).")


class RenameFileInput(_Input):
    project_id: int = Field(ge=1, description="Project containing the file.")
    path: PathString = Field(min_length=1, description="Project-relative path of the file to rename.")
    new_path: PathString = Field(
        min_length=1,
        description="Project-relative path the file should move to, for example 'archive/login.puml'.",
    )
    create_parents: bool = Field(
        default=False,
        description="Create missing parent folders of 'new_path'. When false, a missing parent is an error.",
    )


class RenameFileOutput(BaseModel):
    path: PathString = Field(description="Project-relative path the file now has.")
    previous_path: PathString = Field(description="Project-relative path the file had before the rename.")
    type: Literal["file"] = Field(default="file", description="Always 'file'.")
    size: int = Field(description="Size of the renamed file in bytes.")
    modified: str = Field(description="ISO-8601 modification timestamp.")


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------


class RenderPlantumlInput(_Input):
    source: str | None = Field(
        default=None,
        description="Inline PlantUML source. Provide exactly one of 'source' or 'path'.",
    )
    path: PathString | None = Field(
        default=None,
        description=(
            "Project-relative path of an existing .puml file to render. "
            "Provide exactly one of 'source' or 'path'."
        ),
    )
    project_id: int | None = Field(
        default=None,
        description="Project the 'path' and 'output_path' are relative to. Required when either is set.",
    )
    format: Literal["svg", "png"] = Field(default="svg", description="Output image format.")
    plantuml_version: str | None = Field(
        default=None,
        description=(
            "Registered PlantUML version slug, for example '1.2026.10'. List them with "
            "PlantPad's GET /api/plantuml/versions. Omit to use the project or global default."
        ),
    )
    output_path: PathString | None = Field(
        default=None,
        description=(
            "Project-relative path to write the rendered image to, for example "
            "'renders/login.svg'. When omitted the image is returned inline as base64."
        ),
    )
    timeout_seconds: float | None = Field(
        default=None,
        gt=0,
        le=300,
        description="Render timeout in seconds. Defaults to the server's configured timeout.",
    )

    @model_validator(mode="after")
    def _require_single_source(self) -> "RenderPlantumlInput":
        if (self.source is None) == (self.path is None):
            raise ValueError("Provide exactly one of 'source' or 'path'.")
        if (self.path is not None or self.output_path is not None) and self.project_id is None:
            raise ValueError("'project_id' is required when 'path' or 'output_path' is used.")
        return self


class RenderPlantumlOutput(BaseModel):
    format: Literal["svg", "png"] = Field(description="Format of the returned image.")
    mime_type: str = Field(description="MIME type of the image, for example 'image/svg+xml'.")
    width: int | None = Field(default=None, description="Image width in pixels when known.")
    height: int | None = Field(default=None, description="Image height in pixels when known.")
    byte_size: int = Field(description="Size of the rendered image in bytes.")
    render_ms: int | None = Field(default=None, description="Server-side render duration in milliseconds.")
    content_base64: str | None = Field(
        default=None,
        description="Base64 image data, present when no 'output_path' was given.",
    )
    output_path: PathString | None = Field(
        default=None,
        description="Project-relative path the image was written to, when one was requested.",
    )
    warnings: list[str] = Field(default_factory=list, description="Non-fatal warnings from PlantUML or styling.")
    caption: str | None = Field(
        default=None,
        description="Short human-readable summary of the render, suitable as a tool-result caption.",
    )
