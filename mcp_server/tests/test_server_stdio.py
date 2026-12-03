"""End-to-end protocol test: launch the server over stdio and talk MCP to it."""

from __future__ import annotations

import asyncio
import base64
import os
import sys
from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path

import pytest
from mcp import ClientSession, StdioServerParameters, types
from mcp.client.stdio import stdio_client

MCP_ROOT = Path(__file__).resolve().parents[1]
REQUIRED_TOOLS = {
    "list_projects",
    "create_project",
    "delete_project",
    "list_files",
    "read_file",
    "create_file",
    "rename_file",
    "delete_file",
    "create_folder",
    "delete_folder",
    "render_plantuml",
}

Body = Callable[[ClientSession, types.InitializeResult], Awaitable[None]]


def _server_params(storage_root: Path, extra_env: Mapping[str, str] | None = None) -> StdioServerParameters:
    # Start from a clean PLANTPAD_* slate: in-process tests export PLANTPAD_*
    # variables via apply_environment(), and inheriting them would point the
    # subprocess at a previous test's temporary root or renderer settings.
    env = {key: value for key, value in os.environ.items() if not key.startswith("PLANTPAD_")}
    env["PYTHONPATH"] = str(MCP_ROOT)
    env.update(extra_env or {})
    return StdioServerParameters(
        command=sys.executable,
        args=["-m", "plantpad_mcp", "--storage-root", str(storage_root), "--log-level", "WARNING"],
        cwd=str(MCP_ROOT),
        env=env,
    )


def with_server(storage_root: Path, body: Body, extra_env: Mapping[str, str] | None = None) -> None:
    """Run ``body`` against a freshly spawned server (one session per test)."""

    async def runner() -> None:
        async with asyncio.timeout(120):
            async with stdio_client(_server_params(storage_root, extra_env)) as (read_stream, write_stream):
                async with ClientSession(read_stream, write_stream) as session:
                    init = await session.initialize()
                    await body(session, init)

    asyncio.run(runner())


def test_initialize_negotiates_a_server_with_tools(tmp_path: Path):
    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        assert init.protocolVersion
        assert init.serverInfo.name == "plantpad"
        assert init.serverInfo.version == "0.1.0"
        assert init.capabilities.tools is not None
        assert init.instructions and "render_plantuml" not in init.instructions
        capabilities = session.get_server_capabilities()
        assert capabilities is not None and capabilities.tools is not None

    with_server(tmp_path / "data", body)
    assert (tmp_path / "data").is_dir(), "server should create the storage root"


def test_tools_list_contains_every_declared_tool(tmp_path: Path):
    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        listed = await session.list_tools()
        names = {tool.name for tool in listed.tools}
        assert names == REQUIRED_TOOLS
        for tool in listed.tools:
            assert tool.description and tool.title
            assert tool.inputSchema["type"] == "object"
            assert tool.outputSchema is not None
            assert tool.outputSchema["type"] == "object"
            assert "data" in tool.outputSchema["properties"]
        by_name = {tool.name: tool for tool in listed.tools}
        assert by_name["delete_project"].inputSchema["properties"]["confirm"]["type"] == "boolean"
        assert set(by_name["render_plantuml"].inputSchema["properties"]) >= {"source", "path", "format"}

    with_server(tmp_path / "data", body)


def _test_plantuml_jar() -> Path:
    jar = Path(
        os.environ.get("PLANTPAD_TEST_PLANTUML_JAR", "/home/hermes/.hermes/tools/plantuml-1.2026.3.jar")
    )
    if not jar.is_file():
        pytest.skip(f"PlantUML jar not found: {jar} (set PLANTPAD_TEST_PLANTUML_JAR)")
    return jar.resolve()


