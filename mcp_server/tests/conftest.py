"""Shared fixtures for the MCP server test suite.

Tests run against temporary storage roots only; nothing here may touch
PlantPad's real ``data/`` directory.
"""

from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

import pytest

MCP_ROOT = Path(__file__).resolve().parents[1]
if str(MCP_ROOT) not in sys.path:
    sys.path.insert(0, str(MCP_ROOT))

from plantpad_mcp import plantpad  # noqa: E402
from plantpad_mcp.config import ServerConfig  # noqa: E402
from plantpad_mcp.context import ToolContext  # noqa: E402


@pytest.fixture
def config(tmp_path: Path) -> ServerConfig:
    root = tmp_path / "plantpad-data"
    return ServerConfig(storage_root=root, render_output_dir=root / "renders")


@pytest.fixture(autouse=True)
def restore_plantpad_env(monkeypatch: pytest.MonkeyPatch):
    """Undo ``apply_environment()``'s ``os.environ`` writes after each test.

    The bridge exports ``PLANTPAD_*`` variables process-wide; without this,
    one test's temporary storage root or renderer settings would leak into the
    next test and into any subprocess it spawns.
    """
    snapshot = {key: value for key, value in os.environ.items() if key.startswith("PLANTPAD_")}
    yield
    for key in [key for key in os.environ if key.startswith("PLANTPAD_")]:
        monkeypatch.delenv(key, raising=False)
    for key, value in snapshot.items():
        monkeypatch.setenv(key, value)


@pytest.fixture(autouse=True)
def isolate_backend_settings(config: ServerConfig, monkeypatch: pytest.MonkeyPatch) -> None:
    backend = str(MCP_ROOT.parent / "backend")
    if backend not in sys.path:
        monkeypatch.syspath_prepend(backend)
    try:
        from app.config import settings
    except ImportError:
        return  # Scaffold-only tests can run without the backend dependencies.

    monkeypatch.setattr(settings, "data_dir", config.storage_root)
    monkeypatch.setattr(settings, "plantuml_jar_path", config.plantuml_jar_path)
    monkeypatch.setattr(settings, "java_binary", config.java_binary)


@pytest.fixture
def context(config: ServerConfig) -> ToolContext:
    return ToolContext(config=config, logger=logging.getLogger("plantpad_mcp.tests"))


@pytest.fixture
def backend(config: ServerConfig, monkeypatch: pytest.MonkeyPatch):
    """Give a test a real PlantPad database inside its temporary storage root.

    ``app.config.settings`` is a process-wide singleton created on first import,
    so it is re-pointed at this test's root rather than re-imported (the same
    pattern the backend's own tests use). The database schema is created without
    the web app's 'My Diagrams' legacy migration, and user 1 — the default MCP
    actor — is seeded so project writes satisfy the ``owner_id`` foreign key.

    Returns the ``app.database`` module so tests can inspect and adjust rows.
    """
    pytest.importorskip("fastapi", reason="the project handlers import backend/app")
    plantpad.ensure_backend_importable()
    from app.config import settings as backend_settings  # noqa: PLC0415 - after sys.path

    monkeypatch.setattr(backend_settings, "data_dir", config.storage_root)
    # Hermetic jar registry: never seed from a host/image jar that happens to sit
    # at the default path. Tests that exercise version selection point
    # plantuml_jar_dir at their own directory and call init_db() themselves.
    empty_jar_dir = config.storage_root / "plantuml-jars"
    empty_jar_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(backend_settings, "plantuml_jar_dir", empty_jar_dir)
    monkeypatch.setattr(
        backend_settings, "plantuml_jar_path", str(config.storage_root / "missing-plantuml.jar"),
    )

    plantpad.ensure_database(config)
    database = plantpad.import_backend("database", config)
    with database.get_db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO users (id, email, display_name, role, created_at)"
            " VALUES (?, ?, ?, ?, ?)",
            (config.user_id, f"mcp+{config.user_id}@localhost", "MCP", "admin", "2026-01-01T00:00:00+00:00"),
        )
    return database
