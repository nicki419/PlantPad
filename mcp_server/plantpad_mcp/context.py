"""The per-call context handed to every tool handler."""

from __future__ import annotations

import logging
from dataclasses import dataclass, replace
from typing import Any

from .config import ServerConfig


@dataclass
class ToolContext:
    """Dependencies and acting identity available to tool handlers.

    Handlers are plain functions ``(ctx, args) -> dict``; everything they need
    to reach PlantPad's storage comes from here, so tests can build a context
    around a temporary storage root without touching global state.
    """

    config: ServerConfig
    logger: logging.Logger
    _user: dict[str, Any] | None = None

    def for_user(self, user: dict[str, Any]) -> ToolContext:
        return replace(self, _user=dict(user))

    @property
    def user(self) -> dict[str, Any]:
        """Actor record for backend ACLs; stdio uses the configured identity."""
        if self._user is not None:
            return dict(self._user)
        return {
            "id": self.config.user_id,
            "email": self.config.user_email or f"mcp+{self.config.user_id}@localhost",
            "role": "admin",
            "via": "mcp",
        }