def test_full_flow_over_stdio(tmp_path: Path):
    """The acceptance smoke test: every tool group in one real MCP session.

    initialize -> tools/list -> create project -> create folder + ``.puml`` file
    -> render SVG -> list files -> delete project, asserting each call succeeds.
    """
    jar = _test_plantuml_jar()
    source = "@startuml\nAlice -> Bob: hello\n@enduml\n"

    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        # 1. initialize
        assert init.serverInfo.name == "plantpad"
        assert init.capabilities.tools is not None

        # 2. tools/list: eleven tools, all implemented
        listed = await session.list_tools()
        assert {tool.name for tool in listed.tools} == REQUIRED_TOOLS
        for tool in listed.tools:
            assert tool.description, tool.name
            assert tool.inputSchema["type"] == "object"
            assert tool.outputSchema is not None, tool.name

        # 3. create a project
        created_project = await session.call_tool("create_project", {"name": "Smoke Test"})
        assert created_project.isError is False, created_project.content
        project = created_project.structuredContent["data"]
        project_id = project["id"]
        diagrams = tmp_path / "data" / f"projects/{project_id}/diagrams"

        # 4. create a folder and a .puml file inside it
        folder = await session.call_tool(
            "create_folder", {"project_id": project_id, "path": "flows"}
        )
        assert folder.isError is False, folder.content
        assert (diagrams / "flows").is_dir()

        created_file = await session.call_tool(
            "create_file",
            {"project_id": project_id, "path": "flows/login.puml", "content": source},
        )
        assert created_file.isError is False, created_file.content
        assert created_file.structuredContent["data"]["size"] == len(source.encode())
        assert (diagrams / "flows" / "login.puml").read_text(encoding="utf-8") == source

        # 5. render the file to SVG, inline and written into the project
        rendered = await session.call_tool(
            "render_plantuml",
            {"project_id": project_id, "path": "flows/login.puml", "format": "svg"},
        )
        assert rendered.isError is False, rendered.content
        render_data = rendered.structuredContent["data"]
        assert render_data["format"] == "svg"
        assert render_data["mime_type"] == "image/svg+xml"
        svg = base64.b64decode(render_data["content_base64"], validate=True)
        assert b"<svg" in svg
        assert render_data["byte_size"] == len(svg) > 0
        assert render_data["width"] > 0 and render_data["height"] > 0
        assert render_data["caption"]

        written = await session.call_tool(
            "render_plantuml",
            {
                "project_id": project_id,
                "path": "flows/login.puml",
                "format": "svg",
                "output_path": "renders/login.svg",
            },
        )
        assert written.isError is False, written.content
        output = written.structuredContent["data"]
        assert output["content_base64"] is None
        assert output["output_path"] == "renders/login.svg"
        assert b"<svg" in (diagrams / "renders" / "login.svg").read_bytes()

        # 6. list files: the folder and the source are visible. The rendered
        # `.svg` is written to disk but, like in the web app's tree, only
        # editor-openable extensions (.puml/.iuml/.md/.txt) are listed.
        listing = (await session.call_tool("list_files", {"project_id": project_id})).structuredContent[
            "data"
        ]
        assert listing["file_count"] == 1
        assert listing["folder_count"] == 2
        paths = {node["path"] for node in listing["nodes"]}
        assert paths == {"flows", "renders"}
        flows = next(node for node in listing["nodes"] if node["path"] == "flows")
        assert [child["path"] for child in flows["children"]] == ["flows/login.puml"]

        # 7. delete the project (confirm gate, then the real delete)
        refused = await session.call_tool("delete_project", {"project_id": project_id})
        assert refused.isError is True
        assert refused.structuredContent["error"]["code"] == "validation_failed"

        deleted = await session.call_tool(
            "delete_project", {"project_id": project_id, "confirm": True}
        )
        assert deleted.isError is False, deleted.content
        assert deleted.structuredContent["data"]["deleted"] is True
        assert not (tmp_path / "data" / "projects" / str(project_id)).exists()

        remaining = await session.call_tool("list_projects", {})
        assert remaining.structuredContent["data"]["projects"] == []

    with_server(
        tmp_path / "data",
        body,
        extra_env={
            "PLANTPAD_ADMIN_EMAIL": "mcp-smoke@example.com",
            "PLANTPAD_PLANTUML_JAR_PATH": str(jar),
        },
    )


def test_project_tools_round_trip_over_stdio(tmp_path: Path):
    """create -> list -> delete (refused, then confirmed) -> list, over real MCP."""

    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        created = await session.call_tool("create_project", {"name": "  E2E Project  "})
        assert created.isError is False, created.content
        data = created.structuredContent["data"]
        assert data["name"] == "E2E Project"
        assert data["path"] == f"projects/{data['id']}/diagrams"
        assert (tmp_path / "data" / data["path"]).is_dir()

        listed = await session.call_tool("list_projects", {})
        projects = listed.structuredContent["data"]["projects"]
        assert [(project["id"], project["name"]) for project in projects] == [(data["id"], "E2E Project")]

        duplicate = await session.call_tool("create_project", {"name": "e2e project"})
        assert duplicate.isError is True
        assert duplicate.structuredContent["error"]["code"] == "conflict"

        refused = await session.call_tool("delete_project", {"project_id": data["id"]})
        assert refused.isError is True
        assert refused.structuredContent["error"]["code"] == "validation_failed"
        assert (tmp_path / "data" / data["path"]).is_dir()

        deleted = await session.call_tool("delete_project", {"project_id": data["id"], "confirm": True})
        assert deleted.isError is False, deleted.content
        assert deleted.structuredContent["data"] == {
            "id": data["id"],
            "name": "E2E Project",
            "deleted": True,
        }

        empty = await session.call_tool("list_projects", {})
        assert empty.structuredContent["data"]["projects"] == []

    with_server(tmp_path / "data", body, extra_env={"PLANTPAD_ADMIN_EMAIL": "mcp-e2e@example.com"})
    assert not (tmp_path / "data" / "projects").exists() or not any((tmp_path / "data" / "projects").iterdir())


