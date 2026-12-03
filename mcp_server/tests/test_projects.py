"""Behavioural tests for the project-level MCP tools.

Every test runs through the real registry (schema validation, envelope, error
mapping) against a temporary storage root with a real PlantPad SQLite database —
see the ``backend`` fixture in ``conftest.py``. Nothing reads or writes the
checkout's ``data/`` directory.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("fastapi", reason="the project handlers import backend/app")

from mcp import types  # noqa: E402

from plantpad_mcp.config import ServerConfig  # noqa: E402
from plantpad_mcp.context import ToolContext  # noqa: E402
from plantpad_mcp.schemas import (  # noqa: E402
    CreateProjectOutput,
    DeleteProjectOutput,
    ListProjectsOutput,
)
from plantpad_mcp.server import build_registry  # noqa: E402

REGISTRY = build_registry()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def call(name: str, arguments: dict[str, Any], context: ToolContext):
    return asyncio.run(REGISTRY.call(name, arguments, context))


def data_of(result: Any) -> dict[str, Any]:
    assert not isinstance(result, types.CallToolResult), f"expected success, got error {result.structuredContent}"
    assert result["ok"] is True
    assert result["tool"]
    return result["data"]


def error_of(result: Any) -> dict[str, Any]:
    assert isinstance(result, types.CallToolResult), f"expected an error, got {result!r}"
    assert result.isError is True
    payload = result.structuredContent
    assert isinstance(payload, dict) and payload["ok"] is False
    return payload["error"]


def create(context: ToolContext, name: str = "Demo") -> dict[str, Any]:
    return data_of(call("create_project", {"name": name}, context))


def list_projects(context: ToolContext, **arguments: Any) -> list[dict[str, Any]]:
    return data_of(call("list_projects", arguments, context))["projects"]


def project_dir(config: ServerConfig, project_id: int) -> Path:
    return config.storage_root / "projects" / str(project_id)


def write_diagram(config: ServerConfig, project_id: int, relative: str, source: str = "@startuml\n@enduml\n") -> Path:
    path = project_dir(config, project_id) / "diagrams" / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(source, encoding="utf-8")
    return path


# ---------------------------------------------------------------------------
# list_projects
# ---------------------------------------------------------------------------


def test_empty_root_lists_no_projects(context: ToolContext, backend):
    assert list_projects(context) == []


def test_list_reports_file_count_and_newest_timestamp(context: ToolContext, backend, config: ServerConfig):
    project = create(context, "Stats")
    write_diagram(config, project["id"], "one.puml")
    write_diagram(config, project["id"], "nested/two.puml")
    write_diagram(config, project["id"], "notes.md", "# not counted\n")

    [summary] = list_projects(context)
    assert summary["file_count"] == 2
    assert summary["updated_at"] is not None


def test_archived_projects_are_hidden_unless_requested(context: ToolContext, backend):
    project = create(context, "Old")
    with backend.get_db() as conn:
        conn.execute(
            "UPDATE projects SET archived_at = ? WHERE id = ?",
            ("2026-01-02T03:04:05+00:00", project["id"]),
        )

    assert list_projects(context) == []
    [archived] = list_projects(context, include_archived=True)
    assert archived["id"] == project["id"]
    assert archived["archived_at"] == "2026-01-02T03:04:05+00:00"


# ---------------------------------------------------------------------------
# create_project
# ---------------------------------------------------------------------------


def test_create_returns_id_name_path_and_directory(context: ToolContext, backend, config: ServerConfig):
    created = create(context, "  Demo Project  ")

    assert set(created) == {"id", "name", "path", "created_at"}
    assert created["name"] == "Demo Project"
    assert created["path"] == f"projects/{created['id']}/diagrams"
    assert created["created_at"]
    assert (config.storage_root / created["path"]).is_dir()


def test_created_project_is_persisted_in_the_shared_database(context: ToolContext, backend, config: ServerConfig):
    created = create(context, "Shared")

    with backend.get_db() as conn:
        row = conn.execute("SELECT id, name, owner_id FROM projects WHERE id = ?", (created["id"],)).fetchone()
    assert row is not None
    assert (row["name"], row["owner_id"]) == ("Shared", context.config.user_id)
    assert (config.storage_root / "auth.db").is_file()


def test_create_project_does_not_bootstrap_a_personal_project(context: ToolContext, backend):
    """The read path must not copy the web app's first-visit 'My Diagrams' side effect."""
    create(context, "Only")
    assert [project["name"] for project in list_projects(context)] == ["Only"]


def test_duplicate_name_is_rejected(context: ToolContext, backend):
    first = create(context, "Docs")

    error = error_of(call("create_project", {"name": " docs "}, context))

    assert error["code"] == "conflict"
    assert error["details"]["existing_project_id"] == first["id"]
    assert [project["id"] for project in list_projects(context)] == [first["id"]]


