"""Registry, schema and error-contract tests (no subprocess)."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from mcp import types
from pydantic import BaseModel, Field

from plantpad_mcp.context import ToolContext
from plantpad_mcp.errors import ERROR_CODES, NotImplementedToolError, ToolError, error_schema
from plantpad_mcp.registry import ToolRegistry, ToolSpec
from plantpad_mcp.schemas import ListProjectsInput, ListProjectsOutput
from plantpad_mcp.server import build_registry

REQUIRED_TOOLS = [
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
]


def call(registry: ToolRegistry, name: str, arguments: dict[str, Any], context: ToolContext):
    return asyncio.run(registry.call(name, arguments, context))


def error_of(result: Any) -> dict[str, Any]:
    assert isinstance(result, types.CallToolResult), f"expected an error result, got {type(result)!r}"
    assert result.isError is True
    payload = json.loads(result.content[0].text)  # type: ignore[union-attr]
    assert payload == result.structuredContent
    assert payload["ok"] is False
    return payload["error"]


# ---------------------------------------------------------------------------
# Tool surface
# ---------------------------------------------------------------------------


def test_required_tools_are_registered():
    registry = build_registry()
    assert registry.tool_names == REQUIRED_TOOLS
    assert len(registry) == 11


def test_every_tool_is_fully_documented():
    for tool in build_registry().list_tools():
        assert tool.description and len(tool.description) > 60, f"{tool.name} needs a real description"
        assert tool.title, f"{tool.name} needs a title"
        assert tool.inputSchema["type"] == "object"
        assert tool.outputSchema is not None, f"{tool.name} must declare an output schema"
        assert tool.outputSchema["type"] == "object"
        assert tool.annotations is not None


def test_input_schemas_document_required_arguments():
    registry = build_registry()

    create_project = registry.get("create_project")
    assert create_project is not None
    schema = create_project.input_schema()
    assert schema["required"] == ["name"]
    assert schema["properties"]["name"]["minLength"] == 1
    assert schema["additionalProperties"] is False

    delete_project = registry.get("delete_project")
    assert delete_project is not None
    delete_schema = delete_project.input_schema()
    assert set(delete_schema["required"]) == {"project_id"}
    assert "confirm" in delete_schema["properties"]

    render = registry.get("render_plantuml")
    assert render is not None
    render_schema = render.input_schema()
    assert set(render_schema["properties"]) >= {
        "source",
        "path",
        "project_id",
        "format",
        "output_path",
        "timeout_seconds",
    }


def test_output_schema_carries_the_data_payload():
    registry = build_registry()

    list_projects = registry.get("list_projects")
    assert list_projects is not None
    schema = list_projects.output_schema()
    assert set(schema["properties"]) == {"ok", "tool", "data", "error"}
    assert schema["properties"]["tool"]["const"] == "list_projects"
    assert schema["properties"]["data"]["properties"]["projects"]["type"] == "array"

    # Recursive file nodes must keep their definitions at the document root so
    # "#/$defs/FileNode" refs resolve.
    list_files = registry.get("list_files")
    assert list_files is not None
    file_schema = list_files.output_schema()
    assert "FileNode" in file_schema["$defs"]
    assert error_schema() == file_schema["properties"]["error"]


def test_annotations_flag_destructive_and_read_only_tools():
    registry = build_registry()

    def annotations(name: str):
        tool = next(tool for tool in registry.list_tools() if tool.name == name)
        assert tool.annotations is not None
        return tool.annotations

    assert annotations("list_projects").readOnlyHint is True
    assert annotations("read_file").readOnlyHint is True
    assert annotations("delete_project").destructiveHint is True
    assert annotations("delete_folder").destructiveHint is True
    assert annotations("create_file").readOnlyHint is False


def test_tool_spec_rejects_bad_declarations():
    with pytest.raises(ValueError):
        ToolSpec(
            name="bad name",
            title="x",
            description="x",
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
        )
    with pytest.raises(ValueError):
        ToolSpec(
            name="no_description",
            title="x",
            description="  ",
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
        )
    with pytest.raises(ValueError):
        ToolSpec(
            name="no_handler",
            title="x",
            description="x",
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
            implemented=True,
        )


def test_register_rejects_duplicates():
    registry = ToolRegistry()
    spec = ToolSpec(
        name="ping",
        title="Ping",
        description="Does nothing.",
        input_model=ListProjectsInput,
        output_model=ListProjectsOutput,
        implemented=False,
    )
    registry.register(spec)
    with pytest.raises(ValueError):
        registry.register(spec)


# ---------------------------------------------------------------------------
# Dispatch and errors
# ---------------------------------------------------------------------------


def test_unimplemented_tool_returns_structured_not_implemented(context: ToolContext):
    result = call(build_registry(), "render_plantuml", {"source": "@startuml\n@enduml"}, context)
    error = error_of(result)
    assert error["code"] == "not_implemented"
    assert error["details"]["tool"] == "render_plantuml"
    assert error["retryable"] is False


def test_tools_still_waiting_for_a_handler_return_not_implemented(context: ToolContext):
    """Scaffold guard: shrink this set as the remaining tasks land."""
    registry = build_registry()
    arguments = {
        "render_plantuml": {"source": "@startuml\n@enduml"},
    }
    for name, args in arguments.items():
        assert error_of(call(registry, name, args, context))["code"] == "not_implemented", name


def test_project_and_file_tools_are_implemented():
    registry = build_registry()
    for name in (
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
    ):
        spec = registry.get(name)
        assert spec is not None
        assert spec.implemented is True, name
        assert spec.handler is not None, name


def test_unknown_tool_returns_structured_error(context: ToolContext):
    error = error_of(call(build_registry(), "drop_everything", {}, context))
    assert error["code"] == "unknown_tool"
    assert "list_projects" in error["details"]["available_tools"]


def test_invalid_arguments_name_the_offending_field(context: ToolContext):
    error = error_of(call(build_registry(), "create_project", {"name": ""}, context))
    assert error["code"] == "invalid_arguments"
    assert error["details"]["fields"][0]["field"] == "name"

    error = error_of(call(build_registry(), "create_file", {"project_id": "nope"}, context))
    assert error["code"] == "invalid_arguments"
    fields = {item["field"] for item in error["details"]["fields"]}
    assert {"project_id", "path"} <= fields


def test_unknown_arguments_are_rejected(context: ToolContext):
    error = error_of(call(build_registry(), "list_projects", {"all": True}, context))
    assert error["code"] == "invalid_arguments"
    assert error["details"]["fields"][0]["field"] == "all"


def test_render_requires_exactly_one_source(context: ToolContext):
    registry = build_registry()
    both = {"source": "@startuml\n@enduml", "path": "a.puml", "project_id": 1}
    assert error_of(call(registry, "render_plantuml", both, context))["code"] == "invalid_arguments"
    assert error_of(call(registry, "render_plantuml", {}, context))["code"] == "invalid_arguments"
    missing_project = {"path": "a.puml"}
    error = error_of(call(registry, "render_plantuml", missing_project, context))
    assert error["code"] == "invalid_arguments"
    assert "project_id" in error["details"]["fields"][0]["message"]


def test_not_implemented_error_helper(context: ToolContext):
    registry = ToolRegistry()
    registry.register(
        ToolSpec(
            name="still_stub",
            title="Still stub",
            description="Handler raises instead of returning.",
            input_model=ListProjectsInput,
            output_model=ListProjectsOutput,
            handler=_raise_not_implemented,
        )
    )
    error = error_of(call(registry, "still_stub", {}, context))
    assert error["code"] == "not_implemented"
    assert error["details"]["tool"] == "still_stub"


async def _raise_not_implemented(ctx: ToolContext, args: BaseModel) -> dict[str, Any]:
    raise NotImplementedToolError("still_stub")


# ---------------------------------------------------------------------------
# Handler contract
# ---------------------------------------------------------------------------


class _EchoInput(BaseModel):
    message: str = Field(min_length=1)


class _EchoOutput(BaseModel):
    message: str


def _sync_echo(ctx: ToolContext, args: _EchoInput) -> dict[str, Any]:
    return {"message": args.message}


async def _async_echo(ctx: ToolContext, args: _EchoInput) -> _EchoOutput:
    return _EchoOutput(message=args.message.upper())


def _make_echo(handler) -> ToolSpec:
    return ToolSpec(
        name="echo",
        title="Echo",
        description="Echo the message back.",
        input_model=_EchoInput,
        output_model=_EchoOutput,
        handler=handler,
        read_only=True,
    )


def test_sync_and_async_handlers_return_the_envelope(context: ToolContext):
    for handler, expected in ((_sync_echo, "hello"), (_async_echo, "HELLO")):
        registry = ToolRegistry()
        registry.register(_make_echo(handler))
        result = call(registry, "echo", {"message": "hello"}, context)
        assert result == {"ok": True, "tool": "echo", "data": {"message": expected}}


def test_handlers_can_raise_tool_errors(context: ToolContext):
    async def failing(ctx: ToolContext, args: _EchoInput) -> dict[str, Any]:
        raise ToolError(code="conflict", message="already there", details={"path": "a.puml"})

    registry = ToolRegistry()
    registry.register(_make_echo(failing))
    error = error_of(call(registry, "echo", {"message": "hi"}, context))
    assert error == {
        "code": "conflict",
        "message": "already there",
        "retryable": False,
        "details": {"path": "a.puml"},
    }


def test_unexpected_exceptions_become_internal_errors(context: ToolContext):
    def exploding(ctx: ToolContext, args: _EchoInput) -> dict[str, Any]:
        raise ValueError("boom")

    registry = ToolRegistry()
    registry.register(_make_echo(exploding))
    error = error_of(call(registry, "echo", {"message": "hi"}, context))
    assert error["code"] == "internal_error"
    assert "ValueError: boom" in error["message"]
    assert error["details"]["error_type"] == "ValueError"


def test_http_exceptions_are_mapped(context: ToolContext):
    class FakeHTTPException(Exception):
        status_code = 404

        def __init__(self) -> None:
            self.detail = "Project not found"
            super().__init__(self.detail)

    def missing(ctx: ToolContext, args: _EchoInput) -> dict[str, Any]:
        raise FakeHTTPException()

    registry = ToolRegistry()
    registry.register(_make_echo(missing))
    error = error_of(call(registry, "echo", {"message": "hi"}, context))
    assert error["code"] == "not_found"
    assert error["message"] == "Project not found"
    assert error["details"]["http_status"] == 404


def test_handler_result_must_be_a_mapping(context: ToolContext):
    def wrong(ctx: ToolContext, args: _EchoInput) -> list[str]:
        return ["nope"]  # type: ignore[return-value]

    registry = ToolRegistry()
    registry.register(_make_echo(wrong))
    error = error_of(call(registry, "echo", {"message": "hi"}, context))
    assert error["code"] == "internal_error"
    assert error["details"]["error_type"] == "TypeError"


def test_error_codes_are_documented():
    assert "not_implemented" in ERROR_CODES
    assert error_schema()["properties"]["code"]["enum"] == sorted(ERROR_CODES)
