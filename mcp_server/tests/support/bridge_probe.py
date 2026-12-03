"""Probe script: runs in a subprocess so ``app.config.settings`` is imported fresh.

Prints a JSON summary of what the MCP bridge resolved. Invoked by
``test_plantpad_bridge.py``; never imported by the test process itself, because
``backend/app/config.py`` builds a module-level settings object that cannot be
re-pointed at a second storage root.
"""

from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

from plantpad_mcp import plantpad
from plantpad_mcp.config import ServerConfig

storage_root = Path(sys.argv[1])
config = ServerConfig(storage_root=storage_root, render_output_dir=storage_root / "renders")

plantpad.ensure_storage_dirs(config)
settings = plantpad.backend_settings(config)

database = plantpad.import_backend("database", config)
database.init_db()

workspace = plantpad.import_backend("workspace", config)

with sqlite3.connect(storage_root / "auth.db") as conn:
    tables = sorted(row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'"))
    project_count = conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]

print(
    json.dumps(
        {
            "data_dir": str(settings.data_dir),
            "max_render_seconds": settings.max_render_seconds,
            "plantuml_jar_path": settings.plantuml_jar_path,
            "diagrams_root": str(workspace.diagrams_root(1)),
            "tables": tables,
            "project_count": project_count,
            "render_output_dir": str(config.render_output_dir),
        }
    )
)
