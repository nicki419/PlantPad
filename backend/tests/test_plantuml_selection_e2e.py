"""End-to-end jar selection against the PlantUML jars shipped in the image.

CI has no jars, so these tests skip unless both pinned files exist in
``PLANTPAD_TEST_PLANTUML_JAR_DIR`` (default ``/opt/plantuml/jars``: the built
image, or a developer who exported them). Where they do exist, the requests go
through FastAPI into a real ``java -jar`` process, so they prove the selected
jar actually loads and renders.
"""

import os
import shutil
from pathlib import Path

import pytest

from app.config import settings
from app.database import get_db, init_db

LEGACY = '1.2026.3-pdf'
CURRENT = '1.2026.10'
LEGACY_FILE = 'plantuml-pdf-1.2026.3.jar'
CURRENT_FILE = 'plantuml-1.2026.10.jar'
JAR_DIR = Path(os.environ.get('PLANTPAD_TEST_PLANTUML_JAR_DIR', '/opt/plantuml/jars'))

requires_jars = pytest.mark.skipif(
    shutil.which(settings.java_binary) is None
    or not all((JAR_DIR / name).is_file() for name in (LEGACY_FILE, CURRENT_FILE)),
    reason='needs java and both packaged PlantUML jars (PLANTPAD_TEST_PLANTUML_JAR_DIR)',
)

SOURCE = '@startuml\nAlice -> Bob: hello\n@enduml\n'


@pytest.fixture
def shipped_jars(data_dir, monkeypatch):
    monkeypatch.setattr(settings, 'plantuml_jar_dir', JAR_DIR)
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(JAR_DIR / LEGACY_FILE))
    init_db()
    with get_db() as conn:
        slugs = {row['slug'] for row in conn.execute('SELECT slug FROM plantuml_versions')}
    assert {LEGACY, CURRENT} <= slugs
    return JAR_DIR


def pin(project_id, slug):
    with get_db() as conn:
        conn.execute('UPDATE projects SET default_plantuml_version = ? WHERE id = ?', (slug, project_id))


def render(client, project_id, **extra):
    response = client.post('/api/render/svg', params={'project': project_id}, json={'source': SOURCE, **extra})
    assert response.status_code == 200, response.text
    return response.json()


@requires_jars
@pytest.mark.parametrize('slug', [LEGACY, CURRENT])
def test_render_through_each_shipped_jar(shipped_jars, admin_client, project_id, slug):
    payload = render(admin_client, project_id, plantuml_version=slug)

    assert payload['ok'] is True, payload
    assert payload['svg'].lstrip().startswith('<svg')
    assert (payload['plantuml_version'], payload['plantuml_version_source']) == (slug, 'explicit')


@requires_jars
def test_project_default_selects_the_current_jar(shipped_jars, admin_client, project_id):
    response = admin_client.patch(
        f'/api/projects/{project_id}/settings', json={'default_plantuml_version': CURRENT},
    )
    assert response.status_code == 200

    payload = render(admin_client, project_id)

    assert payload['ok'] is True, payload
    assert (payload['plantuml_version'], payload['plantuml_version_source']) == (CURRENT, 'project')


@requires_jars
def test_explicit_version_overrides_the_project_default(shipped_jars, admin_client, project_id):
    pin(project_id, LEGACY)

    payload = render(admin_client, project_id, plantuml_version=CURRENT)

    assert payload['ok'] is True, payload
    assert (payload['plantuml_version'], payload['plantuml_version_source']) == (CURRENT, 'explicit')


@requires_jars
@pytest.mark.parametrize('slug', [LEGACY, CURRENT])
def test_export_through_each_shipped_jar(shipped_jars, admin_client, project_id, slug):
    response = admin_client.post('/api/export/svg', params={'project': project_id}, json={
        'source': SOURCE, 'filename': 'demo', 'plantuml_version': slug,
    })

    assert response.status_code == 200, response.text
    assert response.headers['x-plantuml-version'] == slug
    assert response.content.lstrip().startswith(b'<svg')
