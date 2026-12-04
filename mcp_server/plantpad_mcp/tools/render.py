"""Render PlantUML diagrams through the backend preview and export pipelines."""

from __future__ import annotations

import base64
import math
import struct
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from typing import TYPE_CHECKING

from .. import plantpad
from ..context import ToolContext
from ..errors import ToolError
from ..registry import ToolRegistry, ToolSpec
from ..schemas import RenderPlantumlInput, RenderPlantumlOutput

if TYPE_CHECKING:
    from app.models import RenderResponse

RENDER_PLANTUML_DESCRIPTION = """\
Render PlantUML source to SVG (default) or PNG, using the same rendering
pipeline as the PlantPad editor preview.

Provide exactly one source: `source` for inline PlantUML text, or `path` for a
project-relative .puml file (which also requires `project_id`). By default the
image is returned inline as base64 with its MIME type and dimensions; pass
`output_path` (project-relative) to write it into the project instead, which is
the better choice for large diagrams. Renders are bounded by a configurable
timeout and a source-size limit. Invalid diagrams fail with error code
`plantuml_syntax_error` and the offending line number in `details.line`.
"""


@contextmanager
def _render_settings(ctx: ToolContext, timeout_seconds: float | None) -> Iterator[None]:
    config = ctx.config
    settings = plantpad.backend_settings(config)
    overrides = {
        "max_render_seconds": max(1, math.ceil(timeout_seconds or config.render_timeout_seconds)),
        "max_source_bytes": config.max_source_bytes,
        "plantuml_jar_path": config.plantuml_jar_path,
        "java_binary": config.java_binary,
    }
    previous = {name: getattr(settings, name) for name in overrides}
    try:
        for name, value in overrides.items():
            setattr(settings, name, value)
        yield
    finally:
        for name, value in previous.items():
            setattr(settings, name, value)


def _svg_content(response: RenderResponse) -> bytes:
    if response.ok and response.svg:
        return response.svg.encode("utf-8")

    message = response.error or "PlantUML did not produce an SVG."
    details: dict[str, str | int | None] = {"plantuml": response.details}
    if "timed out" in message.lower():
        raise ToolError("timeout", message, details, retryable=True)
    if response.line is not None or "syntax" in message.lower():
        if response.line is not None:
            details["line"] = response.line
        raise ToolError("plantuml_syntax_error", message, details)
    raise ToolError("render_failed", message, {"error": response.error, **details})


def _render_png(ctx: ToolContext, source: str, filename: str, jar_path: str) -> bytes:
    # Keep FastAPI optional for tool discovery and schema-only usage.
    from fastapi import HTTPException

    exporter = plantpad.import_backend("export", ctx.config)
    models = plantpad.import_backend("models", ctx.config)
    request = models.ExportRequest(source=source, filename=PurePosixPath(filename).stem)
    try:
        return exporter.export_diagram(request, "png", jar_path=jar_path).content
    except HTTPException as exc:
        detail: object = exc.detail
        error = detail.get("error") if isinstance(detail, dict) else detail
        message = error if isinstance(error, str) and error else "PlantUML export failed."
        if exc.status_code == 504:
            raise ToolError("timeout", message, retryable=True) from exc
        if exc.status_code == 422 and isinstance(detail, dict) and "line" in detail:
            raise ToolError(
                "plantuml_syntax_error", message, {"line": detail["line"], "plantuml": detail.get("details")}
            ) from exc
        if exc.status_code == 413:
            raise ToolError("validation_failed", message, {"field": "source"}) from exc
        raise ToolError("render_failed", message, {"plantuml": detail}) from exc


def _resolve_jar(ctx: ToolContext, project_id: int | None, slug: str | None):
    from fastapi import HTTPException

    versions = plantpad.import_backend("plantuml_versions", ctx.config)
    try:
        return versions.resolve_plantuml_jar(project_id, slug)
    except HTTPException as exc:
        raise ToolError(
            "validation_failed" if exc.status_code == 422 else "render_failed",
            str(exc.detail),
            {"plantuml_version": slug, "http_status": exc.status_code},
        ) from exc


