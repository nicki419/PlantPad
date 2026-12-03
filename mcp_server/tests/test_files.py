"""Behavioural tests for the file and folder MCP tools.

Every call goes through the real registry (schema validation, envelope, error
mapping) and the real PlantPad backend storage inside a temporary storage root
(see the ``backend`` fixture in ``conftest.py``). Nothing touches the checkout's
``data/`` directory.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("fastapi", reason="the file handlers import backend/app")

from mcp import types  # noqa: E402

from plantpad_mcp import plantpad  # noqa: E402
from plantpad_mcp.config import ServerConfig  # noqa: E402
from plantpad_mcp.context import ToolContext  # noqa: E402
from plantpad_mcp.schemas import (  # noqa: E402
    CreateFileOutput,
    CreateFolderOutput,
    DeleteFileOutput,
    DeleteFolderOutput,
    ListFilesOutput,
    ReadFileOutput,
    RenameFileOutput,
)
from plantpad_mcp.server import build_registry  # noqa: E402

REGISTRY = build_registry()

PUML = "@startuml\nAlice -> Bob: hello\n@enduml\n"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def call(name: str, arguments: dict[str, Any], context: ToolContext):
    return asyncio.run(REGISTRY.call(name, arguments, context))


def data_of(result: Any) -> dict[str, Any]:
    assert not isinstance(result, types.CallToolResult), (
        f"expected success, got error {result.structuredContent}"
    )
    assert result["ok"] is True
    assert result["tool"]
    return result["data"]


def error_of(result: Any) -> dict[str, Any]:
    assert isinstance(result, types.CallToolResult), f"expected an error, got {result!r}"
    assert result.isError is True
    payload = result.structuredContent
    assert isinstance(payload, dict) and payload["ok"] is False
    return payload["error"]


def make_project(context: ToolContext, name: str = "Files") -> int:
    return data_of(call("create_project", {"name": name}, context))["id"]


def diagrams_dir(config: ServerConfig, project_id: int) -> Path:
    return config.storage_root / "projects" / str(project_id) / "diagrams"


def create_folder(context: ToolContext, project_id: int, path: str, **extra: Any) -> dict[str, Any]:
    return data_of(call("create_folder", {"project_id": project_id, "path": path, **extra}, context))


def create_file(
    context: ToolContext, project_id: int, path: str, content: str = PUML, **extra: Any
) -> dict[str, Any]:
    return data_of(
        call(
            "create_file",
            {"project_id": project_id, "path": path, "content": content, **extra},
            context,
        )
    )


def list_files(context: ToolContext, project_id: int, **arguments: Any) -> dict[str, Any]:
    return data_of(call("list_files", {"project_id": project_id, **arguments}, context))


def flatten(nodes: list[dict[str, Any]], prefix: str = "") -> list[str]:
    """Depth-first paths of a listing, with a marker for childless folders."""
    flat: list[str] = []
    for node in nodes:
        if node["type"] == "folder" and node["children"] is None:
            flat.append(f"folder-leaf:{node['path']}")
            continue
        flat.append(f"{node['type']}:{node['path']}")
        if node["children"] is not None:
            flat.extend(flatten(node["children"]))
    return flat


# ---------------------------------------------------------------------------
# Folders: nesting, metadata, conflicts
# ---------------------------------------------------------------------------


def test_create_folder_nested_returns_metadata(context: ToolContext, backend, config: ServerConfig):
    project_id = make_project(context)

    outer = create_folder(context, project_id, "flows")
    inner = create_folder(context, project_id, "flows/sub")

    assert outer["path"] == "flows"
    assert outer["type"] == "folder"
    assert outer["created"] is True
    assert outer["size"] is None
    datetime.fromisoformat(outer["modified"])  # ISO-8601, parseable
    assert inner["path"] == "flows/sub"
    assert (diagrams_dir(config, project_id) / "flows" / "sub").is_dir()


def test_create_folder_requires_existing_parent_unless_requested(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)

    error = error_of(
        call("create_folder", {"project_id": project_id, "path": "a/b/c"}, context)
    )
    assert error["code"] == "not_found"
    assert error["details"]["missing_parent"] == "a"
    assert not (diagrams_dir(config, project_id) / "a").exists()

    created = create_folder(context, project_id, "a/b/c", create_parents=True)
    assert created["path"] == "a/b/c"
    assert (diagrams_dir(config, project_id) / "a" / "b" / "c").is_dir()


def test_create_folder_conflicts_when_path_exists(context: ToolContext, backend):
    project_id = make_project(context)
    create_folder(context, project_id, "flows")
    create_file(context, project_id, "notes.md", "# hi\n")

    folder_error = error_of(
        call("create_folder", {"project_id": project_id, "path": "flows"}, context)
    )
    assert folder_error["code"] == "conflict"
    assert folder_error["details"]["existing_type"] == "folder"

    file_error = error_of(
        call("create_folder", {"project_id": project_id, "path": "notes.md"}, context)
    )
    assert file_error["code"] == "conflict"
    assert file_error["details"]["existing_type"] == "file"


def test_create_folder_rejects_a_file_as_parent(context: ToolContext, backend):
    project_id = make_project(context)
    create_file(context, project_id, "blocker.puml")

    error = error_of(
        call(
            "create_folder",
            {"project_id": project_id, "path": "blocker.puml/child", "create_parents": True},
            context,
        )
    )
    assert error["code"] == "conflict"


# ---------------------------------------------------------------------------
# Files: creation inside folders, content, overwrite and version history
# ---------------------------------------------------------------------------


def test_create_file_in_nested_folder(context: ToolContext, backend, config: ServerConfig):
    project_id = make_project(context)
    create_folder(context, project_id, "flows")
    create_folder(context, project_id, "flows/sub")

    created = create_file(context, project_id, "flows/sub/login.puml")

    assert created["path"] == "flows/sub/login.puml"
    assert created["type"] == "file"
    assert created["size"] == len(PUML.encode("utf-8"))
    assert created["created"] is True
    datetime.fromisoformat(created["modified"])
    stored = diagrams_dir(config, project_id) / "flows" / "sub" / "login.puml"
    assert stored.read_text(encoding="utf-8") == PUML


def test_create_file_requires_parent_unless_requested(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)

    error = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": "deep/dir/a.puml", "content": PUML},
            context,
        )
    )
    assert error["code"] == "not_found"
    assert error["details"]["missing_parent"] == "deep"
    assert error["details"]["field"] == "create_parents"
    assert not (diagrams_dir(config, project_id) / "deep").exists()

    created = create_file(context, project_id, "deep/dir/a.puml", create_parents=True)
    assert created["path"] == "deep/dir/a.puml"


def test_create_file_rejects_folder_at_target_path(context: ToolContext, backend):
    project_id = make_project(context)
    # A folder may carry a file extension; the handler must still refuse to
    # write a file over it instead of letting the filesystem raise IsADirectoryError.
    create_folder(context, project_id, "archive.puml")

    error = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": "archive.puml", "content": PUML},
            context,
        )
    )
    assert error["code"] == "conflict"
    assert error["message"].endswith("is a folder, not a file.")


def test_overwrite_requires_flag_and_snapshots_previous_content(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    create_file(context, project_id, "a.puml", "@startuml\nv1\n@enduml\n")

    conflict = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": "a.puml", "content": "v2"},
            context,
        )
    )
    assert conflict["code"] == "conflict"
    assert conflict["details"]["field"] == "overwrite"

    replaced = create_file(context, project_id, "a.puml", "@startuml\nv2\n@enduml\n", overwrite=True)
    assert replaced["created"] is False
    assert replaced["size"] == len("@startuml\nv2\n@enduml\n".encode("utf-8"))

    # workspace.write_file, not the MCP layer, owns versioning — the web app's
    # history endpoint must see the snapshot.
    versions = config.storage_root / "projects" / str(project_id) / ".versions" / "a.puml"
    snapshots = list(versions.glob("*.puml"))
    assert len(snapshots) == 1
    assert snapshots[0].read_text(encoding="utf-8") == "@startuml\nv1\n@enduml\n"

    read = data_of(call("read_file", {"project_id": project_id, "path": "a.puml"}, context))
    assert read["content"] == "@startuml\nv2\n@enduml\n"


# ---------------------------------------------------------------------------
# Listing
# ---------------------------------------------------------------------------


def build_tree(context: ToolContext, project_id: int) -> None:
    create_folder(context, project_id, "flows")
    create_folder(context, project_id, "flows/sub")
    create_file(context, project_id, "flows/sub/a.puml", "@startuml\nA\n@enduml\n")
    create_file(context, project_id, "flows/b.puml", "@startuml\nB\n@enduml\n")
    create_file(context, project_id, "root.md", "# Root\n")
    create_file(context, project_id, "notes.txt", "plain\n")


def test_list_files_nests_children_and_reports_metadata(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    build_tree(context, project_id)

    # A file type the editor does not open, written straight to disk, must stay hidden.
    (diagrams_dir(config, project_id) / "raw.json").write_text("{}", encoding="utf-8")

    listed = list_files(context, project_id)

    assert listed["project_id"] == project_id
    assert listed["path"] == ""
    assert flatten(listed["nodes"]) == [
        "folder:flows",
        "folder:flows/sub",
        "file:flows/sub/a.puml",
        "file:flows/b.puml",
        "file:notes.txt",
        "file:root.md",
    ]
    assert listed["file_count"] == 4
    assert listed["folder_count"] == 2

    flows = listed["nodes"][0]
    datetime.fromisoformat(flows["modified"])
    b_file = flows["children"][1]
    assert b_file["name"] == "b.puml"
    assert b_file["size"] == len("@startuml\nB\n@enduml\n".encode("utf-8"))
    datetime.fromisoformat(b_file["modified"])


def test_list_files_non_recursive_returns_folders_as_leaves(context: ToolContext, backend):
    project_id = make_project(context)
    build_tree(context, project_id)

    listed = list_files(context, project_id, recursive=False)

    assert flatten(listed["nodes"]) == [
        "folder-leaf:flows",
        "file:notes.txt",
        "file:root.md",
    ]
    # Counts still describe the whole subtree, not just the visible level.
    assert listed["file_count"] == 4
    assert listed["folder_count"] == 2


def test_list_files_in_subfolder_prefixes_paths(context: ToolContext, backend):
    project_id = make_project(context)
    build_tree(context, project_id)

    listed = list_files(context, project_id, path="flows")

    assert listed["path"] == "flows"
    assert flatten(listed["nodes"]) == [
        "folder:flows/sub",
        "file:flows/sub/a.puml",
        "file:flows/b.puml",
    ]
    assert listed["file_count"] == 2
    assert listed["folder_count"] == 1


def test_list_files_missing_or_non_folder_path(context: ToolContext, backend):
    project_id = make_project(context)
    create_file(context, project_id, "a.puml")

    missing = error_of(
        call("list_files", {"project_id": project_id, "path": "nope"}, context)
    )
    assert missing["code"] == "not_found"

    file_path = error_of(
        call("list_files", {"project_id": project_id, "path": "a.puml"}, context)
    )
    assert file_path["code"] == "validation_failed"


def test_listing_matches_the_web_app_tree(context: ToolContext, backend, config: ServerConfig):
    """MCP-created entries appear in the app's tree, and vice versa."""
    project_id = make_project(context)
    build_tree(context, project_id)

    workspace = plantpad.import_backend("workspace", config)
    app_paths = flatten(
        [node.model_dump(mode="json") for node in workspace.list_tree(project_id)]
    )
    mcp_paths = flatten(list_files(context, project_id)["nodes"])
    assert mcp_paths == app_paths

    # A diagram written by the app (straight to disk) is visible over MCP.
    (diagrams_dir(config, project_id) / "flows" / "app-made.puml").write_text(PUML, encoding="utf-8")
    listed = list_files(context, project_id, path="flows")
    assert "file:flows/app-made.puml" in flatten(listed["nodes"])


