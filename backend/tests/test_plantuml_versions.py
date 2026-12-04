import hashlib
import sqlite3
import subprocess
import zipfile

import pytest
from fastapi import HTTPException

from app.config import settings
from app.database import get_db, init_db
from app.plantuml_versions import resolve_plantuml_jar

LEGACY = '1.2026.3-pdf'
CURRENT = '1.2026.10'
LEGACY_FILE = 'plantuml-pdf-1.2026.3.jar'
CURRENT_FILE = 'plantuml-1.2026.10.jar'
ADMIN = '/api/admin/plantuml'
PUBLIC = '/api/plantuml/versions'


@pytest.fixture
def jar_dir(data_dir, tmp_path, monkeypatch):
    root = tmp_path / 'jars'
    root.mkdir(exist_ok=True)
    monkeypatch.setattr(settings, 'plantuml_jar_dir', root)
    return root


def make_jar(dirpath, name, latex=False):
    path = dirpath / name
    with zipfile.ZipFile(path, 'w') as archive:
        entry = 'org/apache/batik/dom/GenericDOMImplementation.class' if latex else 'META-INF/MANIFEST.MF'
        archive.writestr(entry, b'x')
    return path


def registry():
    with get_db() as conn:
        return {
            row['slug']: row for row in conn.execute('SELECT * FROM plantuml_versions')
        }


def default_slug():
    with get_db() as conn:
        row = conn.execute('SELECT value FROM app_settings WHERE key = ?', ('plantuml.default_slug',)).fetchone()
    return row['value'] if row else None


def test_init_db_adds_registry_and_project_pin(jar_dir):
    init_db()
    assert registry() == {}
    with get_db() as conn:
        assert 'default_plantuml_version' in {row['name'] for row in conn.execute('PRAGMA table_info(projects)')}
    assert default_slug() is None


def test_seed_tolerates_jar_with_unsupported_zip_metadata(jar_dir):
    jar = make_jar(jar_dir, LEGACY_FILE, latex=True)
    data = bytearray(jar.read_bytes())
    central_directory = data.index(b'PK\x01\x02')
    data[central_directory + 6] = 255  # Minimum ZIP version required to extract.
    jar.write_bytes(data)
    init_db()
    assert registry()[LEGACY]['supports_latex'] == 0


def test_seed_is_idempotent_and_preserves_legacy_default(jar_dir):
    make_jar(jar_dir, LEGACY_FILE, latex=True)
    init_db()
    make_jar(jar_dir, CURRENT_FILE)
    init_db()
    init_db()
    rows = registry()
    assert set(rows) == {LEGACY, CURRENT}
    assert (rows[LEGACY]['file_name'], rows[LEGACY]['is_legacy'], rows[LEGACY]['supports_latex']) == (LEGACY_FILE, 1, 1)
    assert (rows[CURRENT]['file_name'], rows[CURRENT]['is_enabled'], rows[CURRENT]['is_legacy'], rows[CURRENT]['supports_latex']) == (CURRENT_FILE, 1, 0, 0)
    assert default_slug() == LEGACY


def test_seed_uses_resolved_env_basename(jar_dir, tmp_path, monkeypatch):
    jar = make_jar(jar_dir, 'older-build.jar', latex=True)
    alias = tmp_path / 'plantuml.jar'
    alias.symlink_to(jar)
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(alias))
    init_db()
    row = registry()[LEGACY]
    assert row['file_name'] == jar.name
    assert row['version'] == '1.2026.3'


def test_versioned_env_jar_outside_registry_dir(jar_dir, admin_client, tmp_path, monkeypatch):
    jar = make_jar(tmp_path, CURRENT_FILE)
    alias = tmp_path / 'plantuml.jar'
    alias.symlink_to(jar)
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(alias))
    init_db()

    rows = registry()
    assert set(rows) == {CURRENT}
    row = rows[CURRENT]
    assert (row['is_legacy'], row['file_name'], row['version'], row['display_name']) == (
        1, CURRENT_FILE, CURRENT, f'PlantUML {CURRENT}',
    )

    response = admin_client.get(f'{ADMIN}/versions')
    assert response.status_code == 200
    item, = response.json()
    assert item['slug'] == CURRENT
    assert item['file_present'] is False

    resolution = resolve_plantuml_jar()
    assert (resolution.path, resolution.source, resolution.slug) == (str(alias), 'fallback', None)