def test_bad_arguments_and_unknown_tools_are_structured_errors(tmp_path: Path):
    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        bad = await session.call_tool("create_file", {"project_id": "not-an-int", "path": "a.puml"})
        assert bad.isError is True
        assert bad.structuredContent is not None
        assert bad.structuredContent["error"]["code"] == "invalid_arguments"

        unknown = await session.call_tool("no_such_tool", {})
        assert unknown.isError is True
        assert unknown.structuredContent is not None
        assert unknown.structuredContent["error"]["code"] == "unknown_tool"

        ambiguous = await session.call_tool(
            "render_plantuml", {"source": "@startuml\n@enduml", "path": "a.puml", "project_id": 1}
        )
        assert ambiguous.isError is True
        assert ambiguous.structuredContent is not None
        assert ambiguous.structuredContent["error"]["code"] == "invalid_arguments"

    with_server(tmp_path / "data", body)


def test_file_tools_round_trip_over_stdio(tmp_path: Path):
    """create folder -> file in it -> read -> list -> rename -> delete, over real MCP."""

    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        created_project = await session.call_tool("create_project", {"name": "Files E2E"})
        assert created_project.isError is False, created_project.content
        project_id = created_project.structuredContent["data"]["id"]
        diagrams = tmp_path / "data" / f"projects/{project_id}/diagrams"

        folder = await session.call_tool(
            "create_folder", {"project_id": project_id, "path": "flows/sub"}
        )
        assert folder.isError is True
        assert folder.structuredContent["error"]["code"] == "not_found"

        folder = await session.call_tool(
            "create_folder",
            {"project_id": project_id, "path": "flows/sub", "create_parents": True},
        )
        assert folder.isError is False, folder.content
        assert folder.structuredContent["data"]["path"] == "flows/sub"
        assert (diagrams / "flows" / "sub").is_dir()

        source = "@startuml\nAlice -> Bob: hi\n@enduml\n"
        created = await session.call_tool(
            "create_file",
            {"project_id": project_id, "path": "flows/sub/login.puml", "content": source},
        )
        assert created.isError is False, created.content
        file_data = created.structuredContent["data"]
        assert file_data["size"] == len(source.encode("utf-8"))
        assert (diagrams / "flows" / "sub" / "login.puml").read_text(encoding="utf-8") == source

        read = await session.call_tool(
            "read_file", {"project_id": project_id, "path": "flows/sub/login.puml"}
        )
        assert read.isError is False, read.content
        assert read.structuredContent["data"]["content"] == source

        listed = await session.call_tool("list_files", {"project_id": project_id})
        listing = listed.structuredContent["data"]
        assert listing["file_count"] == 1
        assert listing["folder_count"] == 2
        assert listing["nodes"][0]["path"] == "flows"
        assert listing["nodes"][0]["children"][0]["path"] == "flows/sub"

        renamed = await session.call_tool(
            "rename_file",
            {
                "project_id": project_id,
                "path": "flows/sub/login.puml",
                "new_path": "flows/login.puml",
            },
        )
        assert renamed.isError is False, renamed.content
        assert renamed.structuredContent["data"]["path"] == "flows/login.puml"

        traversal = await session.call_tool(
            "create_file",
            {"project_id": project_id, "path": "../escape.puml", "content": source},
        )
        assert traversal.isError is True
        assert traversal.structuredContent["error"]["code"] == "invalid_arguments"
        assert not (tmp_path / "data" / "escape.puml").exists()

        refused = await session.call_tool(
            "delete_folder", {"project_id": project_id, "path": "flows"}
        )
        assert refused.isError is True
        assert refused.structuredContent["error"]["code"] == "validation_failed"

        deleted = await session.call_tool(
            "delete_folder", {"project_id": project_id, "path": "flows", "recursive": True}
        )
        assert deleted.isError is False, deleted.content
        assert deleted.structuredContent["data"]["removed_entries"] == 2
        assert not (diagrams / "flows").exists()

        missing = await session.call_tool(
            "delete_file", {"project_id": project_id, "path": "flows/login.puml"}
        )
        assert missing.isError is True
        assert missing.structuredContent["error"]["code"] == "not_found"

    with_server(tmp_path / "data", body, extra_env={"PLANTPAD_ADMIN_EMAIL": "mcp-files@example.com"})


def test_two_sessions_can_run_against_different_roots(tmp_path: Path):
    async def first(session: ClientSession, init: types.InitializeResult) -> None:
        listed = await session.list_tools()
        assert len(listed.tools) == 11

    with_server(tmp_path / "one", first)
    with_server(tmp_path / "two", first)
    assert (tmp_path / "one").is_dir() and (tmp_path / "two").is_dir()