def test_list_files_leaves_out_symlinks_that_escape_the_project(
    context: ToolContext, backend, config: ServerConfig, tmp_path: Path
):
    project_id = make_project(context)
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.puml").write_text("secret\n", encoding="utf-8")
    (diagrams_dir(config, project_id) / "escape").symlink_to(outside, target_is_directory=True)

    listed = list_files(context, project_id)

    assert flatten(listed["nodes"]) == []


# ---------------------------------------------------------------------------
# Path traversal and symlink escapes
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "path",
    [
        "../escape.puml",
        "flows/../../escape.puml",
        ".hidden/escape.puml",
        "flows/.hidden.puml",
        "escape.exe",
    ],
)
def test_create_file_rejects_unsafe_paths(context: ToolContext, backend, config: ServerConfig, path: str):
    project_id = make_project(context)
    create_folder(context, project_id, "flows")

    error = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": path, "content": PUML},
            context,
        )
    )
    assert error["code"] == "invalid_arguments"
    assert error["details"]["field"] == "path"
    assert not (config.storage_root.parent / "escape.puml").exists()


def test_create_file_rejects_absolute_paths(
    context: ToolContext, backend, config: ServerConfig, tmp_path: Path
):
    project_id = make_project(context)
    absolute = tmp_path / "absolute-escape.puml"

    error = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": str(absolute), "content": PUML},
            context,
        )
    )
    assert error["code"] == "invalid_arguments"
    assert not absolute.exists()


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("create_folder", {"path": "../folder"}),
        ("create_folder", {"path": "/tmp/folder"}),
        ("delete_file", {"path": "../a.puml"}),
        ("delete_folder", {"path": "../folder", "recursive": True}),
        ("read_file", {"path": "../a.puml"}),
        ("list_files", {"path": "../"}),
    ],
)
def test_all_file_tools_share_the_path_guard(
    context: ToolContext, backend, tool: str, arguments: dict[str, Any]
):
    project_id = make_project(context)

    error = error_of(call(tool, {"project_id": project_id, **arguments}, context))
    assert error["code"] == "invalid_arguments", tool


