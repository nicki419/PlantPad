"""MCP server assembly, stdio transport, and CLI.

``create_server`` is the seam used by tests: it takes a config, builds the tool
registry, and returns a configured low-level MCP ``Server``. ``serve_stdio``
adds the transport. ``main`` is the CLI entrypoint (``python -m plantpad_mcp``).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.stdio import stdio_server

from . import __version__
from .config import ConfigError, ServerConfig, load_config
from .context import ToolContext
from .errors import ToolError, error_result
from .plantpad import ensure_storage_dirs, plantuml_status
from .registry import ToolRegistry
from .tools import register_all

SERVER_NAME = "plantpad"
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"

INSTRUCTIONS = """\
PlantPad is a self-hosted PlantUML workspace. These tools let you manage its
projects, files and folders and render diagrams with the same pipeline as the
app's preview.

Start with `list_projects` to get a project id; every file and render tool takes
one. Paths are always project-relative POSIX paths ("flows/login.puml") and
never escape the project.

Every result is an envelope: `{"ok": true, "tool": ..., "data": {...}}` on
success, or `{"ok": false, "tool": ..., "error": {"code", "message",
"details"}}` with `isError: true` on failure. Branch on `error.code`:
`invalid_arguments`, `not_found`, `conflict`, `validation_failed`, `forbidden`,
`plantuml_syntax_error`, `render_failed`, `timeout`, `not_implemented`,
`internal_error`.
"""

_logger = logging.getLogger("plantpad_mcp")


def configure_logging(level: str = "INFO") -> None:
    """Log to stderr — stdout is reserved for the MCP protocol stream."""
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(logging.Formatter(LOG_FORMAT))
    _logger.handlers.clear()
    _logger.addHandler(handler)
    _logger.setLevel(getattr(logging, level.upper(), logging.INFO))
    _logger.propagate = False


def build_registry() -> ToolRegistry:
    """Create a registry with every tool group registered."""
    return register_all(ToolRegistry())


def _request_actor(server: Server) -> dict[str, Any] | None:
    try:
        actor = server.request_context.request.scope["user"].access_token.claims["plantpad_user"]
    except (LookupError, AttributeError, TypeError):
        return None
    if not isinstance(actor, dict) or "id" not in actor:
        return None
    return dict(actor)


def create_server(
    config: ServerConfig,
    registry: ToolRegistry | None = None,
) -> Server:
    """Build an MCP ``Server`` around ``config`` (no transport, no I/O)."""
    configure_logging(config.log_level)
    tools = registry if registry is not None else build_registry()
    context = ToolContext(config=config, logger=_logger)

    server: Server = Server(
        SERVER_NAME,
        version=__version__,
        instructions=INSTRUCTIONS,
    )

    @server.list_tools()
    async def list_tools() -> list[types.Tool]:
        return tools.list_tools()

    # Argument validation lives in the registry (pydantic models), which lets
    # every failure — including bad arguments — come back as the documented
    # envelope instead of a generic protocol error.
    @server.call_tool(validate_input=False)
    async def call_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any] | types.CallToolResult:
        actor = _request_actor(server)
        if actor is None and config.transport == "http":
            return error_result(name, ToolError(code="forbidden", message="Authentication required"))
        call_context = context.for_user(actor) if actor is not None else context
        try:
            return await tools.call(name, arguments, call_context)
        except Exception as exc:  # noqa: BLE001 - last resort, keep the session alive
            _logger.exception("Registry failure for tool %s", name)
            # Deliberately not the traceback: the client gets a stable code.
            return error_result(
                name,
                ToolError(
                    code="internal_error",
                    message=f"Tool {name!r} failed: {type(exc).__name__}: {exc}",
                    details={"error_type": type(exc).__name__},
                ),
            )

    _logger.info(
        "Registered %d tools (%s); storage root %s",
        len(tools),
        ", ".join(tools.tool_names),
        config.storage_root,
    )
    return server


async def serve_stdio(config: ServerConfig, registry: ToolRegistry | None = None) -> None:
    """Run the server over stdio until the client disconnects."""
    ensure_storage_dirs(config)
    server = create_server(config, registry)
    async with stdio_server() as (read_stream, write_stream):
        await server.run(
            read_stream,
            write_stream,
            server.create_initialization_options(),
        )


def describe_tools(registry: ToolRegistry) -> dict[str, Any]:
    """Serializable catalogue of the tool surface (for ``--list-tools``)."""
    return {
        "server": SERVER_NAME,
        "version": __version__,
        "instructions": INSTRUCTIONS,
        "tools": [
            json.loads(tool.model_dump_json(by_alias=True, exclude_none=True))
            for tool in registry.list_tools()
        ],
    }


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="plantpad-mcp",
        description="PlantPad MCP server (stdio or authenticated streamable HTTP).",
    )
    parser.add_argument(
        "--transport",
        choices=("stdio", "http"),
        help="Transport override (PLANTPAD_MCP_TRANSPORT; default: stdio).",
    )
    parser.add_argument("--host", help="HTTP bind address (overrides PLANTPAD_MCP_HOST).")
    parser.add_argument("--port", type=int, help="HTTP bind port (overrides PLANTPAD_MCP_PORT).")
    parser.add_argument(
        "--storage-root",
        type=Path,
        default=None,
        help="PlantPad data directory (overrides PLANTPAD_MCP_STORAGE_ROOT).",
    )
    parser.add_argument(
        "--render-output-dir",
        type=Path,
        default=None,
        help="Where rendered images go (overrides PLANTPAD_MCP_RENDER_OUTPUT_DIR).",
    )
    parser.add_argument(
        "--log-level",
        choices=("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"),
        default=None,
        help="Log verbosity on stderr (overrides PLANTPAD_MCP_LOG_LEVEL).",
    )
    parser.add_argument(
        "--list-tools",
        action="store_true",
        help="Print the tool catalogue as JSON and exit (no transport).",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate configuration, print a summary and exit.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint. Returns a process exit code."""
    parser = _build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    if args.port is not None and not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    env = dict(os.environ)
    for flag in ("transport", "host", "port"):
        value = getattr(args, flag)
        if value is not None:
            env[f"PLANTPAD_MCP_{flag.upper()}"] = str(value)

    try:
        config = load_config(env)
        overrides: dict[str, Any] = {}
        if args.storage_root is not None:
            storage_root = args.storage_root.expanduser().resolve(strict=False)
            overrides["render_output_dir"] = config.with_storage_root(storage_root).render_output_dir
            overrides["storage_root"] = storage_root
        if args.render_output_dir is not None:
            overrides["render_output_dir"] = args.render_output_dir.expanduser().resolve(strict=False)
        if args.log_level is not None:
            overrides["log_level"] = args.log_level
        if overrides:
            config = config.with_overrides(**overrides)
    except ConfigError as exc:
        print(f"plantpad-mcp: configuration error: {exc}", file=sys.stderr)
        return 2

    configure_logging(config.log_level)

    if args.check:
        payload = {
            "server": SERVER_NAME,
            "version": __version__,
            "transport": config.transport,
            "storage_root": str(config.storage_root),
            "render_output_dir": str(config.render_output_dir),
            "log_level": config.log_level,
            "user_id": config.user_id if config.transport == "stdio" else None,
            "plantuml_jar_path": config.plantuml_jar_path,
            "plantuml_jar_found": Path(config.plantuml_jar_path).is_file(),
            **plantuml_status(config),
            "java_binary": config.java_binary,
            "tool_count": len(build_registry()),
        }
        if config.transport == "http":
            payload["http"] = {
                "host": config.host,
                "port": config.port,
                "public_url": config.public_url,
                "introspect_url": config.introspect_url,
                "introspect_timeout_seconds": config.introspect_timeout_seconds,
                "session_ttl_seconds": config.session_ttl_seconds,
                "allowed_hosts": config.allowed_hosts,
                "json_response": config.json_response,
            }
        print(json.dumps(payload, indent=2))
        return 0

    if args.list_tools:
        print(json.dumps(describe_tools(build_registry()), indent=2))
        return 0

    try:
        if config.transport == "http":
            from .http import serve_http

            serve_http(config)
        else:
            asyncio.run(serve_stdio(config))
    except KeyboardInterrupt:  # pragma: no cover - interactive only
        return 130
    except ConfigError as exc:
        print(f"plantpad-mcp: configuration error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":  # pragma: no cover - module entrypoint
    raise SystemExit(main())
