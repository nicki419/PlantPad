"""Tool groups.

Each module exposes ``register(registry)`` and owns one coherent group of
tools. ``register_all`` is the only place the entrypoint touches: adding a new
group means adding a module here, not editing the server.
"""

from __future__ import annotations

from ..registry import ToolRegistry
from . import files, projects, render

# Registration order is the order clients see in tools/list: projects first
# (you need a project id), then files, then rendering.
MODULES = (projects, files, render)


def register_all(registry: ToolRegistry) -> ToolRegistry:
    """Register every tool group on ``registry``."""
    for module in MODULES:
        module.register(registry)
    return registry
