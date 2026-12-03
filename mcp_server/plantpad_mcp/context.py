"""The per-call context handed to every tool handler."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from .config import ServerConfig


@dataclass
class ToolContext:
    """Server-wide dependencies available to tool handlers.

    Handlers are plain functions ``(ctx, args) -> dict``; everything they need
    to reach PlantPad's storage comes from here, so tests can build a context
    around a temporary storage root without touching global state.
    """

    config: ServerConfig
    logger: logging.Logger

    @property
    def user(self) -> dict[str, Any]:
        """Actor record in the shape ``backend/app`` auth helpers expect.

        PlantPad authorises project access by user id, so MCP calls act as the
        configured user (``PLANTPAD_MCP_USER_ID``, default 1 = the install's
        admin/default user). The returned mapping is a copy; mutate freely.
        """
        return {
            "id": self.config.user_id,
            "email": self.config.user_email or f"mcp+{self.config.user_id}@localhost",
            "role": "admin",
            "via": "mcp",
        }
