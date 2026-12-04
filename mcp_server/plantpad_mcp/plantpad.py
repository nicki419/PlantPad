"""Bridge between the MCP server and PlantPad's existing backend package.

The MCP server deliberately reuses ``backend/app`` (the same SQLite schema,
workspace helpers, path guards and PlantUML renderer the web app uses) instead
of reimplementing storage. That only works if:

* ``backend/`` is importable as ``app``, and
* ``app.config.settings`` is created *after* the MCP configuration has been
  exported to the ``PLANTPAD_*`` environment variables.

Both happen here, in one place, so tool modules just call
:func:`import_backend` or :func:`backend_settings`.
"""

from __future__ import annotations

import importlib
import logging
import os
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

from .config import ConfigError, REPO_ROOT, ServerConfig, apply_environment

logger = logging.getLogger(__name__)


def backend_dir() -> Path:
    """Locate ``backend/`` (override with ``PLANTPAD_MCP_BACKEND_DIR``)."""
    candidates = []
    override = os.environ.get("PLANTPAD_MCP_BACKEND_DIR")
    if override:
        candidates.append(Path(override).expanduser())
    candidates.append(REPO_ROOT / "backend")
    for candidate in candidates:
        if (candidate / "app" / "config.py").is_file():
            return candidate.resolve()
    searched = ", ".join(str(path) for path in candidates)
    raise ConfigError(
        "Cannot find PlantPad's backend package. Looked for app/config.py in: "
        f"{searched}. Set PLANTPAD_MCP_BACKEND_DIR to the repository's backend folder."
    )


def ensure_backend_importable() -> Path:
    """Put ``backend/`` on ``sys.path`` so ``import app`` resolves."""
    path = backend_dir()
    entry = str(path)
    if entry not in sys.path:
        sys.path.insert(0, entry)
    return path


def backend_settings(config: ServerConfig) -> Any:
    """Return the FastAPI app's ``settings`` object, pointed at our storage root."""
    ensure_backend_importable()
    apply_environment(config)
    from app.config import settings  # noqa: PLC0415 - must follow apply_environment

    actual = Path(settings.data_dir).resolve(strict=False)
    if actual != config.storage_root:
        raise ConfigError(
            "backend/app/config.py was imported before the MCP configuration was applied "
            f"(data dir {actual} != storage root {config.storage_root}). "
            "Load the MCP config with plantpad_mcp.config.load_config() and call "
            "apply_environment() before importing anything from app.*."
        )
    return settings


def import_backend(module: str, config: ServerConfig) -> ModuleType:
    """Import ``app.<module>`` after configuring its environment."""
    backend_settings(config)
    return importlib.import_module(f"app.{module}")


def user_context(config: ServerConfig) -> dict[str, Any]:
    """Actor record for the configured PlantPad user (see :class:`ToolContext`)."""
    return {
        "id": config.user_id,
        "email": config.user_email or f"mcp+{config.user_id}@localhost",
        "role": "admin",
        "via": "mcp",
    }


def ensure_storage_dirs(config: ServerConfig) -> Path:
    """Create the storage root and render output directory if missing."""
    config.storage_root.mkdir(parents=True, exist_ok=True)
    config.render_output_dir.mkdir(parents=True, exist_ok=True)
    return config.storage_root


def ensure_database(config: ServerConfig, *, migrate_legacy: bool = False) -> None:
    """Create PlantPad's SQLite schema in the storage root (idempotent).

    Project tools need the ``projects`` table. The web app creates it on boot;
    a freshly pointed MCP server may not have a database yet, so callers run
    this before the first project query. ``init_db()`` only seeds a user when
    ``PLANTPAD_ADMIN_EMAIL`` is configured, which is the same behaviour as the
    web app.

    ``migrate_legacy`` stays off by default: the legacy migration creates the
    default user's 'My Diagrams' project, and a tool call (especially the
    read-only ``list_projects``) must not add projects as a side effect.
    """
    database = import_backend("database", config)
    database.init_db(migrate_legacy=migrate_legacy)
    logger.debug("Initialised PlantPad database at %s", config.database_path)


def plantuml_status(config: ServerConfig) -> dict[str, object]:
    """Registry summary for ``--check``; never raises and never creates a database."""
    status: dict[str, object] = {
        "plantuml_jar_dir": None,
        "plantuml_versions_registered": None,
        "plantuml_default_slug": None,
    }
    try:
        settings = backend_settings(config)
        status["plantuml_jar_dir"] = str(settings.plantuml_jar_dir)
        if not config.database_path.is_file():
            status["plantuml_versions_registered"] = 0
            return status
        database = import_backend("database", config)
        versions = import_backend("plantuml_versions", config)
        with database.get_db() as conn:
            status["plantuml_versions_registered"] = len(
                versions.list_versions(conn, include_disabled=True)
            )
            status["plantuml_default_slug"] = versions.get_global_default_slug(conn)
    except Exception as exc:  # noqa: BLE001 - the check must still print the rest
        logger.debug("PlantUML registry status unavailable: %s", exc)
    return status