@pytest.mark.parametrize(
    ("name", "code"),
    [
        ("", "invalid_arguments"),
        ("a/b", "validation_failed"),
        ("a\\b", "validation_failed"),
        ("../escape", "validation_failed"),
    ],
)
def test_invalid_names_are_rejected(context: ToolContext, backend, name: str, code: str):
    error = error_of(call("create_project", {"name": name}, context))
    assert error["code"] == code
    assert list_projects(context) == []


def test_whitespace_only_name_is_rejected(context: ToolContext, backend):
    error = error_of(call("create_project", {"name": "   "}, context))
    assert error["code"] == "validation_failed"
    assert error["details"]["field"] == "name"
    assert list_projects(context) == []


def test_create_without_the_configured_user_is_a_config_error(context: ToolContext, backend):
    with backend.get_db() as conn:
        conn.execute("DELETE FROM users")

    error = error_of(call("create_project", {"name": "Nope"}, context))
    assert error["code"] == "config_error"
    assert error["details"]["user_id"] == context.config.user_id


# ---------------------------------------------------------------------------
# delete_project
# ---------------------------------------------------------------------------


def test_delete_requires_confirm_and_deletes_nothing(context: ToolContext, backend, config: ServerConfig):
    project = create(context, "Keep")
    diagram = write_diagram(config, project["id"], "keep.puml")

    for arguments in (
        {"project_id": project["id"]},
        {"project_id": project["id"], "confirm": False},
    ):
        error = error_of(call("delete_project", arguments, context))
        assert error["code"] == "validation_failed"
        assert error["details"]["field"] == "confirm"

    assert [summary["id"] for summary in list_projects(context)] == [project["id"]]
    assert diagram.is_file()


def test_delete_removes_the_row_the_directory_and_its_files(context: ToolContext, backend, config: ServerConfig):
    project = create(context, "Doomed")
    write_diagram(config, project["id"], "one.puml")
    write_diagram(config, project["id"], "nested/two.puml")

    deleted = data_of(call("delete_project", {"project_id": project["id"], "confirm": True}, context))

    assert deleted == {"id": project["id"], "name": "Doomed", "deleted": True}
    assert not project_dir(config, project["id"]).exists()
    assert list_projects(context) == []
    with backend.get_db() as conn:
        assert conn.execute("SELECT 1 FROM projects WHERE id = ?", (project["id"],)).fetchone() is None


def test_delete_leaves_other_projects_untouched(context: ToolContext, backend, config: ServerConfig):
    keep = create(context, "Keep")
    doomed = create(context, "Doomed")
    keep_diagram = write_diagram(config, keep["id"], "keep.puml")

    data_of(call("delete_project", {"project_id": doomed["id"], "confirm": True}, context))

    [listed] = list_projects(context)
    assert listed["id"] == keep["id"]
    assert listed["file_count"] == 1
    assert keep_diagram.is_file()
    assert not project_dir(config, doomed["id"]).exists()


def test_delete_unknown_project_is_not_found(context: ToolContext, backend):
    error = error_of(call("delete_project", {"project_id": 999, "confirm": True}, context))
    assert error["code"] == "not_found"


def test_delete_of_an_archived_project_still_works(context: ToolContext, backend):
    project = create(context, "Archived")
    with backend.get_db() as conn:
        conn.execute(
            "UPDATE projects SET archived_at = ? WHERE id = ?",
            ("2026-01-02T03:04:05+00:00", project["id"]),
        )

    data_of(call("delete_project", {"project_id": project["id"], "confirm": True}, context))
    assert list_projects(context, include_archived=True) == []


# ---------------------------------------------------------------------------
# Round trip and schema conformance
# ---------------------------------------------------------------------------


def test_create_list_delete_list_round_trip(context: ToolContext, backend, config: ServerConfig):
    created = create(context, "Round Trip")
    write_diagram(config, created["id"], "flow.puml")

    [listed] = list_projects(context)
    assert (listed["id"], listed["name"], listed["path"]) == (created["id"], "Round Trip", created["path"])
    assert listed["file_count"] == 1
    assert listed["created_at"] == created["created_at"]

    data_of(call("delete_project", {"project_id": created["id"], "confirm": True}, context))

    assert list_projects(context) == []
    assert not project_dir(config, created["id"]).exists()


def test_success_payloads_match_the_published_output_models(context: ToolContext, backend):
    created = data_of(call("create_project", {"name": "Validated"}, context))
    assert CreateProjectOutput.model_validate(created).name == "Validated"

    listing = data_of(call("list_projects", {}, context))
    parsed = ListProjectsOutput.model_validate(listing)
    assert parsed.projects[0].id == created["id"]

    deleted = data_of(call("delete_project", {"project_id": created["id"], "confirm": True}, context))
    assert DeleteProjectOutput.model_validate(deleted).deleted is True
