"""Integration tests for the MCP PlantUML rendering tool."""

from __future__ import annotations

import asyncio
import base64
import os
import sqlite3
import subprocess
import tempfile
import zipfile
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest
from mcp import types

from plantpad_mcp import plantpad
from plantpad_mcp.config import ServerConfig
from plantpad_mcp.context import ToolContext
from plantpad_mcp.server import build_registry

SOURCE = "@startuml\nAlice -> Bob: hi\n@enduml\n"
INVALID_SOURCE = "@startuml\nAlice -> Bob: hi\nthis is not @@ valid\n@enduml\n"
SOURCE_PATH = "flows/login.puml"
OUTPUT_PATH = "renders/login.svg"


def render(context: ToolContext, **arguments: Any) -> dict[str, Any] | types.CallToolResult:
    return asyncio.run(build_registry().call("render_plantuml", arguments, context))


@pytest.fixture
def render_context(context: ToolContext) -> ToolContext:
    jar = Path(os.environ.get("PLANTPAD_TEST_PLANTUML_JAR", "/home/hermes/.hermes/tools/plantuml-1.2026.3.jar"))
    if not jar.is_file():
        pytest.skip(f"PlantUML test jar not found: {jar}")
    pytest.importorskip("fastapi")
    return ToolContext(
        context.config.with_overrides(plantuml_jar_path=str(jar.resolve())), context.logger
    )


def test_render_inline_svg(render_context: ToolContext) -> None:
    result = render(render_context, source=SOURCE)
    assert isinstance(result, dict), result
    assert result["ok"] is True
    data = result["data"]
    assert data["format"] == "svg"
    assert data["mime_type"] == "image/svg+xml"
    content = base64.b64decode(data["content_base64"], validate=True)
    assert b"<svg" in content
    assert data["byte_size"] == len(content)
    assert isinstance(data["width"], int) and data["width"] > 0
    assert isinstance(data["height"], int) and data["height"] > 0
    assert data["caption"]
    assert data["output_path"] is None


def _fake_jar(path: Path, *, latex: bool = False) -> Path:
    with zipfile.ZipFile(path, 'w') as archive:
        archive.writestr(
            'org/apache/batik/dom/GenericDOMImplementation.class' if latex else 'META-INF/MANIFEST.MF',
            b'x',
        )
    return path


