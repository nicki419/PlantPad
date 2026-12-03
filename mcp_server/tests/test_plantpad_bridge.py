"""The bridge that makes the MCP server reuse PlantPad's real storage code."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from plantpad_mcp import plantpad
from plantpad_mcp.config import ConfigError, REPO_ROOT, ServerConfig

pytest.importorskip("fastapi", reason="the bridge imports backend/app, which needs the backend requirements")

MCP_ROOT = Path(__file__).resolve().parents[1]
PROBE = Path(__file__).resolve().parent / "support" / "bridge_probe.py"


def test_backend_dir_is_the_repository_backend():
    assert plantpad.backend_dir() == (REPO_ROOT / "backend").resolve()


def test_backend_dir_override(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    fake = tmp_path / "backend"
    (fake / "app").mkdir(parents=True)
    (fake / "app" / "config.py").write_text("", encoding="utf-8")
    monkeypatch.setenv("PLANTPAD_MCP_BACKEND_DIR", str(fake))
    assert plantpad.backend_dir() == fake.resolve()


def test_missing_backend_dir_raises_a_config_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("PLANTPAD_MCP_BACKEND_DIR", str(tmp_path / "nowhere"))
    monkeypatch.setattr(plantpad, "REPO_ROOT", tmp_path / "also-nowhere")
    with pytest.raises(ConfigError) as excinfo:
        plantpad.backend_dir()
    assert "PLANTPAD_MCP_BACKEND_DIR" in str(excinfo.value)


def test_user_context_matches_the_configured_user(tmp_path: Path):
    config = ServerConfig(storage_root=tmp_path, render_output_dir=tmp_path / "renders")
    user = plantpad.user_context(config)
    assert user["id"] == 1
    assert user["via"] == "mcp"
    assert user["email"].startswith("mcp+1@")

    named = ServerConfig(
        storage_root=tmp_path,
        render_output_dir=tmp_path / "renders",
        user_id=4,
        user_email="nick@example.com",
    )
    assert plantpad.user_context(named)["email"] == "nick@example.com"


def test_storage_dirs_are_created(tmp_path: Path):
    config = ServerConfig(storage_root=tmp_path / "data", render_output_dir=tmp_path / "renders")
    plantpad.ensure_storage_dirs(config)
    assert (tmp_path / "data").is_dir()
    assert (tmp_path / "renders").is_dir()


def test_backend_settings_follow_the_mcp_storage_root(tmp_path: Path):
    """Run in a subprocess: app.config.settings is a process-wide singleton."""
    storage_root = tmp_path / "plantpad-data"
    env = {**os.environ, "PYTHONPATH": str(MCP_ROOT)}
    for name in list(env):
        if name.startswith("PLANTPAD_"):
            env.pop(name)

    result = subprocess.run(
        [sys.executable, str(PROBE), str(storage_root)],
        cwd=str(MCP_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)

    assert payload["data_dir"] == str(storage_root.resolve())
    assert payload["diagrams_root"] == str(storage_root.resolve() / "projects" / "1" / "diagrams")
    assert payload["max_render_seconds"] == 30
    assert payload["plantuml_jar_path"] == "/opt/plantuml/plantuml.jar"
    assert payload["render_output_dir"] == str(storage_root.resolve() / "renders")
    # The schema the project tools will query exists in the temp root.
    assert {"projects", "project_members", "users", "user_emails", "styles"} <= set(payload["tables"])
    assert payload["project_count"] == 0
