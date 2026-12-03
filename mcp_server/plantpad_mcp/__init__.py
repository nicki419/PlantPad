"""PlantPad MCP server package.

The server exposes PlantPad's project, file/folder and PlantUML rendering
operations as Model Context Protocol tools over stdio.

Layout:
    config.py    environment-driven server configuration
    errors.py    structured tool errors + MCP error results
    registry.py  tool registry (schemas, validation, dispatch)
    plantpad.py  bridge to plantpad's backend package (storage + renderer)
    server.py    MCP server assembly and stdio runner
    tools/       one module per tool group; handlers are registered here
"""

__all__ = ["__version__"]

__version__ = "0.1.0"
