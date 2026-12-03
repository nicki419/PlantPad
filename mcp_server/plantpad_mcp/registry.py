"""Tool registry: schemas in, validated dispatch out.

A tool group is one module that registers :class:`ToolSpec` objects. The
registry owns the parts every tool must not get wrong:

* the MCP ``inputSchema`` / ``outputSchema`` documents (derived from pydantic),
* argument validation,
* the success/error result envelope,
* turning exceptions into structured errors instead of protocol failures.

Adding a tool means adding a ``ToolSpec`` in a module under ``tools/`` — the
entrypoint, the ``tools/list`` response and the error contract stay untouched.
"""

from __future__ import annotations

import inspect
import logging
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from mcp import types
from pydantic import BaseModel, ValidationError

from .context import ToolContext
from .errors import (
    InvalidArgumentsError,
    NotImplementedToolError,
    ToolError,
    error_result,
    error_schema,
    tool_error_from_http_exception,
)

logger = logging.getLogger(__name__)

_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

# Handler result: the ``data`` payload for a successful call. Handlers may be
# sync or async, and may return a dict or an output model.
HandlerResult = Mapping[str, Any] | BaseModel | None
Handler = Callable[[ToolContext, Any], HandlerResult | Awaitable[HandlerResult]]


@dataclass(frozen=True)
class ToolSpec:
    """Declaration of one MCP tool."""

    name: str
    title: str
    description: str
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    handler: Handler | None = None
    implemented: bool = True
    read_only: bool = False
    destructive: bool = False
    idempotent: bool = False
    open_world: bool = False
    tags: tuple[str, ...] = field(default_factory=tuple)

    def __post_init__(self) -> None:
        if not _NAME_PATTERN.fullmatch(self.name):
            raise ValueError(f"Invalid MCP tool name: {self.name!r}")
        if not self.description.strip():
            raise ValueError(f"Tool {self.name!r} needs a description")
        if self.implemented and self.handler is None:
            raise ValueError(f"Tool {self.name!r} is marked implemented but has no handler")

    # -- schema generation -------------------------------------------------

    def input_schema(self) -> dict[str, Any]:
        return self._model_schema(self.input_model)

    def output_schema(self) -> dict[str, Any]:
        """Schema for the result envelope, including this tool's ``data`` shape."""
        data_schema = self._model_schema(self.output_model)
        definitions = data_schema.pop("$defs", None)

        envelope: dict[str, Any] = {
            "type": "object",
            "description": (
                "Result envelope. On success 'ok' is true and 'data' matches the "
                "documented payload; on failure 'ok' is false and 'error' is set."
            ),
            "properties": {
                "ok": {
                    "type": "boolean",
                    "description": "True when the call succeeded, false when it returned a structured error.",
                },
                "tool": {
                    "type": "string",
                    "const": self.name,
                    "description": "Name of the tool that produced this result.",
                },
                "data": data_schema,
                "error": error_schema(),
            },
            "required": ["ok", "tool"],
            "additionalProperties": False,
        }
        if definitions:
            # Refs inside the model schema point at "#/$defs/...", so the
            # definitions have to live at the root of the document.
            envelope["$defs"] = definitions
        return envelope

    @staticmethod
    def _model_schema(model: type[BaseModel]) -> dict[str, Any]:
        schema = model.model_json_schema()
        schema.setdefault("type", "object")
        return schema

    def to_mcp_tool(self) -> types.Tool:
        annotations = types.ToolAnnotations(
            title=self.title,
            readOnlyHint=self.read_only,
            destructiveHint=self.destructive,
            idempotentHint=self.idempotent,
            openWorldHint=self.open_world,
        )
        return types.Tool(
            name=self.name,
            title=self.title,
            description=self.description,
            inputSchema=self.input_schema(),
            outputSchema=self.output_schema(),
            annotations=annotations,
        )


class ToolRegistry:
    """Ordered collection of tools with validation and error mapping."""

    def __init__(self, *, logger_: logging.Logger | None = None) -> None:
        self._tools: dict[str, ToolSpec] = {}
        self._logger = logger_ or logger

    # -- registration ------------------------------------------------------

    def register(self, spec: ToolSpec) -> ToolSpec:
        if spec.name in self._tools:
            raise ValueError(f"Tool {spec.name!r} is already registered")
        self._tools[spec.name] = spec
        return spec

    def tool(self, **kwargs: Any) -> Callable[[Handler], Handler]:
        """Decorator form of :meth:`register` for a single handler."""

        def decorator(handler: Handler) -> Handler:
            self.register(ToolSpec(handler=handler, implemented=True, **kwargs))
            return handler

        return decorator

    # -- introspection -----------------------------------------------------

    def __len__(self) -> int:
        return len(self._tools)

    def __contains__(self, name: object) -> bool:
        return name in self._tools

    @property
    def tool_names(self) -> list[str]:
        return list(self._tools)

    def specs(self) -> list[ToolSpec]:
        return list(self._tools.values())

    def get(self, name: str) -> ToolSpec | None:
        return self._tools.get(name)

    def list_tools(self) -> list[types.Tool]:
        return [spec.to_mcp_tool() for spec in self._tools.values()]

    # -- dispatch ----------------------------------------------------------

    async def call(
        self,
        name: str,
        arguments: Mapping[str, Any] | None,
        context: ToolContext,
    ) -> dict[str, Any] | types.CallToolResult:
        """Validate arguments and run a handler.

        Returns a plain envelope dict on success (the MCP SDK serialises it into
        ``structuredContent`` and text) or a ``CallToolResult`` with
        ``isError: true`` for every failure path.
        """
        spec = self._tools.get(name)
        if spec is None:
            return error_result(
                name,
                ToolError(
                    code="unknown_tool",
                    message=f"No tool named {name!r} is registered.",
                    details={"available_tools": self.tool_names},
                ),
            )

        try:
            args = spec.input_model.model_validate(dict(arguments or {}))
        except ValidationError as exc:
            return error_result(name, InvalidArgumentsError(name, _format_validation_errors(exc)))

        if not spec.implemented or spec.handler is None:
            return error_result(name, NotImplementedToolError(name))

        try:
            result = spec.handler(context, args)
            if inspect.isawaitable(result):
                result = await result
            data = _normalise_payload(name, result)
        except ToolError as exc:
            return error_result(name, exc)
        except Exception as exc:  # noqa: BLE001 - never leak raw exceptions to the client
            if hasattr(exc, "status_code") and hasattr(exc, "detail"):
                return error_result(name, tool_error_from_http_exception(exc))
            self._logger.exception("Unhandled error in tool %s", name)
            return error_result(
                name,
                ToolError(
                    code="internal_error",
                    message=f"Tool {name!r} failed: {type(exc).__name__}: {exc}",
                    details={"error_type": type(exc).__name__},
                ),
            )

        return {"ok": True, "tool": name, "data": data}


def _normalise_payload(name: str, result: HandlerResult) -> dict[str, Any]:
    if result is None:
        return {}
    if isinstance(result, BaseModel):
        return result.model_dump(mode="json")
    if isinstance(result, Mapping):
        return dict(result)
    raise TypeError(
        f"Tool {name!r} returned {type(result).__name__}; handlers must return a mapping, "
        "a pydantic model, or None"
    )


def _format_validation_errors(exc: ValidationError) -> list[dict[str, str]]:
    fields: list[dict[str, str]] = []
    for error in exc.errors():
        location = ".".join(str(part) for part in error.get("loc", ())) or "(root)"
        message = str(error.get("msg", "invalid value"))
        message = message.removeprefix("Value error, ")
        fields.append({"field": location, "message": message})
    return fields
