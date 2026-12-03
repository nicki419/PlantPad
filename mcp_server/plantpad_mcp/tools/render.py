"""PlantUML rendering tool.

Implementation lands in the "PlantUML rendering MCP tool" task; the schema here
is the contract. Implemented handlers should wrap
``backend/app/renderer.py`` (same Java + PlantUML jar invocation as the live
preview) via ``plantpad_mcp.plantpad.import_backend("renderer", ctx.config)``,
then convert PNG with ``backend/app/export.py`` helpers if needed.
"""

from __future__ import annotations

from ..registry import ToolRegistry, ToolSpec
from ..schemas import RenderPlantumlInput, RenderPlantumlOutput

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


def register(registry: ToolRegistry) -> None:
    """Register the rendering tool group."""
    registry.register(
        ToolSpec(
            name="render_plantuml",
            title="Render PlantUML",
            description=RENDER_PLANTUML_DESCRIPTION,
            input_model=RenderPlantumlInput,
            output_model=RenderPlantumlOutput,
            implemented=False,
            idempotent=True,
            tags=("render",),
        )
    )
