"""End-to-end protocol test: launch the server over stdio and talk MCP to it."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path

from mcp import ClientSession, StdioServerParameters, types
from mcp.client.stdio import stdio_client

MCP_ROOT = Path(__file__).resolve().parents[1]
REQUIRED_TOOLS = {
    "list_projects",
    "create_project",
    "delete_project",
    "list_files",
    "create_file",
    "delete_file",
    "create_folder",
    "delete_folder",
    "render_plantuml",
}

Body = Callable[[ClientSession, types.InitializeResult], Awaitable[None]]


def _server_params(storage_root: Path, extra_env: Mapping[str, str] | None = None) -> StdioServerParameters:
    env = {**os.environ, "PYTHONPATH": str(MCP_ROOT), **(extra_env or {})}
    env.pop("PLANTPAD_DATA_DIR", None)
    env.pop("PLANTPAD_MCP_STORAGE_ROOT", None)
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


def test_unimplemented_tools_return_clean_structured_errors(tmp_path: Path):
    async def body(session: ClientSession, init: types.InitializeResult) -> None:
        result = await session.call_tool("list_files", {"project_id": 1})
        assert result.isError is True
        payload = json.loads(result.content[0].text)
        assert payload["ok"] is False
        assert payload["tool"] == "list_files"
        assert payload["error"]["code"] == "not_implemented"
        assert result.structuredContent == payload

        result = await session.call_tool("create_file", {"project_id": 1, "path": "demo.puml"})
        assert result.isError is True
        assert result.structuredContent is not None
        assert result.structuredContent["error"]["code"] == "not_implemented"

    with_server(tmp_path / "data", body)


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


def test_two_sessions_can_run_against_different_roots(tmp_path: Path):
    async def first(session: ClientSession, init: types.InitializeResult) -> None:
        listed = await session.list_tools()
        assert len(listed.tools) == 9

    with_server(tmp_path / "one", first)
    with_server(tmp_path / "two", first)
    assert (tmp_path / "one").is_dir() and (tmp_path / "two").is_dir()
