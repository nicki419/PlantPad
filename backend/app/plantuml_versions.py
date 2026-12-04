import hashlib
import logging
import re
import sqlite3
import stat
import struct
import subprocess
import time
import zipfile
from dataclasses import dataclass
from datetime import datetime, timezone
from os import stat_result
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .auth import get_current_user, require_admin
from .config import settings
from .database import get_db

logger = logging.getLogger(__name__)

LEGACY_SLUG = '1.2026.3-pdf'
DEFAULT_SETTING_KEY = 'plantuml.default_slug'
LEGACY_FILE = 'plantuml-pdf-1.2026.3.jar'
_JAR_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]*\.jar')
_VERSION_NAME = re.compile(r'plantuml(?:-pdf)?-(\d+(?:\.\d+)+)\.jar')
_REPORTED_VERSION = re.compile(r'PlantUML version (\d+(?:\.\d+)+)')


def _validate_jar_name(name: str) -> None:
    if not _JAR_NAME.fullmatch(name) or '..' in name:
        raise ValueError('Invalid jar file name')


def jar_path_for_name(name: str) -> Path:
    _validate_jar_name(name)
    try:
        root = settings.plantuml_jar_dir.resolve(strict=False)
        path = (root / name).resolve(strict=False)
    except (OSError, RuntimeError) as exc:
        raise ValueError('Cannot resolve jar file name') from exc
    if root not in path.parents:
        raise ValueError('Jar file must be inside the jar directory')
    return path


def _file_stat(path: Path) -> stat_result | None:
    try:
        info = path.stat()
    except OSError:
        return None
    return info if stat.S_ISREG(info.st_mode) else None


def supports_latex(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path) as jar:
            return any(name.startswith('org/apache/batik/') for name in jar.namelist())
    except (OSError, ValueError, NotImplementedError, struct.error, zipfile.BadZipFile):
        return False


def sha256_file(path: Path) -> str:
    with path.open('rb') as jar:
        return hashlib.file_digest(jar, 'sha256').hexdigest()


def version_from_file_name(name: str) -> str | None:
    match = _VERSION_NAME.fullmatch(name)
    return match[1] if match else None


def default_slug_for_file(name: str, version: str) -> str:
    return f'{version}-pdf' if '-pdf' in name else version


def _display_name(name: str, version: str) -> str:
    suffix = ' (PDF build)' if '-pdf' in name else ''
    return f'PlantUML {version}{suffix}'


def probe_jar(path: Path) -> dict:
    start = time.monotonic()
    java_ok = False
    reported_version = None
    error = None
    try:
        result = subprocess.run(
            [settings.java_binary, '-jar', str(path), '-version'],
            timeout=settings.plantuml_probe_timeout_seconds, capture_output=True, text=True,
        )
        java_ok = result.returncode == 0
        stderr = result.stderr or ''
        for line in '\n'.join((result.stdout or '', stderr)).splitlines():
            match = _REPORTED_VERSION.search(line)
            if match:
                reported_version = match[1]
                break
        if not java_ok:
            error = stderr.strip() or f'Java exited with status {result.returncode}'
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        error = str(exc)
    latex = supports_latex(path)
    return {
        'java_ok': java_ok,
        'reported_version': reported_version,
        'supports_latex': latex,
        'elapsed_ms': int((time.monotonic() - start) * 1000),
        'error': error,
    }