def test_render_uses_requested_plantuml_version(
    context: ToolContext, backend: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    pytest.importorskip("fastapi")
    from app.config import settings

    jar_dir = tmp_path / "jars"
    jar_dir.mkdir()
    legacy = _fake_jar(jar_dir / "plantuml-pdf-1.2026.3.jar", latex=True)
    current = _fake_jar(jar_dir / "plantuml-1.2026.10.jar")
    monkeypatch.setattr(settings, "plantuml_jar_dir", jar_dir)
    backend.init_db()

    commands: list[list[str]] = []

    def fake_run(args: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        commands.append(args)
        Path(args[-1]).with_suffix(".svg").write_text(
            '<svg width="10" height="10"/>', encoding="utf-8",
        )
        return subprocess.CompletedProcess(args, 0, stdout="", stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)

    result = render(context, source=SOURCE, plantuml_version="1.2026.10")
    assert isinstance(result, dict), result
    assert result["ok"] is True
    assert commands[0][3] == str(current)

    result = render(context, source=SOURCE, plantuml_version="1.2026.3-pdf")
    assert isinstance(result, dict), result
    assert result["ok"] is True
    assert commands[1][3] == str(legacy)


def test_render_rejects_unknown_plantuml_version(context: ToolContext, backend: Any) -> None:
    pytest.importorskip("fastapi")
    error = _error(render(context, source=SOURCE, plantuml_version="9.9"))
    assert error["code"] == "validation_failed"
    assert error["message"] == "Unknown PlantUML version"


@pytest.fixture
def project(config: ServerConfig) -> tuple[int, Path]:
    pytest.importorskip("fastapi")
    config.storage_root.mkdir(parents=True, exist_ok=True)
    plantpad.ensure_database(config)
    with closing(sqlite3.connect(config.database_path)) as db:
        db.execute(
            "INSERT OR IGNORE INTO users (id, email, created_at) VALUES (1, ?, CURRENT_TIMESTAMP)",
            ("render-test@localhost",),
        )
        cursor = db.execute(
            "INSERT INTO projects (name, owner_id, created_at) VALUES (?, 1, CURRENT_TIMESTAMP)",
            ("Render test",),
        )
        project_id = cursor.lastrowid
        db.commit()
    assert project_id is not None
    root = config.projects_dir / str(project_id) / "diagrams"
    source = root / SOURCE_PATH
    source.parent.mkdir(parents=True)
    source.write_text(SOURCE, encoding="utf-8")
    return project_id, root


def _error(result: dict[str, Any] | types.CallToolResult) -> dict[str, Any]:
    assert isinstance(result, types.CallToolResult), result
    assert result.isError is True
    assert result.structuredContent is not None
    return result.structuredContent["error"]


def _render_temp_dirs() -> set[Path]:
    return {
        entry for entry in Path(tempfile.gettempdir()).iterdir()
        if entry.name.startswith(("plantpad-render-", "plantpad-export-"))
    }


def test_render_inline_png(render_context: ToolContext) -> None:
    before = _render_temp_dirs()
    result = render(render_context, source=SOURCE, format="png")
    assert isinstance(result, dict), result
    assert result["ok"] is True
    data = result["data"]
    assert data["format"] == "png"
    assert data["mime_type"] == "image/png"
    content = base64.b64decode(data["content_base64"], validate=True)
    assert content.startswith(b"\x89PNG\r\n\x1a\n")
    assert data["width"] == int.from_bytes(content[16:20], "big") > 0
    assert data["height"] == int.from_bytes(content[20:24], "big") > 0
    assert data["byte_size"] == len(content)
    assert not (_render_temp_dirs() - before)


def test_render_project_file(render_context: ToolContext, project: tuple[int, Path]) -> None:
    project_id, _ = project
    result = render(render_context, path=SOURCE_PATH, project_id=project_id)
    assert isinstance(result, dict), result
    assert result["ok"] is True
    assert SOURCE_PATH in result["data"]["caption"]


def test_render_writes_project_output(render_context: ToolContext, project: tuple[int, Path]) -> None:
    project_id, root = project
    before = _render_temp_dirs()
    result = render(render_context, source=SOURCE, output_path=OUTPUT_PATH, project_id=project_id)
    assert isinstance(result, dict), result
    assert result["ok"] is True
    data = result["data"]
    assert data["output_path"] == OUTPUT_PATH
    assert data["content_base64"] is None
    assert f"Written to {OUTPUT_PATH}." in data["caption"]
    assert (root / OUTPUT_PATH).read_bytes().startswith((b"<svg", b"<?xml"))
    assert {path.relative_to(root).as_posix() for path in root.rglob("*") if path.is_file()} == {
        SOURCE_PATH, OUTPUT_PATH,
    }
    assert not (_render_temp_dirs() - before)


@pytest.mark.parametrize("format", ["svg", "png"])
def test_render_reports_syntax_error(render_context: ToolContext, format: str) -> None:
    error = _error(render(render_context, source=INVALID_SOURCE, format=format))
    assert error["code"] == "plantuml_syntax_error"
    assert error["details"]["line"] == 3


def test_render_rejects_source_over_byte_limit(context: ToolContext) -> None:
    small_context = ToolContext(context.config.with_overrides(max_source_bytes=10), context.logger)
    source = "é" * 6
    error = _error(render(small_context, source=source))
    assert error["code"] == "validation_failed"
    assert error["details"] == {"field": "source", "size_bytes": 12, "max_bytes": 10}


def test_render_rejects_escaping_source_path(context: ToolContext, project: tuple[int, Path]) -> None:
    project_id, _ = project
    error = _error(render(context, path="../evil.puml", project_id=project_id))
    assert error["code"] in {"invalid_arguments", "not_found"}


def test_render_rejects_non_plantuml_source_path(context: ToolContext, project: tuple[int, Path]) -> None:
    project_id, root = project
    (root / "notes.md").write_text("# Notes\n", encoding="utf-8")
    error = _error(render(context, path="notes.md", project_id=project_id))
    assert error["code"] == "invalid_arguments"
    assert error["details"]["field"] == "path"


def test_render_rejects_mismatched_output_suffix(context: ToolContext, project: tuple[int, Path]) -> None:
    project_id, root = project
    error = _error(render(context, source=SOURCE, output_path="renders/login.png", project_id=project_id))
    assert error["code"] == "validation_failed"
    assert not (root / "renders").exists()


@pytest.mark.parametrize("format", ["svg", "png"])
def test_render_timeout_restores_backend_settings(
    context: ToolContext, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, format: str,
) -> None:
    pytest.importorskip("fastapi")
    if format == "png":
        pytest.importorskip("cairosvg")
    jar = tmp_path / "test-render.jar"
    jar.write_bytes(b"")
    config = context.config.with_overrides(
        max_source_bytes=100, plantuml_jar_path=str(jar), java_binary="test-java"
    )
    settings = plantpad.backend_settings(config)
    names = ("max_render_seconds", "max_source_bytes", "plantuml_jar_path", "java_binary")
    original = tuple(getattr(settings, name) for name in names)

    def timeout(command: list[str], *, timeout: int, **kwargs: Any) -> None:
        assert timeout == 2
        assert tuple(getattr(settings, name) for name in names) == (2, 100, str(jar), "test-java")
        raise subprocess.TimeoutExpired(command, timeout)

    monkeypatch.setattr(subprocess, "run", timeout)
    error = _error(render(ToolContext(config, context.logger), source=SOURCE, format=format, timeout_seconds=1.1))
    assert error["code"] == "timeout"
    assert error["retryable"] is True
    assert tuple(getattr(settings, name) for name in names) == original