def test_missing_jar_dir_leaves_registry_empty(data_dir):
    init_db()
    assert registry() == {}
    assert default_slug() is None


def test_seed_with_no_legacy_migration(jar_dir):
    make_jar(jar_dir, LEGACY_FILE, latex=True)
    init_db(migrate_legacy=False)
    assert registry()[LEGACY]['is_legacy'] == 1
    assert default_slug() == LEGACY


def test_seed_can_disable_discovery(jar_dir, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_auto_register_jars', False)
    make_jar(jar_dir, LEGACY_FILE, latex=True)
    make_jar(jar_dir, CURRENT_FILE)
    init_db()
    assert set(registry()) == {LEGACY}


def test_seed_without_legacy_defaults_to_first_discovered_jar(jar_dir):
    make_jar(jar_dir, 'plantuml-2.0.jar')
    make_jar(jar_dir, CURRENT_FILE)
    init_db()
    assert default_slug() == CURRENT


def test_only_one_legacy_row(jar_dir):
    make_jar(jar_dir, LEGACY_FILE)
    init_db()
    with pytest.raises(sqlite3.IntegrityError), get_db() as conn:
        conn.execute('''
            INSERT INTO plantuml_versions
                (slug, version, display_name, file_name, is_legacy, created_at, updated_at)
            VALUES ('other', '1.2', 'Other', 'other.jar', 1, 'now', 'now')
        ''')


@pytest.fixture
def shipped_jars(jar_dir):
    make_jar(jar_dir, LEGACY_FILE, latex=True)
    make_jar(jar_dir, CURRENT_FILE)
    init_db()
    return jar_dir


def pin(project_id, slug):
    with get_db() as conn:
        conn.execute('UPDATE projects SET default_plantuml_version = ? WHERE id = ?', (slug, project_id))


def set_enabled(slug, enabled):
    with get_db() as conn:
        conn.execute('UPDATE plantuml_versions SET is_enabled = ? WHERE slug = ?', (enabled, slug))


def test_resolver_precedence(shipped_jars, project_id, tmp_path, monkeypatch):
    extra = make_jar(shipped_jars, 'plantuml-2.0.jar')
    init_db()
    fallback = make_jar(tmp_path, 'env.jar')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(fallback))
    pin(project_id, CURRENT)

    resolution = resolve_plantuml_jar(project_id, '2.0')
    assert (resolution.path, resolution.slug, resolution.source, resolution.warnings) == (str(extra), '2.0', 'explicit', [])
    assert resolve_plantuml_jar(project_id).source == 'project'
    assert resolve_plantuml_jar(project_id).slug == CURRENT
    set_enabled(CURRENT, False)
    resolution = resolve_plantuml_jar(project_id)
    assert (resolution.slug, resolution.source) == (LEGACY, 'global')
    assert any(CURRENT in warning and 'disabled' in warning for warning in resolution.warnings)

    with get_db() as conn:
        conn.execute('DELETE FROM app_settings WHERE key = ?', ('plantuml.default_slug',))
    assert resolve_plantuml_jar().source == 'legacy'
    set_enabled(LEGACY, False)
    resolution = resolve_plantuml_jar()
    assert (resolution.path, resolution.slug, resolution.source) == (str(fallback), None, 'fallback')


@pytest.mark.parametrize(('case', 'code', 'detail'), [
    ('unknown', 422, 'Unknown PlantUML version'),
    ('disabled', 422, 'PlantUML version is disabled'),
    ('missing', 503, 'PlantUML runtime not available'),
])
def test_explicit_version_never_substitutes(shipped_jars, case, code, detail):
    if case == 'disabled':
        set_enabled(CURRENT, False)
    elif case == 'missing':
        (shipped_jars / CURRENT_FILE).unlink()
    with pytest.raises(HTTPException) as exc:
        resolve_plantuml_jar(explicit='unknown' if case == 'unknown' else CURRENT)
    assert (exc.value.status_code, exc.value.detail) == (code, detail)


