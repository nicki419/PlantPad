"""Configuration parsing and environment bridging."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from plantpad_mcp.config import (
    DEFAULT_MAX_SOURCE_BYTES,
    REPO_ROOT,
    ConfigError,
    ServerConfig,
    apply_environment,
    load_config,
)


def test_defaults_are_repo_local():
    config = load_config({})
    assert config.storage_root == (REPO_ROOT / "data").resolve(strict=False)
    assert config.render_output_dir == config.storage_root / "renders"
    assert config.log_level == "INFO"
    assert config.render_timeout_seconds == 30.0
    assert config.max_source_bytes == DEFAULT_MAX_SOURCE_BYTES
    assert config.user_id == 1
    assert config.transport == "stdio"


def test_http_environment(tmp_path: Path):
    config = load_config({
        "PLANTPAD_MCP_TRANSPORT": "HtTp",
        "PLANTPAD_MCP_HOST": "0.0.0.0",
        "PLANTPAD_MCP_PORT": "3100",
        "PLANTPAD_MCP_PUBLIC_URL": "https://plantpad-mcp.dreamsasi.de",
        "PLANTPAD_MCP_INTROSPECT_URL": "http://plantpad:3000/api/auth/session",
        "PLANTPAD_MCP_INTROSPECT_TIMEOUT_SECONDS": "2.5",
        "PLANTPAD_MCP_SESSION_TTL_SECONDS": "14400",
        "PLANTPAD_MCP_ALLOWED_HOSTS": "plantpad-mcp.dreamsasi.de, plantpad-mcp:3100,, 127.0.0.1:3100, ",
        "PLANTPAD_MCP_JSON_RESPONSE": "oFf",
        "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path),
        "PLANTPAD_MCP_RENDER_OUTPUT_DIR": str(tmp_path / "renders"),
    })
    assert config == ServerConfig(
        storage_root=tmp_path,
        render_output_dir=tmp_path / "renders",
        transport="http",
        host="0.0.0.0",
        port=3100,
        public_url="https://plantpad-mcp.dreamsasi.de",
        introspect_url="http://plantpad:3000/api/auth/session",
        introspect_timeout_seconds=2.5,
        session_ttl_seconds=14400,
        allowed_hosts=("plantpad-mcp.dreamsasi.de", "plantpad-mcp:3100", "127.0.0.1:3100"),
        json_response=False,
    )


@pytest.mark.parametrize(("suffix", "value"), [
    ("TRANSPORT", "sse"),
    ("PORT", "abc"),
    ("PORT", "0"),
    ("PORT", "65536"),
    ("PUBLIC_URL", "ftp://mcp.example"),
    ("INTROSPECT_URL", "plantpad:3000"),
    ("INTROSPECT_TIMEOUT_SECONDS", "0.09"),
    ("INTROSPECT_TIMEOUT_SECONDS", "nan"),
    ("SESSION_TTL_SECONDS", "0"),
    ("JSON_RESPONSE", "sometimes"),
])
def test_invalid_http_settings(suffix: str, value: str):
    variable = f"PLANTPAD_MCP_{suffix}"
    with pytest.raises(ConfigError, match=variable) as error:
        load_config({variable: value})
    if suffix == "TRANSPORT":
        assert "stdio" in str(error.value) and "http" in str(error.value)


@pytest.mark.parametrize(("value", "expected"), [
    ("1", True), ("0", False), ("true", True), ("False", False),
    ("yes", True), ("no", False), ("on", True), ("off", False),
])
def test_json_response_bool_values(value: str, expected: bool):
    assert load_config({"PLANTPAD_MCP_JSON_RESPONSE": value}).json_response is expected


def test_http_requires_introspection_url():
    with pytest.raises(ConfigError) as error:
        load_config({"PLANTPAD_MCP_TRANSPORT": "http"})
    assert str(error.value) == "PLANTPAD_MCP_INTROSPECT_URL is required when PLANTPAD_MCP_TRANSPORT=http"


def test_storage_root_env_vars(tmp_path: Path):
    assert load_config({"PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path)}).storage_root == tmp_path.resolve()

    # The web app's variable is honoured when the MCP-specific one is absent...
    fallback = load_config({"PLANTPAD_DATA_DIR": str(tmp_path / "from-data-dir")})
    assert fallback.storage_root == (tmp_path / "from-data-dir").resolve()

    # ...and the MCP-specific one wins when both are set.
    both = load_config(
        {
            "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path / "mcp"),
            "PLANTPAD_DATA_DIR": str(tmp_path / "web"),
        }
    )
    assert both.storage_root == (tmp_path / "mcp").resolve()


def test_render_output_dir_defaults_below_storage_root(tmp_path: Path):
    config = load_config({"PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path)})
    assert config.render_output_dir == tmp_path.resolve() / "renders"

    explicit = load_config(
        {
            "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path),
            "PLANTPAD_MCP_RENDER_OUTPUT_DIR": str(tmp_path / "out"),
        }
    )
    assert explicit.render_output_dir == (tmp_path / "out").resolve()


def test_numeric_and_runtime_settings(tmp_path: Path):
    config = load_config(
        {
            "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path),
            "PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS": "45.5",
            "PLANTPAD_MCP_MAX_SOURCE_BYTES": "2048",
            "PLANTPAD_MCP_USER_ID": "7",
            "PLANTPAD_MCP_USER_EMAIL": " mcp@example.com ",
            "PLANTPAD_JAVA_BINARY": "/opt/java/bin/java",
            "PLANTPAD_PLANTUML_JAR_PATH": "/opt/plantuml/plantuml.jar",
        }
    )
    assert config.render_timeout_seconds == 45.5
    assert config.max_source_bytes == 2048
    assert config.user_id == 7
    assert config.user_email == "mcp@example.com"
    assert config.java_binary == "/opt/java/bin/java"
    assert config.plantuml_jar_path == "/opt/plantuml/plantuml.jar"


@pytest.mark.parametrize(
    ("env", "variable"),
    [
        ({"PLANTPAD_MCP_LOG_LEVEL": "LOUD"}, "PLANTPAD_MCP_LOG_LEVEL"),
        ({"PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS": "soon"}, "PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS"),
        ({"PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS": "0"}, "PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS"),
        ({"PLANTPAD_MCP_MAX_SOURCE_BYTES": "lots"}, "PLANTPAD_MCP_MAX_SOURCE_BYTES"),
        ({"PLANTPAD_MCP_MAX_SOURCE_BYTES": "0"}, "PLANTPAD_MCP_MAX_SOURCE_BYTES"),
        ({"PLANTPAD_MCP_USER_ID": "0"}, "PLANTPAD_MCP_USER_ID"),
    ],
)
def test_invalid_values_name_the_variable(env: dict[str, str], variable: str):
    with pytest.raises(ConfigError) as excinfo:
        load_config(env)
    assert variable in str(excinfo.value)


def test_log_level_is_case_insensitive(tmp_path: Path):
    assert load_config({"PLANTPAD_MCP_LOG_LEVEL": "debug"}).log_level == "DEBUG"


def test_apply_environment_exports_backend_variables(tmp_path: Path):
    config = load_config(
        {
            "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path),
            "PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS": "12",
            "PLANTPAD_MCP_MAX_SOURCE_BYTES": "4096",
            "PLANTPAD_MCP_USER_ID": "3",
        }
    )
    environ: dict[str, str] = {}
    apply_environment(config, environ)

    assert environ["PLANTPAD_DATA_DIR"] == str(tmp_path.resolve())
    assert environ["PLANTPAD_MAX_RENDER_SECONDS"] == "12"
    assert environ["PLANTPAD_MAX_SOURCE_BYTES"] == "4096"
    assert environ["PLANTPAD_DEFAULT_USER_ID"] == "3"
    assert environ["PLANTPAD_JAVA_BINARY"] == "java"
    assert environ["PLANTPAD_PLANTUML_JAR_PATH"] == "/opt/plantuml/plantuml.jar"


def test_apply_environment_keeps_an_explicit_default_user(tmp_path: Path):
    config = ServerConfig(storage_root=tmp_path, render_output_dir=tmp_path / "renders")
    environ = {"PLANTPAD_DEFAULT_USER_ID": "42"}
    apply_environment(config, environ)
    assert environ["PLANTPAD_DEFAULT_USER_ID"] == "42"


def test_overrides_are_copied_not_mutated(tmp_path: Path):
    config = ServerConfig(storage_root=tmp_path, render_output_dir=tmp_path / "renders")
    changed = config.with_overrides(log_level="DEBUG", storage_root=tmp_path / "other")
    assert config.log_level == "INFO"
    assert changed.log_level == "DEBUG"
    assert changed.storage_root == tmp_path / "other"


def test_with_storage_root_moves_a_derived_render_dir(tmp_path: Path):
    config = load_config({"PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path / "old")})
    moved = config.with_storage_root(tmp_path / "new")
    assert moved.storage_root == (tmp_path / "new").resolve()
    assert moved.render_output_dir == (tmp_path / "new" / "renders").resolve()


def test_with_storage_root_keeps_an_explicit_render_dir(tmp_path: Path):
    config = load_config(
        {
            "PLANTPAD_MCP_STORAGE_ROOT": str(tmp_path / "old"),
            "PLANTPAD_MCP_RENDER_OUTPUT_DIR": str(tmp_path / "shots"),
        }
    )
    moved = config.with_storage_root(tmp_path / "new")
    assert moved.render_output_dir == (tmp_path / "shots").resolve()


def test_database_and_projects_paths(tmp_path: Path):
    config = ServerConfig(storage_root=tmp_path, render_output_dir=tmp_path / "renders")
    assert config.database_path == tmp_path / "auth.db"
    assert config.projects_dir == tmp_path / "projects"
    assert os.fspath(config.storage_root) == str(tmp_path)
