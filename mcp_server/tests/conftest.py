"""Shared fixtures for the MCP server test suite.

Tests run against temporary storage roots only; nothing here may touch
PlantPad's real ``data/`` directory.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path

import pytest

MCP_ROOT = Path(__file__).resolve().parents[1]
if str(MCP_ROOT) not in sys.path:
    sys.path.insert(0, str(MCP_ROOT))

from plantpad_mcp.config import ServerConfig  # noqa: E402
from plantpad_mcp.context import ToolContext  # noqa: E402


@pytest.fixture
def config(tmp_path: Path) -> ServerConfig:
    root = tmp_path / "plantpad-data"
    return ServerConfig(storage_root=root, render_output_dir=root / "renders")


@pytest.fixture
def context(config: ServerConfig) -> ToolContext:
    return ToolContext(config=config, logger=logging.getLogger("plantpad_mcp.tests"))
