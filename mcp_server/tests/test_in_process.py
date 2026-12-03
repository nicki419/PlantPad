"""In-process protocol tests for the success path.

The stdio suite proves the scaffold is reachable; this one proves the envelope
that implemented tools will return is accepted by the MCP SDK's output
validation and reaches the client as structured content. It uses the SDK's
in-memory transport so a hand-written registry can stand in for future tools.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from typing import Any

from mcp import ClientSession
from mcp.shared.memory import create_connected_server_and_client_session
from pydantic import BaseModel, Field

from plantpad_mcp.config import ServerConfig
from plantpad_mcp.registry import ToolRegistry, ToolSpec
from plantpad_mcp.server import create_server


class EchoInput(BaseModel):
    message: str = Field(min_length=1)


class EchoOutput(BaseModel):
    message: str
    length: int


async def _echo(ctx: Any, args: EchoInput) -> EchoOutput:
    return EchoOutput(message=args.message, length=len(args.message))


async def _wrong_shape(ctx: Any, args: EchoInput) -> dict[str, Any]:
    return {"unexpected": True}


def _registry(handler: Callable[..., Any]) -> ToolRegistry:
    registry = ToolRegistry()
    registry.register(
        ToolSpec(
            name="echo",
            title="Echo",
            description="Return the message and its length.",
            input_model=EchoInput,
            output_model=EchoOutput,
            handler=handler,
            read_only=True,
            idempotent=True,
        )
    )
    return registry


def run(config: ServerConfig, registry: ToolRegistry, body: Callable[[ClientSession], Awaitable[None]]) -> None:
    server = create_server(config, registry)

    async def runner() -> None:
        async with asyncio.timeout(60):
            async with create_connected_server_and_client_session(server) as session:
                await body(session)

    asyncio.run(runner())


def test_success_envelope_is_validated_and_structured(config: ServerConfig):
    async def body(session: ClientSession) -> None:
        listed = await session.list_tools()
        assert [tool.name for tool in listed.tools] == ["echo"]

        result = await session.call_tool("echo", {"message": "hello"})
        assert result.isError is False
        assert result.structuredContent == {
            "ok": True,
            "tool": "echo",
            "data": {"message": "hello", "length": 5},
        }
        assert json.loads(result.content[0].text) == result.structuredContent

    run(config, _registry(_echo), body)


def test_handler_payload_that_violates_the_output_schema_is_an_error(config: ServerConfig):
    async def body(session: ClientSession) -> None:
        result = await session.call_tool("echo", {"message": "hello"})
        assert result.isError is True
        text = result.content[0].text
        assert "Output validation error" in text

    run(config, _registry(_wrong_shape), body)


def test_bad_arguments_reach_the_client_as_the_documented_envelope(config: ServerConfig):
    async def body(session: ClientSession) -> None:
        result = await session.call_tool("echo", {})
        assert result.isError is True
        assert result.structuredContent is not None
        assert result.structuredContent["error"]["code"] == "invalid_arguments"

    run(config, _registry(_echo), body)