def _legacy_row(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute('SELECT * FROM plantuml_versions WHERE is_legacy = 1').fetchone()


def _legacy_file() -> tuple[str, Path] | None:
    try:
        canonical = jar_path_for_name(LEGACY_FILE)
        if _file_stat(canonical) is not None:
            return LEGACY_FILE, canonical
    except ValueError as exc:
        logger.warning('Ignoring canonical PlantUML jar: %s', exc)
    try:
        # An external env jar supplies legacy metadata only. Registry reads
        # still require containment; only the env fallback may execute it.
        fallback = Path(settings.plantuml_jar_path).resolve(strict=False)
        if _file_stat(fallback) is not None:
            _validate_jar_name(fallback.name)
            return fallback.name, fallback
    except (OSError, RuntimeError, ValueError) as exc:
        logger.warning('Cannot read legacy PlantUML jar: %s', exc)
    return None


def _seed_jar(
    conn: sqlite3.Connection, name: str, path: Path, version: str, *, legacy: bool = False,
) -> None:
    try:
        digest = sha256_file(path) if settings.plantuml_sha256_verify_on_register else None
    except OSError as exc:
        logger.warning('Cannot read PlantUML jar %s: %s', name, exc)
        if not legacy or isinstance(exc, FileNotFoundError):
            return
        digest = None
    use_legacy_identity = legacy and (name == LEGACY_FILE or version_from_file_name(name) is None)
    now = datetime.now(timezone.utc).isoformat()
    conn.execute('''
        INSERT OR IGNORE INTO plantuml_versions
            (slug, version, display_name, file_name, sha256, is_legacy, supports_latex, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        LEGACY_SLUG if use_legacy_identity else default_slug_for_file(name, version),
        version, 'PlantUML 1.2026.3 (PDF build)' if use_legacy_identity else _display_name(name, version),
        name, digest, legacy, supports_latex(path), now, now,
    ))


def seed_plantuml_versions(conn: sqlite3.Connection) -> None:
    legacy = _legacy_row(conn)
    if legacy is None:
        candidate = _legacy_file()
        if candidate is not None:
            name, path = candidate
            _seed_jar(conn, name, path, version_from_file_name(name) or '1.2026.3', legacy=True)
            legacy = _legacy_row(conn)
        else:
            logger.info('Legacy PlantUML jar not found')

    discovered_default = None
    if settings.plantuml_auto_register_jars:
        try:
            jars = sorted(settings.plantuml_jar_dir.iterdir())
        except OSError as exc:
            logger.info('PlantUML jar directory is unavailable: %s', exc)
            jars = []
        registered = {row['file_name']: row for row in list_versions(conn, include_disabled=True)}
        for jar in jars:
            name = jar.name
            version = version_from_file_name(name)
            if version is None or (legacy is not None and name == legacy['file_name']):
                continue
            try:
                path = jar_path_for_name(name)
            except ValueError as exc:
                logger.warning('Ignoring PlantUML jar %s: %s', name, exc)
                continue
            if _file_stat(path) is None:
                logger.warning('PlantUML jar %s is not an available file', name)
                continue
            row = registered.get(name)
            if row is None:
                _seed_jar(conn, name, path, version)
                row = _version_by_file_name(conn, name)
            if discovered_default is None and row is not None and row['is_enabled']:
                discovered_default = row['slug']

    default = legacy['slug'] if legacy is not None else discovered_default
    if default is not None:
        conn.execute('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)', (DEFAULT_SETTING_KEY, default))


def get_version(conn: sqlite3.Connection, slug: str) -> sqlite3.Row | None:
    return conn.execute('SELECT * FROM plantuml_versions WHERE slug = ?', (slug,)).fetchone()


def _version_by_file_name(conn: sqlite3.Connection, name: str) -> sqlite3.Row | None:
    return conn.execute('SELECT * FROM plantuml_versions WHERE file_name = ?', (name,)).fetchone()


def list_versions(conn: sqlite3.Connection, include_disabled: bool) -> list[sqlite3.Row]:
    if include_disabled:
        return conn.execute('SELECT * FROM plantuml_versions ORDER BY id').fetchall()
    return conn.execute('SELECT * FROM plantuml_versions WHERE is_enabled = 1 ORDER BY id').fetchall()


def get_global_default_slug(conn: sqlite3.Connection) -> str | None:
    row = conn.execute('SELECT value FROM app_settings WHERE key = ?', (DEFAULT_SETTING_KEY,)).fetchone()
    return row['value'] if row else None


def set_global_default_slug(conn: sqlite3.Connection, slug: str) -> None:
    conn.execute('''
        INSERT INTO app_settings(key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    ''', (DEFAULT_SETTING_KEY, slug))


def _get_project_slug(conn: sqlite3.Connection, project_id: int) -> str | None:
    try:
        row = conn.execute(
            'SELECT default_plantuml_version FROM projects WHERE id = ?', (project_id,),
        ).fetchone()
    except sqlite3.OperationalError:
        return None
    return row['default_plantuml_version'] if row else None


def _registry_file(row: sqlite3.Row) -> tuple[Path, stat_result] | None:
    try:
        path = jar_path_for_name(row['file_name'])
    except ValueError:
        return None
    info = _file_stat(path)
    return (path, info) if info is not None else None


def _require_enabled_version(conn: sqlite3.Connection, slug: str) -> sqlite3.Row:
    row = get_version(conn, slug)
    if row is None:
        raise HTTPException(422, 'Unknown PlantUML version')
    if not row['is_enabled']:
        raise HTTPException(422, 'PlantUML version is disabled')
    return row


@dataclass
class JarResolution:
    path: str
    slug: str | None
    source: str
    warnings: list[str]


class _NoRuntime(HTTPException):
    def __init__(self, warnings: list[str]) -> None:
        super().__init__(503, 'No PlantUML runtime available')
        self.warnings = warnings


def resolve_plantuml_jar(project_id: int | None = None, explicit: str | None = None) -> JarResolution:
    warnings: list[str] = []
    with get_db() as conn:
        if explicit is not None:
            row = _require_enabled_version(conn, explicit)
            jar = _registry_file(row)
            if jar is None:
                raise HTTPException(503, 'PlantUML runtime not available')
            return JarResolution(str(jar[0]), explicit, 'explicit', warnings)

        for source in ('project', 'global'):
            if source == 'project':
                slug = _get_project_slug(conn, project_id) if project_id is not None else None
            else:
                slug = get_global_default_slug(conn)
            if slug is None:
                continue
            row = get_version(conn, slug)
            if row is None:
                reason = 'is not registered'
            elif not row['is_enabled']:
                reason = 'is disabled'
            else:
                jar = _registry_file(row)
                if jar is not None:
                    return JarResolution(str(jar[0]), slug, source, warnings)
                reason = 'has no available jar file'
            warnings.append(f'{source} PlantUML version {slug!r} {reason}; trying the next default')

        legacy = _legacy_row(conn)
        if legacy is not None and legacy['is_enabled']:
            jar = _registry_file(legacy)
            if jar is not None:
                return JarResolution(str(jar[0]), legacy['slug'], 'legacy', warnings)

    fallback = Path(settings.plantuml_jar_path)
    if _file_stat(fallback) is not None:
        return JarResolution(str(fallback), None, 'fallback', warnings)
    raise _NoRuntime(warnings)


def resolve_effective_plantuml_jar(project_id: int | None = None) -> tuple[JarResolution | None, list[str]]:
    """Describe what a project would render with, without raising when nothing is installed."""
    try:
        resolution = resolve_plantuml_jar(project_id)
    except _NoRuntime as exc:
        return None, exc.warnings
    return resolution, resolution.warnings


public_router = APIRouter(prefix='/api/plantuml', tags=['plantuml'])
admin_router = APIRouter(prefix='/api/admin/plantuml', tags=['plantuml-admin'], dependencies=[Depends(require_admin)])


def _public_item(row: sqlite3.Row) -> dict:
    return {
        'slug': row['slug'],
        'version': row['version'],
        'display_name': row['display_name'],
        'supports_latex': bool(row['supports_latex']),
        'notes': row['notes'],
        'is_legacy': bool(row['is_legacy']),
    }


@public_router.get('/versions')
def public_versions(project: int | None = None, user: dict = Depends(get_current_user)) -> dict:
    if project is not None:
        from .projects import require_project_access
        require_project_access(project, user, 'viewer')

    with get_db() as conn:
        default = get_global_default_slug(conn)
        project_slug = _get_project_slug(conn, project) if project is not None else None
        rows = list_versions(conn, include_disabled=False)
    effective_slug = effective_source = None
    warnings: list[str] = []
    try:
        resolution = resolve_plantuml_jar(project_id=project)
        effective_slug, effective_source, warnings = resolution.slug, resolution.source, resolution.warnings
    except HTTPException as exc:
        if isinstance(exc, _NoRuntime):
            warnings = exc.warnings
    return {
        'default_slug': default,
        'effective_slug': effective_slug,
        'effective_source': effective_source,
        'project_slug': project_slug,
        'warnings': warnings,
        'items': [{**_public_item(row), 'is_default': row['slug'] == default} for row in rows],
    }


def _admin_item(
    conn: sqlite3.Connection, row: sqlite3.Row, default: str | None, *, count_projects: bool = True,
) -> dict:
    jar = _registry_file(row)
    projects = 0
    if count_projects:
        try:
            projects = conn.execute(
                'SELECT COUNT(*) AS n FROM projects WHERE default_plantuml_version = ?', (row['slug'],),
            ).fetchone()['n']
        except sqlite3.OperationalError:
            pass
    return {
        **_public_item(row),
        'file_name': row['file_name'],
        'sha256': row['sha256'],
        'source_url': row['source_url'],
        'is_enabled': bool(row['is_enabled']),
        'is_global_default': row['slug'] == default,
        'file_present': jar is not None,
        'size_bytes': jar[1].st_size if jar is not None else None,
        'projects_using': projects,
        'created_at': row['created_at'],
        'updated_at': row['updated_at'],
    }


@admin_router.get('/versions')
def admin_versions() -> list[dict]:
    with get_db() as conn:
        default = get_global_default_slug(conn)
        return [_admin_item(conn, row, default) for row in list_versions(conn, include_disabled=True)]


class RegisterVersionRequest(BaseModel):
    file_name: str
    slug: str | None = None
    display_name: str | None = None
    notes: str | None = None


class UpdateVersionRequest(BaseModel):
    is_enabled: bool | None = None
    display_name: str | None = None
    notes: str | None = None


class SetDefaultRequest(BaseModel):
    slug: str


@admin_router.post('/versions', status_code=201)
def register_version(payload: RegisterVersionRequest) -> dict:
    name = payload.file_name
    try:
        path = jar_path_for_name(name)
    except ValueError as exc:
        raise HTTPException(422, 'Invalid jar file name') from exc
    if _file_stat(path) is None:
        raise HTTPException(404, 'Jar file not found')
    slug = payload.slug
    if slug is not None and not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', slug):
        raise HTTPException(422, 'Invalid PlantUML version slug')

    with get_db() as conn:
        if _version_by_file_name(conn, name) is not None or (slug is not None and get_version(conn, slug) is not None):
            raise HTTPException(409, 'PlantUML version already registered')
        probe = probe_jar(path)
        version = probe['reported_version'] or version_from_file_name(name)
        if version is None:
            raise HTTPException(422, 'Cannot determine PlantUML version')
        if slug is None:
            slug = default_slug_for_file(name, version)
        display_name = payload.display_name if payload.display_name is not None else _display_name(name, version)
        try:
            digest = sha256_file(path) if settings.plantuml_sha256_verify_on_register else None
        except FileNotFoundError as exc:
            raise HTTPException(404, 'Jar file not found') from exc
        except OSError as exc:
            raise HTTPException(422, 'Cannot read jar file') from exc
        now = datetime.now(timezone.utc).isoformat()
        try:
            row = conn.execute('''
                INSERT INTO plantuml_versions
                    (slug, version, display_name, file_name, sha256, supports_latex, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
            ''', (slug, version, display_name, name, digest, probe['supports_latex'], payload.notes, now, now)).fetchone()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, 'PlantUML version already registered') from exc
        return _admin_item(conn, row, get_global_default_slug(conn), count_projects=False)


@admin_router.patch('/versions/{slug}')
def update_version(slug: str, payload: UpdateVersionRequest) -> dict:
    with get_db() as conn:
        # Serialize the check and write with PUT /default, so concurrent admin
        # requests cannot disable the version that just became the default.
        conn.execute('BEGIN IMMEDIATE')
        row = get_version(conn, slug)
        if row is None:
            raise HTTPException(404, 'Unknown PlantUML version')
        default = get_global_default_slug(conn)
        if payload.is_enabled is False and slug == default:
            raise HTTPException(409, 'Choose another default before disabling this version')
        row = conn.execute('''
            UPDATE plantuml_versions
            SET is_enabled = COALESCE(?, is_enabled), display_name = COALESCE(?, display_name),
                notes = COALESCE(?, notes), updated_at = ?
            WHERE slug = ? RETURNING *
        ''', (payload.is_enabled, payload.display_name, payload.notes, datetime.now(timezone.utc).isoformat(), slug)).fetchone()
        return _admin_item(conn, row, default)


@admin_router.put('/default')
def update_default(payload: SetDefaultRequest) -> dict[str, str]:
    with get_db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = _require_enabled_version(conn, payload.slug)
        if _registry_file(row) is None:
            raise HTTPException(409, 'Jar file not found')
        set_global_default_slug(conn, payload.slug)
    return {'default_slug': payload.slug}


@admin_router.post('/versions/{slug}/probe')
def probe_version(slug: str) -> dict:
    with get_db() as conn:
        row = get_version(conn, slug)
    if row is None:
        raise HTTPException(404, 'Unknown PlantUML version')
    jar = _registry_file(row)
    if jar is None:
        raise HTTPException(409, 'Jar file not found')
    result = probe_jar(jar[0])
    return {
        'slug': slug,
        'registered_version': row['version'],
        'matches_registered': result['reported_version'] == row['version'],
        **result,
    }
