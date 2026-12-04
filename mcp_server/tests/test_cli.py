"""CLI behaviour: --check, --list-tools, and config-error handling."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

MCP_ROOT = Path(__file__).resolve().parents[1]


def _env(**extra: str) -> dict[str, str]:
    env = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": os.environ.get("HOME", ""),
        "PYTHONPATH": str(MCP_ROOT),
        "PYTHONUNBUFFERED": "1",
    }
    env.update(extra)
    return env


def run_cli(*args: str, env: dict[str, str] | None = None, timeout: int = 90) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "plantpad_mcp", *args],
        cwd=str(MCP_ROOT),
        env=env or _env(),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def test_check_prints_effective_config(tmp_path: Path):
    root = tmp_path / "store"
    result = run_cli("--check", "--storage-root", str(root))
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    assert payload["server"] == "plantpad"
    assert payload["transport"] == "stdio"
    assert payload["storage_root"] == str(root.resolve())
    assert payload["render_output_dir"] == str(root.resolve() / "renders")
    assert payload["tool_count"] == 11
    assert payload["plantuml_jar_path"].endswith(".jar")
    assert payload["plantuml_jar_found"] is Path(payload["plantuml_jar_path"]).is_file()
    assert payload["java_binary"]
    assert "Traceback" not in result.stderr


def test_list_tools_emits_a_complete_catalogue(tmp_path: Path):
    result = run_cli("--list-tools", "--storage-root", str(tmp_path))
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    tools = payload["tools"]
    assert len(tools) == 11
    assert [tool["name"] for tool in tools] == [
        "list_projects",
        "create_project",
        "delete_project",
        "list_files",
        "read_file",
        "create_file",
        "rename_file",
        "delete_file",
        "create_folder",
        "delete_folder",
        "render_plantuml",
    ]
    for tool in tools:
        assert tool["description"]
        assert tool["inputSchema"]["type"] == "object"
        assert tool["outputSchema"]["properties"]["data"]
    assert "envelope" in payload["instructions"]


def test_cli_overrides_beat_environment(tmp_path: Path):
    env = _env(PLANTPAD_MCP_STORAGE_ROOT=str(tmp_path / "env-root"))
    result = run_cli("--check", "--storage-root", str(tmp_path / "cli-root"), env=env)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout)["storage_root"] == str((tmp_path / "cli-root").resolve())


def test_invalid_environment_fails_without_polluting_stdout():
    result = run_cli("--check", env=_env(PLANTPAD_MCP_LOG_LEVEL="LOUD"))
    assert result.returncode == 2
    assert result.stdout == ""
    assert "PLANTPAD_MCP_LOG_LEVEL" in result.stderr
    assert "Traceback" not in result.stderr


def test_unknown_transport_is_rejected():
    result = run_cli("--transport", "unknown")
    assert result.returncode == 2
    assert "invalid choice" in result.stderr.lower()


def test_http_check_requires_introspection_url():
    result = run_cli("--transport", "http", "--check")
    assert result.returncode == 2
    assert result.stdout == ""
    assert "PLANTPAD_MCP_INTROSPECT_URL" in result.stderr


def test_http_check_prints_effective_config(tmp_path: Path):
    env = _env(PLANTPAD_MCP_INTROSPECT_URL="http://plantpad:3000/api/auth/session")
    result = run_cli("--transport", "http", "--check", "--storage-root", str(tmp_path), env=env)
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    assert payload["transport"] == "http"
    assert payload["user_id"] is None
    assert payload["http"] == {
        "host": "0.0.0.0",
        "port": 3100,
        "public_url": None,
        "introspect_url": env["PLANTPAD_MCP_INTROSPECT_URL"],
        "introspect_timeout_seconds": 5.0,
        "session_ttl_seconds": 14400,
        "allowed_hosts": [],
        "json_response": True,
    }


def test_http_check_honours_environment_and_cli_overrides(tmp_path: Path):
    env = _env(
        PLANTPAD_MCP_TRANSPORT="http",
        PLANTPAD_MCP_INTROSPECT_URL="http://plantpad:3000/api/auth/session",
        PLANTPAD_MCP_STORAGE_ROOT=str(tmp_path),
        PLANTPAD_MCP_HOST="0.0.0.0",
        PLANTPAD_MCP_PORT="3100",
    )
    result = run_cli("--check", "--host", "127.0.0.1", "--port", "3200", env=env)
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    assert payload["transport"] == "http"
    assert payload["http"]["host"] == "127.0.0.1"
    assert payload["http"]["port"] == 3200


def test_cli_stdio_override_does_not_require_http_configuration(tmp_path: Path):
    env = _env(PLANTPAD_MCP_TRANSPORT="http", PLANTPAD_MCP_STORAGE_ROOT=str(tmp_path))
    result = run_cli("--check", "--transport", "stdio", env=env)
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    assert payload["transport"] == "stdio"
    assert payload["user_id"] == 1
    assert "http" not in payload


def test_cli_rejects_out_of_range_port():
    result = run_cli("--check", "--port", "65536")
    assert result.returncode == 2
    assert result.stdout == ""
    assert "--port" in result.stderr


def test_help_works_with_incomplete_http_environment():
    result = run_cli("--help", env=_env(PLANTPAD_MCP_TRANSPORT="http"))
    assert result.returncode == 0, result.stderr
    assert "{stdio,http}" in result.stdout