def test_no_registry_uses_env_fallback_then_reports_unavailable(jar_dir, tmp_path, monkeypatch):
    init_db()
    fallback = make_jar(tmp_path, 'env.jar')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(fallback))
    resolution = resolve_plantuml_jar()
    assert (resolution.path, resolution.slug, resolution.source) == (str(fallback), None, 'fallback')
    fallback.unlink()
    with pytest.raises(HTTPException) as exc:
        resolve_plantuml_jar()
    assert (exc.value.status_code, exc.value.detail) == (503, 'No PlantUML runtime available')


def test_registry_never_resolves_symlink_outside_jar_dir(shipped_jars, tmp_path):
    jar = shipped_jars / CURRENT_FILE
    jar.unlink()
    jar.symlink_to(make_jar(tmp_path, 'external.jar'))
    with pytest.raises(HTTPException) as exc:
        resolve_plantuml_jar(explicit=CURRENT)
    assert exc.value.status_code == 503


def test_admin_list_includes_disabled_and_counts_pins(shipped_jars, admin_client, project_id):
    pin(project_id, CURRENT)
    set_enabled(CURRENT, False)
    response = admin_client.get(f'{ADMIN}/versions')
    assert response.status_code == 200
    rows = {item['slug']: item for item in response.json()}
    current = rows[CURRENT]
    assert current['is_enabled'] is False
    assert current['file_name'] == CURRENT_FILE
    assert current['file_present'] is True
    assert current['size_bytes'] == (shipped_jars / CURRENT_FILE).stat().st_size
    assert current['projects_using'] == 1
    assert rows[LEGACY]['is_global_default'] is True


def test_admin_and_public_list_permissions(user_client, anonymous_client):
    assert user_client.get(f'{ADMIN}/versions').status_code == 403
    assert anonymous_client.get(f'{ADMIN}/versions').status_code == 401
    assert anonymous_client.get(PUBLIC).status_code == 401


@pytest.mark.parametrize(('method', 'path', 'payload'), [
    ('POST', f'{ADMIN}/versions', {}),
    ('PATCH', f'{ADMIN}/versions/{LEGACY}', {'notes': 'Not allowed'}),
    ('PUT', f'{ADMIN}/default', {}),
    ('POST', f'{ADMIN}/versions/{LEGACY}/probe', {}),
])
def test_admin_write_permissions(shipped_jars, user_client, anonymous_client, method, path, payload):
    assert user_client.request(method, path, json=payload).status_code == 403
    assert anonymous_client.request(method, path, json=payload).status_code == 401


def test_public_list_contains_only_enabled_public_metadata(shipped_jars, user_client):
    set_enabled(CURRENT, False)
    response = user_client.get(PUBLIC)
    assert response.status_code == 200
    assert response.json() == {
        'default_slug': LEGACY, 'effective_slug': LEGACY, 'effective_source': 'global',
        'project_slug': None, 'warnings': [], 'items': [{
            'slug': LEGACY, 'version': '1.2026.3', 'display_name': 'PlantUML 1.2026.3 (PDF build)',
            'supports_latex': True, 'notes': None, 'is_default': True, 'is_legacy': True,
        }],
    }


def test_public_project_pin_requires_viewer_and_reports_degradation(shipped_jars, project_id, user_client):
    pin(project_id, CURRENT)
    assert user_client.get(PUBLIC, params={'project': project_id}).status_code == 404
    with get_db() as conn:
        conn.execute('''
            INSERT INTO project_members (project_id, user_id, role)
            SELECT ?, id, 'viewer' FROM users WHERE email = 'user@example.test'
        ''', (project_id,))
    response = user_client.get(PUBLIC, params={'project': project_id})
    assert response.status_code == 200
    data = response.json()
    assert (data['project_slug'], data['effective_slug'], data['effective_source']) == (CURRENT, CURRENT, 'project')
    set_enabled(CURRENT, False)
    data = user_client.get(PUBLIC, params={'project': project_id}).json()
    assert (data['project_slug'], data['effective_slug'], data['effective_source']) == (CURRENT, LEGACY, 'global')
    assert data['warnings']


