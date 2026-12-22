"""Environment-driven configuration for the PlantPad MCP server.

Everything the server needs is read from the environment once, validated, and
frozen into a :class:`ServerConfig`. Keeping this module free of third-party
imports means ``--help`` and config errors work even in a broken environment.

Environment variables
---------------------
``PLANTPAD_MCP_STORAGE_ROOT``
    PlantPad data directory (the folder that contains ``auth.db`` and
    ``projects/``). Defaults to ``PLANTPAD_DATA_DIR`` when that is set, and to
    ``<repo>/data`` otherwise.
``PLANTPAD_MCP_RENDER_OUTPUT_DIR``
    Directory for rendered artifacts written without an explicit
    ``output_path``. Defaults to ``<storage root>/renders``.
``PLANTPAD_MCP_LOG_LEVEL``
    ``DEBUG``, ``INFO``, ``WARNING``, ``ERROR`` or ``CRITICAL``. Default ``INFO``.
    Logs always go to stderr: stdout carries the MCP protocol stream.
``PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS``
    Default PlantUML render timeout in seconds. Default ``30``.
``PLANTPAD_MCP_MAX_SOURCE_BYTES``
    Largest accepted PlantUML source, in bytes. Default ``1048576`` (1 MiB).
``PLANTPAD_MCP_USER_ID``
    PlantPad user id the server acts as. Default ``1`` (PlantPad's own
    ``default_user_id``, usually the admin account).
``PLANTPAD_MCP_USER_EMAIL``
    Optional email recorded for the acting user in tool results.
``PLANTPAD_MCP_TRANSPORT``
    ``stdio`` (default) or ``http``.
``PLANTPAD_MCP_HOST`` / ``PLANTPAD_MCP_PORT``
    HTTP bind address and port; defaults ``0.0.0.0`` and ``3100``.
``PLANTPAD_MCP_PUBLIC_URL`` / ``PLANTPAD_MCP_INTROSPECT_URL``
    Public base URL and web session validation URL. Both use HTTP(S);
    introspection is required for HTTP transport.
``PLANTPAD_MCP_INTROSPECT_TIMEOUT_SECONDS``
    Introspection request timeout, default ``5``.
``PLANTPAD_MCP_SESSION_TTL_SECONDS``
    Default session age cap and upper guard, default ``14400``. A session
    introspected with an explicit positive ``ttl_seconds`` larger than this
    value is honoured up to that reported lifetime; forged ``expires_at``
    values beyond ``max(env, reported ttl)`` are still capped.
``PLANTPAD_MCP_ALLOWED_HOSTS``
    Comma-separated HTTP Host allowlist, empty by default.
``PLANTPAD_MCP_JSON_RESPONSE``
    Use JSON instead of SSE for HTTP POST responses, default ``true``.
``PLANTPAD_PLANTUML_JAR_PATH`` / ``PLANTPAD_JAVA_BINARY``
    PlantUML runtime, shared with the FastAPI app. Defaults:
    ``/opt/plantuml/plantuml.jar`` and ``java``.
"""

from __future__ import annotations

import math
import os
from collections.abc import Mapping, MutableMapping
from dataclasses import dataclass, replace
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_STORAGE_ROOT = REPO_ROOT / "data"
DEFAULT_RENDER_TIMEOUT_SECONDS = 30.0
DEFAULT_MAX_SOURCE_BYTES = 1_048_576
LOG_LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL")


class ConfigError(ValueError):
    """Raised when the server environment is unusable.

    The message names the offending variable and the expected value so the
    client launch configuration can be fixed without reading source.
    """