def _render_plantuml(ctx: ToolContext, args: RenderPlantumlInput) -> RenderPlantumlOutput:
    config = ctx.config
    source = args.source
    filename = "diagram.puml"
    origin = "source"
    output: Path | None = None
    output_path: str | None = None
    if args.path is not None or args.output_path is not None:
        project_id = args.project_id
        assert project_id is not None  # Required for either path by the input model.
        plantpad.ensure_database(config)
        projects = plantpad.import_backend("projects", config)
        projects.require_project_access(project_id, ctx.user, "viewer")
        workspace = plantpad.import_backend("workspace", config)
        if args.path is not None:
            source_path = PurePosixPath(args.path)
            if source_path.suffix.lower() not in {".puml", ".plantuml"}:
                raise ToolError(
                    "invalid_arguments",
                    "'path' must point to a .puml or .plantuml file.",
                    {"field": "path", "path": args.path},
                )
            source = workspace.read_file(args.path, project_id)
            filename = source_path.name
            origin = args.path
        if args.output_path is not None:
            root = workspace.diagrams_root(project_id).resolve()
            security = plantpad.import_backend("security", config)
            output = security.resolve_workspace_file(root, args.output_path, require_allowed_extension=False)
            suffix = f".{args.format}"
            if PurePosixPath(args.output_path).suffix.lower() != suffix or output.suffix.lower() != suffix:
                raise ToolError(
                    "validation_failed",
                    f"Output path must have a {suffix} extension for {args.format.upper()} renders.",
                    {"field": "output_path", "expected_suffix": suffix},
                )
            output_path = output.relative_to(root).as_posix()

    assert source is not None  # The input model requires a source or a path.
    size_bytes = len(source.encode("utf-8"))
    if size_bytes > config.max_source_bytes:
        raise ToolError(
            "validation_failed",
            "PlantUML source exceeds the configured maximum size.",
            {"field": "source", "size_bytes": size_bytes, "max_bytes": config.max_source_bytes},
        )

    plantpad.ensure_database(config)
    with _render_settings(ctx, args.timeout_seconds):
        resolution = _resolve_jar(ctx, args.project_id, args.plantuml_version)
        jar_path = resolution.path
        warnings = list(resolution.warnings)
        if args.format == "svg":
            renderer = plantpad.import_backend("renderer", config)
            response = renderer.render_svg(source, filename=filename, jar_path=jar_path)
            content = _svg_content(response)
            width, height = response.width, response.height
            render_ms = response.render_ms
            warnings = [*warnings, *(response.warnings or [])]
            mime_type = "image/svg+xml"
        else:
            start = time.perf_counter()
            content = _render_png(ctx, source, filename, jar_path)
            render_ms = int((time.perf_counter() - start) * 1000)
            if len(content) < 24 or content[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
                raise ToolError("render_failed", "PlantUML export did not produce a valid PNG header.")
            width, height = struct.unpack(">II", content[16:24])
            mime_type = "image/png"

    dimensions = f"{width}x{height}, " if width is not None and height is not None else ""
    caption = f"Rendered {args.format.upper()} diagram ({dimensions}{len(content) / 1024:.1f} KB) from {origin}."
    content_base64 = None
    if output is not None:
        try:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(content)
        except OSError as exc:
            raise ToolError(
                "render_failed", f"Could not write rendered diagram to {output_path}.",
                {"field": "output_path", "reason": exc.strerror},
            ) from exc
        caption += f" Written to {output_path}."
    else:
        content_base64 = base64.b64encode(content).decode("ascii")

    return RenderPlantumlOutput(
        format=args.format,
        mime_type=mime_type,
        width=width,
        height=height,
        byte_size=len(content),
        render_ms=render_ms,
        content_base64=content_base64,
        output_path=output_path,
        warnings=warnings,
        caption=caption,
    )


def register(registry: ToolRegistry) -> None:
    """Register the rendering tool group."""
    registry.register(
        ToolSpec(
            name="render_plantuml",
            title="Render PlantUML",
            description=RENDER_PLANTUML_DESCRIPTION,
            input_model=RenderPlantumlInput,
            output_model=RenderPlantumlOutput,
            handler=_render_plantuml,
            implemented=True,
            idempotent=True,
            tags=("render",),
        )
    )