@pytest.fixture
def fake_java(monkeypatch):
    def install(reported=None, error=None):
        def run(args, *, timeout, capture_output, text):
            assert args[0:2] == [settings.java_binary, '-jar']
            assert args[3:] == ['-version']
            assert timeout == settings.plantuml_probe_timeout_seconds
            assert capture_output and text
            if error is not None:
                raise error
            stdout = f'PlantUML version {reported} (Wed Nov 11 ...)' if reported else ''
            return subprocess.CompletedProcess(args, 0, stdout=stdout)

        monkeypatch.setattr(subprocess, 'run', run)

    install()
    return install


def test_register_jar_records_digest_and_capabilities(jar_dir, admin_client, fake_java):
    jar = make_jar(jar_dir, 'plantuml-pdf-2.0.jar', latex=True)
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': jar.name, 'notes': 'Optional'})
    assert response.status_code == 201
    item = response.json()
    assert item['slug'] == '2.0-pdf'
    assert item['display_name'] == 'PlantUML 2.0 (PDF build)'
    assert item['sha256'] == hashlib.sha256(jar.read_bytes()).hexdigest()
    assert item['supports_latex'] is True
    assert item['is_enabled'] is True and item['is_legacy'] is False
    assert item['file_present'] is True and item['projects_using'] == 0
    assert item['source_url'] is None and item['notes'] == 'Optional'
    assert admin_client.get(f'{ADMIN}/versions').json() == [item]


@pytest.mark.parametrize('name', ['../evil.jar', '/abs/evil.jar', 'evil.txt', 'x.jar/', 'x..y.jar', 'x\\y.jar'])
def test_register_rejects_non_basename(admin_client, fake_java, name):
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': name})
    assert (response.status_code, response.json()['detail']) == (422, 'Invalid jar file name')


def test_register_rejects_external_symlink_even_for_admin(jar_dir, admin_client, fake_java, tmp_path):
    external = make_jar(tmp_path, 'external.jar')
    (jar_dir / CURRENT_FILE).symlink_to(external)
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': CURRENT_FILE})
    assert (response.status_code, response.json()['detail']) == (422, 'Invalid jar file name')


def test_register_rejects_missing_file(admin_client, fake_java):
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': 'missing.jar'})
    assert (response.status_code, response.json()['detail']) == (404, 'Jar file not found')


def test_register_rejects_duplicate_file_or_slug(shipped_jars, admin_client, fake_java):
    existing = admin_client.post(f'{ADMIN}/versions', json={'file_name': CURRENT_FILE, 'slug': 'other'})
    another = make_jar(shipped_jars, 'plantuml-2.0.jar')
    collision = admin_client.post(f'{ADMIN}/versions', json={'file_name': another.name, 'slug': CURRENT})
    for response in (existing, collision):
        assert (response.status_code, response.json()['detail']) == (409, 'PlantUML version already registered')


def test_register_accepts_probed_version_without_versioned_basename(jar_dir, admin_client, fake_java, monkeypatch):
    jar = make_jar(jar_dir, 'custom.jar')
    fake_java(reported='2.1')
    monkeypatch.setattr(settings, 'plantuml_sha256_verify_on_register', False)
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': jar.name})
    assert response.status_code == 201
    assert response.json()['version'] == response.json()['slug'] == '2.1'
    assert response.json()['sha256'] is None


def test_register_requires_version_and_valid_slug(jar_dir, admin_client, fake_java):
    jar = make_jar(jar_dir, 'custom.jar')
    response = admin_client.post(f'{ADMIN}/versions', json={'file_name': jar.name})
    assert (response.status_code, response.json()['detail']) == (422, 'Cannot determine PlantUML version')
    fake_java(reported='2.1')
    for slug in ('', 'bad/slug', 'x' * 65):
        assert admin_client.post(f'{ADMIN}/versions', json={'file_name': jar.name, 'slug': slug}).status_code == 422


