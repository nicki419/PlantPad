import io
import sqlite3
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.auth import create_session
from app.config import settings
from app.database import get_db, init_db
from app.main import app

OWNER_ID = 1
PROJECT_ID = 1
FOREIGN_PROJECT_ID = 2


def _seed(tmp_path):
    init_db()
    with sqlite3.connect(tmp_path / 'auth.db') as conn:
        conn.execute(
            "INSERT INTO users (id, email, role, created_at) VALUES (?, ?, 'user', '2026-01-01T00:00:00+00:00')",
            (OWNER_ID, 'owner@example.com'),
        )
        conn.execute(
            "INSERT INTO users (id, email, role, created_at) VALUES (2, 'other@example.com', 'user', '2026-01-01T00:00:00+00:00')",
        )
        conn.execute(
            'INSERT INTO projects (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)',
            (PROJECT_ID, 'My Diagrams', OWNER_ID, '2026-01-01T00:00:00+00:00'),
        )
        conn.execute(
            'INSERT INTO projects (id, name, owner_id, created_at) VALUES (?, ?, 2, ?)',
            (FOREIGN_PROJECT_ID, 'Other Project', '2026-01-01T00:00:00+00:00'),
        )


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    monkeypatch.setattr(settings, 'jwt_secret', 'archive-test-secret')
    _seed(tmp_path)
    with get_db() as conn:
        token, _, _ = create_session(conn, OWNER_ID, 'web')
    return TestClient(app, cookies={'plantpad_session': token})


@pytest.fixture
def diagrams(tmp_path):
    root = tmp_path / 'projects' / str(PROJECT_ID) / 'diagrams'
    root.mkdir(parents=True, exist_ok=True)
    return root


def _write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding='utf-8')


def _zip(response) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(response.content))


def _nested_project(diagrams):
    _write(diagrams / 'top.puml', '@startuml\nA -> B\n@enduml')
    _write(diagrams / 'arch' / 'system.puml', '@startuml\nsystem\n@enduml')
    _write(diagrams / 'arch' / 'detail' / 'sequence.puml', '@startuml\nAlice -> Bob\n@enduml')
    _write(diagrams / 'arch' / 'notes.md', '# notes')
    _write(diagrams / 'arch' / 'ignore.py', 'print(1)')
    _write(diagrams / '.hidden' / 'secret.puml', '@startuml\n@enduml')


def test_project_download_returns_all_diagram_files(client, diagrams):
    _nested_project(diagrams)

    response = client.get('/api/download', params={'project': PROJECT_ID})

    assert response.status_code == 200
    assert response.headers['content-type'] == 'application/zip'
    assert response.headers['content-length'] == str(len(response.content))
    archive = _zip(response)
    assert archive.testzip() is None
    names = set(archive.namelist())
    assert names == {
        'top.puml',
        'arch/system.puml',
        'arch/detail/sequence.puml',
        'arch/notes.md',
    }
    assert archive.read('arch/detail/sequence.puml').decode() == '@startuml\nAlice -> Bob\n@enduml'
    assert archive.read('top.puml').decode() == '@startuml\nA -> B\n@enduml'


def test_project_download_filename_derived_from_project_name(client, diagrams):
    _nested_project(diagrams)

    response = client.get('/api/download', params={'project': PROJECT_ID})

    assert response.headers['content-disposition'] == 'attachment; filename="My-Diagrams.zip"'


def test_folder_download_contains_only_that_folder_with_nested_paths(client, diagrams):
    _nested_project(diagrams)

    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'arch'})

    assert response.status_code == 200
    archive = _zip(response)
    names = set(archive.namelist())
    assert names == {'system.puml', 'detail/sequence.puml', 'notes.md'}
    assert archive.read('detail/sequence.puml').decode() == '@startuml\nAlice -> Bob\n@enduml'
    assert 'My Diagrams' not in names
    assert response.headers['content-disposition'] == 'attachment; filename="arch.zip"'


def test_nested_folder_download_is_rooted_at_that_folder(client, diagrams):
    _nested_project(diagrams)

    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'arch/detail'})

    assert response.status_code == 200
    assert set(_zip(response).namelist()) == {'sequence.puml'}


def test_empty_folder_returns_valid_empty_archive(client, diagrams):
    (diagrams / 'empty').mkdir(parents=True)

    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'empty'})

    assert response.status_code == 200
    assert response.headers['content-type'] == 'application/zip'
    archive = _zip(response)
    assert archive.namelist() == []
    assert archive.testzip() is None
    assert response.content.startswith(b'PK\x05\x06')  # empty zip end-of-central-directory


def test_empty_project_returns_empty_archive(client, diagrams):
    response = client.get('/api/download', params={'project': PROJECT_ID})

    assert response.status_code == 200
    assert _zip(response).namelist() == []


def test_missing_folder_returns_404(client, diagrams):
    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'does-not-exist'})

    assert response.status_code == 404
    assert response.json()['detail'] == 'Folder not found'


def test_file_path_is_not_a_folder_download(client, diagrams):
    _write(diagrams / 'single.puml', '@startuml\n@enduml')

    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'single.puml'})

    assert response.status_code == 404
    assert response.json()['detail'] == 'Folder not found'


def test_unknown_or_foreign_project_returns_404(client, diagrams):
    _nested_project(diagrams)

    unknown = client.get('/api/download', params={'project': 999})
    foreign = client.get('/api/download', params={'project': FOREIGN_PROJECT_ID})

    assert unknown.status_code == 404
    assert foreign.status_code == 404
    assert foreign.json()['detail'] == 'Project not found'


def test_download_requires_authentication(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    monkeypatch.setattr(settings, 'jwt_secret', 'archive-test-secret')
    _seed(tmp_path)
    anonymous = TestClient(app)

    response = anonymous.get('/api/download', params={'project': PROJECT_ID})

    assert response.status_code == 401


def test_path_traversal_is_rejected(client, diagrams):
    _nested_project(diagrams)
    (diagrams.parent / 'outside.puml').write_text('@startuml\nsecret\n@enduml', encoding='utf-8')

    for path in ('../outside.puml', 'arch/../../projects'):
        response = client.get('/api/download', params={'project': PROJECT_ID, 'path': path})
        assert response.status_code == 400


def test_entry_names_are_sanitized(client, diagrams):
    _write(diagrams / 'arch' / 'back\\slash.puml', '@startuml\n@enduml')
    _write(diagrams / 'arch' / 'new\nline.puml', '@startuml\n@enduml')

    response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'arch'})

    assert response.status_code == 200
    names = set(_zip(response).namelist())
    assert names == {'back_slash.puml', 'new_line.puml'}
    for name in names:
        assert not name.startswith('/')
        assert '..' not in name.split('/')
        assert '\\' not in name


def test_archive_filename_is_sanitized(client, diagrams, tmp_path):
    with sqlite3.connect(tmp_path / 'auth.db') as conn:
        conn.execute('UPDATE projects SET name = ? WHERE id = ?', ('My "Diagrams" <v2>\n', PROJECT_ID))
    (diagrams / 'a b').mkdir(parents=True)
    (diagrams / 'a b' / 'x.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    project_response = client.get('/api/download', params={'project': PROJECT_ID})
    folder_response = client.get('/api/download', params={'project': PROJECT_ID, 'path': 'a b'})

    assert project_response.headers['content-disposition'] == 'attachment; filename="My-Diagrams-v2.zip"'
    assert folder_response.headers['content-disposition'] == 'attachment; filename="a-b.zip"'