@dataclass(frozen=True, slots=True)
class ServerConfig:
    """Immutable, validated server configuration."""

    storage_root: Path
    render_output_dir: Path
    log_level: str = "INFO"
    render_timeout_seconds: float = DEFAULT_RENDER_TIMEOUT_SECONDS
    max_source_bytes: int = DEFAULT_MAX_SOURCE_BYTES
    java_binary: str = "java"
    plantuml_jar_path: str = "/opt/plantuml/plantuml.jar"
    user_id: int = 1
    user_email: str | None = None
    transport: str = "stdio"
    host: str = "0.0.0.0"
    port: int = 3100
    public_url: str | None = None
    introspect_url: str | None = None
    introspect_timeout_seconds: float = 5.0
    session_ttl_seconds: int = 14400
    allowed_hosts: tuple[str, ...] = ()
    json_response: bool = True

    def with_overrides(self, **overrides: object) -> "ServerConfig":
        """Return a copy with CLI overrides applied (``--storage-root`` etc.)."""
        return replace(self, **overrides)

    def with_storage_root(self, storage_root: Path) -> "ServerConfig":
        """Move the storage root, keeping a *derived* render directory in step.

        ``render_output_dir`` defaults to ``<storage root>/renders``. When a CLI
        ``--storage-root`` override moves the data directory but no render
        directory was configured, the default has to move with it — otherwise
        renders would land in the repository while diagrams live elsewhere.
        An explicitly configured render directory is left alone.
        """
        root = storage_root.expanduser().resolve(strict=False)
        render_output_dir = self.render_output_dir
        if render_output_dir == self.storage_root / "renders":
            render_output_dir = (root / "renders").resolve(strict=False)
        return replace(self, storage_root=root, render_output_dir=render_output_dir)

    @property
    def database_path(self) -> Path:
        return self.storage_root / "auth.db"

    @property
    def projects_dir(self) -> Path:
        return self.storage_root / "projects"


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _parse_float(env: Mapping[str, str], name: str, default: float, *, minimum: float) -> float:
    raw = _clean(env.get(name))
    if raw is None:
        return default
    try:
        value = float(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be a number, got {raw!r}") from exc
    if not math.isfinite(value) or value < minimum:
        raise ConfigError(f"{name} must be a finite number >= {minimum}, got {value}")
    return value


def _parse_int(
    env: Mapping[str, str], name: str, default: int, *, minimum: int, maximum: int | None = None
) -> int:
    raw = _clean(env.get(name))
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be an integer, got {raw!r}") from exc
    if value < minimum:
        raise ConfigError(f"{name} must be >= {minimum}, got {value}")
    if maximum is not None and value > maximum:
        raise ConfigError(f"{name} must be <= {maximum}, got {value}")
    return value


def _parse_url(env: Mapping[str, str], name: str) -> str | None:
    raw = _clean(env.get(name))
    if raw is not None and not raw.startswith(("http://", "https://")):
        raise ConfigError(f"{name} must start with http:// or https://")
    return raw


def _parse_bool(env: Mapping[str, str], name: str, default: bool) -> bool:
    raw = _clean(env.get(name))
    if raw is None:
        return default
    if raw.lower() in ("1", "true", "yes", "on"):
        return True
    if raw.lower() in ("0", "false", "no", "off"):
        return False
    raise ConfigError(f"{name} must be one of 1/0/true/false/yes/no/on/off")


def _parse_log_level(env: Mapping[str, str]) -> str:
    raw = _clean(env.get("PLANTPAD_MCP_LOG_LEVEL"))
    if raw is None:
        return "INFO"
    level = raw.upper()
    if level not in LOG_LEVELS:
        raise ConfigError(
            f"PLANTPAD_MCP_LOG_LEVEL must be one of {', '.join(LOG_LEVELS)}, got {raw!r}"
        )
    return level


def _parse_path(env: Mapping[str, str], name: str) -> Path | None:
    raw = _clean(env.get(name))
    if raw is None:
        return None
    return Path(raw).expanduser()


def load_config(env: Mapping[str, str] | None = None) -> ServerConfig:
    """Read and validate configuration from ``env`` (defaults to ``os.environ``)."""
    source: Mapping[str, str] = os.environ if env is None else env

    storage_root = _parse_path(source, "PLANTPAD_MCP_STORAGE_ROOT") or _parse_path(
        source, "PLANTPAD_DATA_DIR"
    )
    storage_root = (storage_root or DEFAULT_STORAGE_ROOT).expanduser().resolve(strict=False)

    render_output_dir = _parse_path(source, "PLANTPAD_MCP_RENDER_OUTPUT_DIR") or (
        storage_root / "renders"
    )
    render_output_dir = render_output_dir.expanduser().resolve(strict=False)

    transport = (_clean(source.get("PLANTPAD_MCP_TRANSPORT")) or "stdio").lower()
    if transport not in ("stdio", "http"):
        raise ConfigError("PLANTPAD_MCP_TRANSPORT must be one of stdio, http")
    introspect_url = _parse_url(source, "PLANTPAD_MCP_INTROSPECT_URL")
    if transport == "http" and introspect_url is None:
        raise ConfigError("PLANTPAD_MCP_INTROSPECT_URL is required when PLANTPAD_MCP_TRANSPORT=http")
    allowed_hosts = tuple(
        host.strip() for host in source.get("PLANTPAD_MCP_ALLOWED_HOSTS", "").split(",") if host.strip()
    )

    return ServerConfig(
        storage_root=storage_root,
        render_output_dir=render_output_dir,
        log_level=_parse_log_level(source),
        render_timeout_seconds=_parse_float(
            source, "PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS", DEFAULT_RENDER_TIMEOUT_SECONDS, minimum=0.1
        ),
        max_source_bytes=_parse_int(
            source, "PLANTPAD_MCP_MAX_SOURCE_BYTES", DEFAULT_MAX_SOURCE_BYTES, minimum=1
        ),
        java_binary=_clean(source.get("PLANTPAD_JAVA_BINARY")) or "java",
        plantuml_jar_path=_clean(source.get("PLANTPAD_PLANTUML_JAR_PATH"))
        or "/opt/plantuml/plantuml.jar",
        user_id=_parse_int(source, "PLANTPAD_MCP_USER_ID", 1, minimum=1),
        user_email=_clean(source.get("PLANTPAD_MCP_USER_EMAIL")),
        transport=transport,
        host=_clean(source.get("PLANTPAD_MCP_HOST")) or "0.0.0.0",
        port=_parse_int(source, "PLANTPAD_MCP_PORT", 3100, minimum=1, maximum=65535),
        public_url=_parse_url(source, "PLANTPAD_MCP_PUBLIC_URL"),
        introspect_url=introspect_url,
        introspect_timeout_seconds=_parse_float(
            source, "PLANTPAD_MCP_INTROSPECT_TIMEOUT_SECONDS", 5.0, minimum=0.1
        ),
        session_ttl_seconds=_parse_int(source, "PLANTPAD_MCP_SESSION_TTL_SECONDS", 14400, minimum=1),
        allowed_hosts=allowed_hosts,
        json_response=_parse_bool(source, "PLANTPAD_MCP_JSON_RESPONSE", True),
    )


def apply_environment(
    config: ServerConfig, environ: MutableMapping[str, str] | None = None
) -> MutableMapping[str, str]:
    """Export the config as ``PLANTPAD_*`` variables before backend imports.

    ``backend/app/config.py`` builds a module-level ``Settings`` object the
    first time it is imported. Setting these variables first is what makes the
    reused storage and renderer code point at the MCP server's storage root
    instead of the web app's default ``/data``. Call this once, before any
    ``app.*`` import.

    ``PLANTPAD_MCP_*`` values win over the plain ``PLANTPAD_*`` names; the
    latter are only filled in when the process did not set them.
    """
    target = os.environ if environ is None else environ
    target["PLANTPAD_DATA_DIR"] = str(config.storage_root)
    target["PLANTPAD_MAX_RENDER_SECONDS"] = str(max(1, int(round(config.render_timeout_seconds))))
    target["PLANTPAD_MAX_SOURCE_BYTES"] = str(config.max_source_bytes)
    target["PLANTPAD_JAVA_BINARY"] = config.java_binary
    target["PLANTPAD_PLANTUML_JAR_PATH"] = config.plantuml_jar_path
    target.setdefault("PLANTPAD_DEFAULT_USER_ID", str(config.user_id))
    return target
