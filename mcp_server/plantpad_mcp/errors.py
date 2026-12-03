"""Structured tool errors and the MCP error envelope.

Every failure a client can see is a :class:`ToolError`: a stable ``code``, a
human-readable ``message``, an optional ``details`` object, and whether the
call is worth retrying. Handlers raise these; the registry converts them into a
``CallToolResult`` with ``isError: true`` and the error JSON as both text and
structured content. Raw exceptions never reach the client.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from mcp import types

# Stable, documented error codes. Handlers must use one of these rather than
# inventing ad-hoc strings, so clients can branch on them.
ERROR_CODES: dict[str, str] = {
    "not_implemented": "The tool is declared in the schema but its handler has not been implemented yet.",
    "invalid_arguments": "The arguments did not validate against the tool's input schema.",
    "unknown_tool": "No tool with that name is registered.",
    "not_found": "The requested project, file, folder or artifact does not exist.",
    "conflict": "The operation conflicts with existing state (for example, a name is already taken).",
    "forbidden": "The acting user is not allowed to perform this operation.",
    "validation_failed": "The request was well-formed but violates a business rule.",
    "render_failed": "PlantUML could not render the diagram.",
    "plantuml_syntax_error": "PlantUML rejected the diagram source as invalid.",
    "timeout": "The operation exceeded its time budget.",
    "config_error": "The server is misconfigured; check the PLANTPAD_MCP_* environment variables.",
    "internal_error": "The server hit an unexpected error. The details are in the server log.",
}


def error_schema() -> dict[str, Any]:
    """JSON Schema for the ``error`` object inside the result envelope."""
    return {
        "type": "object",
        "description": "Machine-readable failure description.",
        "properties": {
            "code": {"type": "string", "enum": sorted(ERROR_CODES)},
            "message": {"type": "string", "description": "Human-readable explanation."},
            "details": {
                "type": "object",
                "description": "Tool-specific context (offending field, PlantUML line number, ...).",
                "additionalProperties": True,
            },
            "retryable": {
                "type": "boolean",
                "description": "True when repeating the same call may succeed.",
            },
        },
        "required": ["code", "message"],
        "additionalProperties": False,
    }


@dataclass
class ToolError(Exception):
    """A failure that is safe and useful to show to an MCP client."""

    code: str
    message: str
    details: dict[str, Any] = field(default_factory=dict)
    retryable: bool = False

    def __post_init__(self) -> None:
        super().__init__(self.message)
        if self.code not in ERROR_CODES:
            raise ValueError(f"Unknown tool error code: {self.code!r}")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "code": self.code,
            "message": self.message,
            "retryable": self.retryable,
        }
        if self.details:
            payload["details"] = self.details
        return payload


class NotImplementedToolError(ToolError):
    """Raised by scaffold stubs and by tools still marked ``implemented=False``."""

    def __init__(self, tool_name: str, *, hint: str | None = None) -> None:
        details: dict[str, Any] = {"tool": tool_name}
        if hint:
            details["hint"] = hint
        super().__init__(
            code="not_implemented",
            message=(
                f"Tool {tool_name!r} is declared but not implemented yet. "
                "Its handler module has not been filled in."
            ),
            details=details,
        )


class InvalidArgumentsError(ToolError):
    """Raised when arguments do not match the tool's input schema."""

    def __init__(self, tool_name: str, errors: list[dict[str, str]] | None = None) -> None:
        details: dict[str, Any] = {"tool": tool_name}
        if errors:
            details["fields"] = errors
        super().__init__(
            code="invalid_arguments",
            message=(
                f"Invalid arguments for tool {tool_name!r}. "
                "See details.fields for the offending parameters."
            ),
            details=details,
        )


# HTTP status -> tool error code, used when a handler lets a FastAPI
# HTTPException escape from the reused backend code.
_HTTP_STATUS_CODES: dict[int, str] = {
    400: "invalid_arguments",
    401: "forbidden",
    403: "forbidden",
    404: "not_found",
    409: "conflict",
    413: "validation_failed",
    422: "validation_failed",
    429: "timeout",
}


def tool_error_from_http_exception(exc: Exception) -> ToolError:
    """Convert a ``fastapi.HTTPException`` (duck-typed) into a :class:`ToolError`.

    Handlers that call into ``backend/app`` inherit FastAPI's HTTP-flavoured
    errors. Mapping them here keeps status codes out of MCP results while
    preserving the human-readable detail.
    """
    status = getattr(exc, "status_code", None)
    detail = getattr(exc, "detail", None)
    code = _HTTP_STATUS_CODES.get(status, "internal_error") if isinstance(status, int) else "internal_error"
    message = detail if isinstance(detail, str) and detail else str(exc) or "Request failed"
    details: dict[str, Any] = {}
    if isinstance(status, int):
        details["http_status"] = status
    return ToolError(code=code, message=message, details=details, retryable=status in {429, 503})


def error_result(tool_name: str, error: ToolError) -> types.CallToolResult:
    """Build the MCP result for a failed tool call."""
    payload: dict[str, Any] = {
        "ok": False,
        "tool": tool_name,
        "error": error.to_dict(),
    }
    return types.CallToolResult(
        content=[types.TextContent(type="text", text=json.dumps(payload, indent=2))],
        structuredContent=payload,
        isError=True,
    )
