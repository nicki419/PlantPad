import zipfile

import pytest

from app.database import get_db, init_db

LEGACY = '1.2026.3-pdf'
CURRENT = '1.2026.10'
LEGACY_FILE = 'plantuml-pdf-1.2026.3.jar'
CURRENT_FILE = 'plantuml-1.2026.10.jar'


@pytest.fixture
def jars(data_dir):
    root = data_dir.parent / 'jars'
    root.mkdir(exist_ok=True)
    for name, entry in (
        (LEGACY_FILE, 'org/apache/batik/dom/GenericDOMImplementation.class'),
        (CURRENT_FILE, 'META-INF/MANIFEST.MF'),
    ):
        with zipfile.ZipFile(root / name, 'w') as archive:
            archive.writestr(entry, b'x')
    init_db()
    return root


def settings_url(project_id):
    return f'/api/projects/{project_id}/settings'


def set_enabled(slug, enabled):
    with get_db() as conn:
        conn.execute('UPDATE plantuml_versions SET is_enabled = ? WHERE slug = ?', (enabled, slug))


def test_project_settings_inherit_global_default(jars, admin_client, project_id):
    response = admin_client.get(settings_url(project_id))

    assert response.status_code == 200
    assert response.json() == {
        'default_plantuml_version': None,
        'effective_plantuml_version': LEGACY,
        'effective_plantuml_version_source': 'global',
        'warnings': [],
    }


def test_owner_pins_and_clears_project_version(jars, admin_client, project_id):
    response = admin_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})

    assert response.status_code == 200
    assert response.json() == {
        'default_plantuml_version': CURRENT,
        'effective_plantuml_version': CURRENT,
        'effective_plantuml_version_source': 'project',
        'warnings': [],
    }
    listed = {item['id']: item for item in admin_client.get('/api/projects').json()}
    assert listed[project_id]['default_plantuml_version'] == CURRENT

    response = admin_client.patch(settings_url(project_id), json={'default_plantuml_version': None})

    assert response.status_code == 200
    assert response.json() == {
        'default_plantuml_version': None,
        'effective_plantuml_version': LEGACY,
        'effective_plantuml_version_source': 'global',
        'warnings': [],
    }


def test_patch_without_the_field_keeps_the_pin(jars, admin_client, project_id):
    admin_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})

    response = admin_client.patch(settings_url(project_id), json={})

    assert response.json()['default_plantuml_version'] == CURRENT


def test_settings_need_viewer_and_patch_needs_owner(jars, admin_client, user_client, project_id):
    assert user_client.get(settings_url(project_id)).status_code == 404
    with get_db() as conn:
        conn.execute('''
            INSERT INTO project_members (project_id, user_id, role)
            SELECT ?, id, 'viewer' FROM users WHERE email = 'user@example.test'
        ''', (project_id,))

    assert user_client.get(settings_url(project_id)).status_code == 200
    denied = user_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})
    assert (denied.status_code, denied.json()['detail']) == (403, 'Project access denied')


def test_patch_rejects_unknown_and_disabled_versions(jars, admin_client, project_id):
    unknown = admin_client.patch(settings_url(project_id), json={'default_plantuml_version': '9.9'})
    assert (unknown.status_code, unknown.json()['detail']) == (422, 'Unknown PlantUML version')

    set_enabled(CURRENT, False)
    disabled = admin_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})
    assert (disabled.status_code, disabled.json()['detail']) == (422, 'PlantUML version is disabled')


def test_disabled_pin_degrades_to_global_default_with_warning(jars, admin_client, project_id):
    admin_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})
    set_enabled(CURRENT, False)

    data = admin_client.get(settings_url(project_id)).json()

    assert (data['default_plantuml_version'], data['effective_plantuml_version']) == (CURRENT, LEGACY)
    assert data['effective_plantuml_version_source'] == 'global'
    assert any(CURRENT in warning and 'disabled' in warning for warning in data['warnings'])


def test_pin_survives_a_missing_jar_with_a_warning(jars, admin_client, project_id):
    admin_client.patch(settings_url(project_id), json={'default_plantuml_version': CURRENT})
    (jars / CURRENT_FILE).unlink()

    data = admin_client.get(settings_url(project_id)).json()

    assert (data['default_plantuml_version'], data['effective_plantuml_version']) == (CURRENT, LEGACY)
    assert any(CURRENT in warning and 'no available jar' in warning for warning in data['warnings'])