def test_symlink_escape_is_rejected_before_any_write(
    context: ToolContext, backend, config: ServerConfig, tmp_path: Path
):
    project_id = make_project(context)
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "victim.puml").write_text("keep me\n", encoding="utf-8")
    link = diagrams_dir(config, project_id) / "link"
    link.symlink_to(outside, target_is_directory=True)

    create_error = error_of(
        call(
            "create_file",
            {"project_id": project_id, "path": "link/new.puml", "content": PUML},
            context,
        )
    )
    assert create_error["code"] == "invalid_arguments"
    assert not (outside / "new.puml").exists()

    delete_error = error_of(
        call("delete_file", {"project_id": project_id, "path": "link/victim.puml"}, context)
    )
    assert delete_error["code"] == "invalid_arguments"
    assert (outside / "victim.puml").read_text(encoding="utf-8") == "keep me\n"


# ---------------------------------------------------------------------------
# Deletion
# ---------------------------------------------------------------------------


def test_delete_file_returns_metadata_and_removes_file(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    create_folder(context, project_id, "flows")
    created = create_file(context, project_id, "flows/a.puml")

    deleted = data_of(
        call("delete_file", {"project_id": project_id, "path": "flows/a.puml"}, context)
    )

    assert deleted == {
        "path": "flows/a.puml",
        "type": "file",
        "deleted": True,
        "size": created["size"],
        "modified": created["modified"],
    }
    assert not (diagrams_dir(config, project_id) / "flows" / "a.puml").exists()


def test_delete_non_empty_folder_requires_recursive(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    create_folder(context, project_id, "d")
    create_folder(context, project_id, "d/sub")
    create_file(context, project_id, "d/x.puml")
    create_file(context, project_id, "d/sub/y.puml")

    refused = error_of(
        call("delete_folder", {"project_id": project_id, "path": "d"}, context)
    )
    assert refused["code"] == "validation_failed"
    assert refused["details"]["entries"] == 3
    assert (diagrams_dir(config, project_id) / "d" / "sub" / "y.puml").is_file()

    deleted = data_of(
        call(
            "delete_folder",
            {"project_id": project_id, "path": "d", "recursive": True},
            context,
        )
    )
    assert deleted["path"] == "d"
    assert deleted["type"] == "folder"
    assert deleted["deleted"] is True
    assert deleted["removed_entries"] == 3
    assert deleted["size"] is None
    datetime.fromisoformat(deleted["modified"])
    assert not (diagrams_dir(config, project_id) / "d").exists()


def test_delete_empty_folder_without_recursive(context: ToolContext, backend, config: ServerConfig):
    project_id = make_project(context)
    create_folder(context, project_id, "empty")

    deleted = data_of(
        call("delete_folder", {"project_id": project_id, "path": "empty"}, context)
    )
    assert deleted["removed_entries"] == 0
    assert not (diagrams_dir(config, project_id) / "empty").exists()


def test_deleting_missing_paths_returns_structured_errors(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    create_folder(context, project_id, "folder")
    create_file(context, project_id, "file.puml")

    missing_file = error_of(
        call("delete_file", {"project_id": project_id, "path": "nope.puml"}, context)
    )
    assert missing_file["code"] == "not_found"
    assert missing_file["details"]["path"] == "nope.puml"

    folder_as_file = error_of(
        call("delete_file", {"project_id": project_id, "path": "folder/a.puml"}, context)
    )
    assert folder_as_file["code"] == "not_found"

    missing_folder = error_of(
        call("delete_folder", {"project_id": project_id, "path": "nope"}, context)
    )
    assert missing_folder["code"] == "not_found"

    file_as_folder = error_of(
        call("delete_folder", {"project_id": project_id, "path": "file.puml"}, context)
    )
    assert file_as_folder["code"] == "not_found"

    # Nothing was removed by the failed calls.
    assert (diagrams_dir(config, project_id) / "folder").is_dir()
    assert (diagrams_dir(config, project_id) / "file.puml").is_file()


# ---------------------------------------------------------------------------
# Reading and renaming
# ---------------------------------------------------------------------------


def test_read_file_round_trip(context: ToolContext, backend):
    project_id = make_project(context)
    created = create_file(context, project_id, "flows/sub/a.puml", create_parents=True)

    read = data_of(
        call("read_file", {"project_id": project_id, "path": "flows/sub/a.puml"}, context)
    )

    assert read["path"] == "flows/sub/a.puml"
    assert read["content"] == PUML
    assert read["size"] == created["size"]
    assert read["modified"] == created["modified"]


def test_read_file_missing_file_or_folder_returns_not_found(context: ToolContext, backend):
    project_id = make_project(context)
    create_folder(context, project_id, "flows")

    assert (
        error_of(call("read_file", {"project_id": project_id, "path": "nope.puml"}, context))["code"]
        == "not_found"
    )
    assert (
        error_of(call("read_file", {"project_id": project_id, "path": "flows"}, context))["code"]
        == "invalid_arguments"
    )


def test_rename_file_moves_between_folders(context: ToolContext, backend, config: ServerConfig):
    project_id = make_project(context)
    create_folder(context, project_id, "archive")
    created = create_file(context, project_id, "a.puml", "@startuml\nold\n@enduml\n")

    renamed = data_of(
        call(
            "rename_file",
            {"project_id": project_id, "path": "a.puml", "new_path": "archive/b.puml"},
            context,
        )
    )

    assert renamed["path"] == "archive/b.puml"
    assert renamed["previous_path"] == "a.puml"
    assert renamed["type"] == "file"
    assert renamed["size"] == created["size"]
    assert not (diagrams_dir(config, project_id) / "a.puml").exists()
    assert (diagrams_dir(config, project_id) / "archive" / "b.puml").is_file()


def test_rename_file_gates_destination_parent(context: ToolContext, backend, config: ServerConfig):
    project_id = make_project(context)
    create_file(context, project_id, "a.puml")

    missing_parent = error_of(
        call(
            "rename_file",
            {"project_id": project_id, "path": "a.puml", "new_path": "new/b.puml"},
            context,
        )
    )
    assert missing_parent["code"] == "not_found"
    assert missing_parent["details"]["missing_parent"] == "new"

    renamed = data_of(
        call(
            "rename_file",
            {
                "project_id": project_id,
                "path": "a.puml",
                "new_path": "new/b.puml",
                "create_parents": True,
            },
            context,
        )
    )
    assert renamed["path"] == "new/b.puml"
    assert (diagrams_dir(config, project_id) / "new" / "b.puml").is_file()


def test_rename_file_conflicts_and_missing_source(context: ToolContext, backend):
    project_id = make_project(context)
    create_file(context, project_id, "a.puml")
    create_file(context, project_id, "b.puml")

    conflict = error_of(
        call(
            "rename_file",
            {"project_id": project_id, "path": "a.puml", "new_path": "b.puml"},
            context,
        )
    )
    assert conflict["code"] == "conflict"

    missing = error_of(
        call(
            "rename_file",
            {"project_id": project_id, "path": "nope.puml", "new_path": "c.puml"},
            context,
        )
    )
    assert missing["code"] == "not_found"


# ---------------------------------------------------------------------------
# Cross-cutting: ACL, unknown projects, published output models
# ---------------------------------------------------------------------------


def test_unknown_project_returns_not_found(context: ToolContext, backend):
    for tool, arguments in [
        ("list_files", {}),
        ("read_file", {"path": "a.puml"}),
        ("create_file", {"path": "a.puml"}),
        ("create_folder", {"path": "flows"}),
        ("delete_file", {"path": "a.puml"}),
        ("delete_folder", {"path": "flows"}),
    ]:
        error = error_of(call(tool, {"project_id": 999, **arguments}, context))
        assert error["code"] == "not_found", tool


def test_viewers_can_list_but_not_write(
    context: ToolContext, backend, config: ServerConfig
):
    project_id = make_project(context)
    create_file(context, project_id, "a.puml")
    with backend.get_db() as conn:
        conn.execute(
            "INSERT INTO users (id, email, display_name, role, created_at)"
            " VALUES (7, 'viewer@example.com', 'Viewer', 'user', '2026-01-01T00:00:00+00:00')"
        )
        conn.execute(
            "INSERT INTO project_members (project_id, user_id, role) VALUES (?, 7, 'viewer')",
            (project_id,),
        )

    viewer = ToolContext(
        config=ServerConfig(
            storage_root=config.storage_root,
            render_output_dir=config.render_output_dir,
            user_id=7,
        ),
        logger=logging.getLogger("plantpad_mcp.tests.viewer"),
    )

    assert list_files(viewer, project_id)["file_count"] == 1
    assert (
        error_of(call("create_file", {"project_id": project_id, "path": "b.puml"}, viewer))["code"]
        == "forbidden"
    )


def test_every_mutating_call_returns_path_type_size_and_modified(
    context: ToolContext, backend
):
    project_id = make_project(context)
    responses = {
        "create_folder": create_folder(context, project_id, "flows"),
        "create_file": create_file(context, project_id, "flows/a.puml"),
        "rename_file": data_of(
            call(
                "rename_file",
                {"project_id": project_id, "path": "flows/a.puml", "new_path": "flows/b.puml"},
                context,
            )
        ),
        "delete_file": data_of(
            call("delete_file", {"project_id": project_id, "path": "flows/b.puml"}, context)
        ),
        "delete_folder": data_of(
            call(
                "delete_folder",
                {"project_id": project_id, "path": "flows", "recursive": True},
                context,
            )
        ),
    }
    for tool, data in responses.items():
        assert {"path", "type", "size", "modified"} <= set(data), tool


def test_outputs_validate_against_the_published_models(context: ToolContext, backend):
    project_id = make_project(context)

    folder = create_folder(context, project_id, "flows")
    CreateFolderOutput.model_validate(folder)
    file = create_file(context, project_id, "flows/a.puml")
    CreateFileOutput.model_validate(file)
    listing = list_files(context, project_id)
    ListFilesOutput.model_validate(listing)
    read = data_of(call("read_file", {"project_id": project_id, "path": "flows/a.puml"}, context))
    ReadFileOutput.model_validate(read)
    renamed = data_of(
        call(
            "rename_file",
            {"project_id": project_id, "path": "flows/a.puml", "new_path": "flows/b.puml"},
            context,
        )
    )
    RenameFileOutput.model_validate(renamed)
    removed_file = data_of(
        call("delete_file", {"project_id": project_id, "path": "flows/b.puml"}, context)
    )
    DeleteFileOutput.model_validate(removed_file)
    removed_folder = data_of(
        call(
            "delete_folder",
            {"project_id": project_id, "path": "flows", "recursive": True},
            context,
        )
    )
    DeleteFolderOutput.model_validate(removed_folder)
