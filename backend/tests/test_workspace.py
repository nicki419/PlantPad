from pathlib import Path

from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def _client_with_data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, 'data_dir', tmp_path)
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain').mkdir(parents=True)
    return TestClient(app)


def test_workspace_tree_lists_diagram_files(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'order.puml').write_text('@startuml\n@enduml', encoding='utf-8')
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'notes.txt').write_text('notes', encoding='utf-8')

    response = client.get('/api/workspace/tree')

    assert response.status_code == 200
    tree = response.json()['nodes']
    assert tree[0]['type'] == 'folder'
    assert tree[0]['name'] == 'domain'
    assert {child['name'] for child in tree[0]['children']} == {'notes.txt', 'order.puml'}


def test_file_open_and_save_round_trip(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    save_response = client.put('/api/files', params={'path': 'domain/order.puml'}, json={'content': '@startuml\nAlice -> Bob\n@enduml'})
    open_response = client.get('/api/files', params={'path': 'domain/order.puml'})

    assert save_response.status_code == 200
    assert save_response.json()['path'] == 'domain/order.puml'
    assert open_response.status_code == 200
    assert open_response.json()['content'] == '@startuml\nAlice -> Bob\n@enduml'
    assert (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'order.puml').read_text(encoding='utf-8') == '@startuml\nAlice -> Bob\n@enduml'


def test_create_and_delete_file(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    create_response = client.post('/api/files', json={'path': 'flows/signup.puml', 'content': '@startuml\n@enduml'})
    delete_response = client.delete('/api/files', params={'path': 'flows/signup.puml'})

    assert create_response.status_code == 201
    assert create_response.json()['path'] == 'flows/signup.puml'
    assert delete_response.status_code == 200
    assert not (tmp_path / 'users' / '1' / 'diagrams' / 'flows' / 'signup.puml').exists()


def test_rename_file(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'old.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    response = client.post('/api/files/rename', json={'old_path': 'domain/old.puml', 'new_path': 'domain/new.puml'})

    assert response.status_code == 200
    assert response.json()['path'] == 'domain/new.puml'
    assert not (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'old.puml').exists()
    assert (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'new.puml').exists()


def test_create_folder(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    response = client.post('/api/folders', json={'path': 'network/cloudflare'})

    assert response.status_code == 201
    assert response.json()['path'] == 'network/cloudflare'
    assert response.json()['content'] is None
    assert (tmp_path / 'users' / '1' / 'diagrams' / 'network' / 'cloudflare').is_dir()


def test_create_folder_blocks_traversal(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    response = client.post('/api/folders', json={'path': '../outside'})

    assert response.status_code == 400
    assert not (tmp_path / 'outside').exists()


def test_duplicate_file(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)
    source = tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'source.puml'
    source.write_text('@startuml\nAlice -> Bob\n@enduml', encoding='utf-8')

    response = client.post('/api/files/duplicate', json={'source_path': 'domain/source.puml', 'target_path': 'copies/source-copy.puml'})

    assert response.status_code == 201
    assert response.json()['path'] == 'copies/source-copy.puml'
    assert (tmp_path / 'users' / '1' / 'diagrams' / 'copies' / 'source-copy.puml').read_text(encoding='utf-8') == '@startuml\nAlice -> Bob\n@enduml'


def test_duplicate_file_rejects_existing_destination(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'source.puml').write_text('source', encoding='utf-8')
    (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'copy.puml').write_text('existing', encoding='utf-8')

    response = client.post('/api/files/duplicate', json={'source_path': 'domain/source.puml', 'target_path': 'domain/copy.puml'})

    assert response.status_code == 409
    assert (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'copy.puml').read_text(encoding='utf-8') == 'existing'


def test_folder_paths_do_not_allow_escape(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    response = client.post('/api/folders', json={'path': 'safe/../../escape'})

    assert response.status_code == 400
    assert not (tmp_path / 'escape').exists()


def test_path_traversal_is_blocked(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    response = client.put('/api/files', params={'path': '../escape.puml'}, json={'content': 'bad'})

    assert response.status_code == 400
    assert not (tmp_path / 'escape.puml').exists()


def test_disallowed_extensions_are_blocked(tmp_path, monkeypatch):
    client = _client_with_data_dir(tmp_path, monkeypatch)

    response = client.put('/api/files', params={'path': 'domain/evil.py'}, json={'content': 'print(1)'})

    assert response.status_code == 400
    assert not (tmp_path / 'users' / '1' / 'diagrams' / 'domain' / 'evil.py').exists()


def test_diagrams_root_is_user_scoped(tmp_path, monkeypatch):
    from app.config import Settings
    s = Settings(data_dir=tmp_path, _env_file=None)
    assert 'users/1/diagrams' in str(s.diagrams_dir)


def test_versions_root_is_user_scoped(tmp_path, monkeypatch):
    from app.config import Settings
    s = Settings(data_dir=tmp_path, _env_file=None)
    assert 'users/1/.versions' in str(s.versions_dir)


def test_migration_moves_legacy_diagrams(tmp_path, monkeypatch):
    """Migration moves /data/diagrams to /data/users/1/diagrams on first run."""
    from app.config import Settings
    import app.workspace as ws

    # Reset the migration sentinel so this test runs fresh
    ws._migration_done = False

    s = Settings(data_dir=tmp_path, _env_file=None)
    monkeypatch.setattr('app.workspace.settings', s)
    monkeypatch.setattr('app.config.settings', s)

    # Create legacy layout
    legacy_dir = tmp_path / 'diagrams'
    legacy_dir.mkdir()
    (legacy_dir / 'test.puml').write_text('@startuml\n@enduml')

    # Call diagrams_root() — should trigger migration
    root = ws.diagrams_root()

    assert root == s.diagrams_dir
    assert (s.diagrams_dir / 'test.puml').exists()
    assert not legacy_dir.exists()


def test_migration_is_idempotent(tmp_path, monkeypatch):
    """Calling diagrams_root() twice with new layout does not raise."""
    from app.config import Settings
    import app.workspace as ws

    ws._migration_done = False

    s = Settings(data_dir=tmp_path, _env_file=None)
    monkeypatch.setattr('app.workspace.settings', s)
    monkeypatch.setattr('app.config.settings', s)

    # New layout already in place — no legacy paths
    root1 = ws.diagrams_root()
    root2 = ws.diagrams_root()

    assert root1 == root2 == s.diagrams_dir


def test_delete_folder_removes_folder_and_contents(tmp_path, monkeypatch):
    from app import workspace as ws
    from app.config import Settings
    s = Settings(data_dir=tmp_path, _env_file=None)
    monkeypatch.setattr('app.workspace.settings', s)
    root = ws.diagrams_root()
    folder = root / 'myfolder'
    folder.mkdir()
    (folder / 'file.puml').write_text('@startuml\n@enduml')
    result = ws.delete_folder('myfolder')
    assert result == 'myfolder'
    assert not folder.exists()


def test_delete_folder_raises_404_if_missing(tmp_path, monkeypatch):
    from app import workspace as ws
    from app.config import Settings
    from fastapi import HTTPException
    import pytest
    s = Settings(data_dir=tmp_path, _env_file=None)
    monkeypatch.setattr('app.workspace.settings', s)
    ws.diagrams_root()
    with pytest.raises(HTTPException) as exc:
        ws.delete_folder('nonexistent')
    assert exc.value.status_code == 404