def test_patch_updates_metadata_and_disables_non_default(shipped_jars, admin_client):
    response = admin_client.patch(f'{ADMIN}/versions/{CURRENT}', json={
        'display_name': 'Renamed', 'notes': 'Retired', 'is_enabled': False,
    })
    assert response.status_code == 200
    item = response.json()
    assert (item['display_name'], item['notes'], item['is_enabled']) == ('Renamed', 'Retired', False)
    assert {item['slug'] for item in admin_client.get(PUBLIC).json()['items']} == {LEGACY}
    response = admin_client.patch(f'{ADMIN}/versions/{CURRENT}', json={'display_name': None, 'notes': None})
    assert (response.json()['display_name'], response.json()['notes']) == ('Renamed', 'Retired')


def test_patch_cannot_disable_global_default_or_update_unknown(shipped_jars, admin_client):
    response = admin_client.patch(f'{ADMIN}/versions/{LEGACY}', json={'is_enabled': False})
    assert (response.status_code, response.json()['detail']) == (409, 'Choose another default before disabling this version')
    assert admin_client.patch(f'{ADMIN}/versions/unknown', json={'notes': 'x'}).status_code == 404


def test_default_change_updates_public_resolution_and_survives_init(shipped_jars, admin_client):
    response = admin_client.put(f'{ADMIN}/default', json={'slug': CURRENT})
    assert response.status_code == 200 and response.json() == {'default_slug': CURRENT}
    init_db()
    data = admin_client.get(PUBLIC).json()
    assert (data['default_slug'], data['effective_slug'], data['effective_source']) == (CURRENT, CURRENT, 'global')


def test_default_rejects_unknown_disabled_and_missing_jar(shipped_jars, admin_client):
    response = admin_client.put(f'{ADMIN}/default', json={'slug': 'unknown'})
    assert (response.status_code, response.json()['detail']) == (422, 'Unknown PlantUML version')
    set_enabled(CURRENT, False)
    response = admin_client.put(f'{ADMIN}/default', json={'slug': CURRENT})
    assert (response.status_code, response.json()['detail']) == (422, 'PlantUML version is disabled')
    set_enabled(CURRENT, True)
    (shipped_jars / CURRENT_FILE).unlink()
    response = admin_client.put(f'{ADMIN}/default', json={'slug': CURRENT})
    assert (response.status_code, response.json()['detail']) == (409, 'Jar file not found')


@pytest.mark.parametrize('reported', [CURRENT, '2.1'])
def test_probe_compares_reported_version(shipped_jars, admin_client, fake_java, reported):
    fake_java(reported=reported)
    response = admin_client.post(f'{ADMIN}/versions/{CURRENT}/probe')
    assert response.status_code == 200
    data = response.json()
    assert data.pop('elapsed_ms') >= 0
    assert data == {
        'slug': CURRENT, 'java_ok': True, 'reported_version': reported, 'registered_version': CURRENT,
        'matches_registered': reported == CURRENT, 'supports_latex': False, 'error': None,
    }


@pytest.mark.parametrize('error', [FileNotFoundError('no java'), subprocess.TimeoutExpired(['java'], 20)])
def test_probe_handles_java_failure(shipped_jars, admin_client, fake_java, error):
    fake_java(error=error)
    response = admin_client.post(f'{ADMIN}/versions/{LEGACY}/probe')
    assert response.status_code == 200
    data = response.json()
    assert data['java_ok'] is False and data['error'] == str(error)
    assert data['matches_registered'] is False and data['reported_version'] is None
    assert data['supports_latex'] is True


def test_probe_rejects_unknown_or_missing_file(shipped_jars, admin_client, fake_java):
    assert admin_client.post(f'{ADMIN}/versions/unknown/probe').status_code == 404
    (shipped_jars / CURRENT_FILE).unlink()
    response = admin_client.post(f'{ADMIN}/versions/{CURRENT}/probe')
    assert (response.status_code, response.json()['detail']) == (409, 'Jar file not found')
