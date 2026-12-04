import pytest

from app import database, workspace


@pytest.fixture
def domain_dir(project_diagrams):
    directory = project_diagrams / 'domain'
    directory.mkdir()
    return directory


def test_workspace_tree_lists_diagram_files(admin_client, project_id, domain_dir):
    (domain_dir / 'order.puml').write_text('@startuml\n@enduml', encoding='utf-8')
    (domain_dir / 'notes.txt').write_text('notes', encoding='utf-8')

    response = admin_client.get('/api/workspace/tree', params={'project': project_id})

    assert response.status_code == 200
    tree = response.json()['nodes']
    assert tree[0]['type'] == 'folder'
    assert tree[0]['name'] == 'domain'
    assert {child['name'] for child in tree[0]['children']} == {'notes.txt', 'order.puml'}


def test_file_open_and_save_round_trip(admin_client, project_id, project_diagrams):
    save_response = admin_client.put(
        '/api/files',
        params={'project': project_id, 'path': 'domain/order.puml'},
        json={'content': '@startuml\nAlice -> Bob\n@enduml'},
    )
    open_response = admin_client.get('/api/files', params={'project': project_id, 'path': 'domain/order.puml'})

    assert save_response.status_code == 200
    assert save_response.json()['path'] == 'domain/order.puml'
    assert open_response.status_code == 200
    assert open_response.json()['content'] == '@startuml\nAlice -> Bob\n@enduml'
    assert (project_diagrams / 'domain' / 'order.puml').read_text(encoding='utf-8') == '@startuml\nAlice -> Bob\n@enduml'


def test_create_and_delete_file(admin_client, project_id, project_diagrams):
    create_response = admin_client.post(
        '/api/files',
        params={'project': project_id},
        json={'path': 'flows/signup.puml', 'content': '@startuml\n@enduml'},
    )
    delete_response = admin_client.delete('/api/files', params={'project': project_id, 'path': 'flows/signup.puml'})

    assert create_response.status_code == 201
    assert create_response.json()['path'] == 'flows/signup.puml'
    assert delete_response.status_code == 200
    assert delete_response.json()['path'] == 'flows/signup.puml'
    assert not (project_diagrams / 'flows' / 'signup.puml').exists()


def test_rename_file(admin_client, project_id, domain_dir):
    (domain_dir / 'old.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    response = admin_client.post(
        '/api/files/rename',
        params={'project': project_id},
        json={'old_path': 'domain/old.puml', 'new_path': 'domain/new.puml'},
    )

    assert response.status_code == 200
    assert response.json()['path'] == 'domain/new.puml'
    assert not (domain_dir / 'old.puml').exists()
    assert (domain_dir / 'new.puml').exists()


def test_create_folder(admin_client, project_id, project_diagrams):
    response = admin_client.post(
        '/api/folders',
        params={'project': project_id},
        json={'path': 'network/cloudflare'},
    )

    assert response.status_code == 201
    assert response.json()['path'] == 'network/cloudflare'
    assert response.json()['content'] is None
    assert (project_diagrams / 'network' / 'cloudflare').is_dir()


def test_create_folder_blocks_traversal(admin_client, project_id, project_diagrams):
    response = admin_client.post('/api/folders', params={'project': project_id}, json={'path': '../outside'})

    assert response.status_code == 400
    assert not (project_diagrams.parent / 'outside').exists()


def test_duplicate_file(admin_client, project_id, domain_dir, project_diagrams):
    source = domain_dir / 'source.puml'
    source.write_text('@startuml\nAlice -> Bob\n@enduml', encoding='utf-8')

    response = admin_client.post(
        '/api/files/duplicate',
        params={'project': project_id},
        json={'source_path': 'domain/source.puml', 'target_path': 'copies/source-copy.puml'},
    )

    assert response.status_code == 201
    assert response.json()['path'] == 'copies/source-copy.puml'
    assert (project_diagrams / 'copies' / 'source-copy.puml').read_text(encoding='utf-8') == '@startuml\nAlice -> Bob\n@enduml'


def test_duplicate_file_rejects_existing_destination(admin_client, project_id, domain_dir):
    (domain_dir / 'source.puml').write_text('source', encoding='utf-8')
    (domain_dir / 'copy.puml').write_text('existing', encoding='utf-8')

    response = admin_client.post(
        '/api/files/duplicate',
        params={'project': project_id},
        json={'source_path': 'domain/source.puml', 'target_path': 'domain/copy.puml'},
    )

    assert response.status_code == 409
    assert (domain_dir / 'copy.puml').read_text(encoding='utf-8') == 'existing'


def test_folder_paths_do_not_allow_escape(admin_client, project_id, project_diagrams):
    response = admin_client.post(
        '/api/folders',
        params={'project': project_id},
        json={'path': 'safe/../../escape'},
    )

    assert response.status_code == 400
    assert not (project_diagrams.parent.parent / 'escape').exists()


def test_path_traversal_is_blocked(admin_client, project_id, project_diagrams):
    response = admin_client.put(
        '/api/files',
        params={'project': project_id, 'path': '../escape.puml'},
        json={'content': 'bad'},
    )

    assert response.status_code == 400
    assert not (project_diagrams.parent / 'escape.puml').exists()


def test_disallowed_extensions_are_blocked(admin_client, project_id, project_diagrams):
    response = admin_client.put(
        '/api/files',
        params={'project': project_id, 'path': 'domain/evil.py'},
        json={'content': 'print(1)'},
    )

    assert response.status_code == 400
    assert not (project_diagrams / 'domain' / 'evil.py').exists()


def test_diagrams_root_is_project_scoped(data_dir):
    root = workspace.diagrams_root(42)

    assert root == data_dir / 'projects' / '42' / 'diagrams'
    assert root.is_dir()


def test_versions_root_is_project_scoped(data_dir):
    assert workspace.versions_root(42) == data_dir / 'projects' / '42' / '.versions'


@pytest.fixture
def legacy_diagram(admin_client, data_dir):
    # Startup creates the default project; simulate a legacy diagram still
    # waiting to be migrated into that project's missing diagrams directory.
    response = admin_client.get('/api/projects')
    assert response.status_code == 200
    [project] = response.json()
    source = data_dir / 'users' / '1' / 'diagrams' / 'test.puml'
    source.parent.mkdir(parents=True)
    source.write_text('@startuml\n@enduml', encoding='utf-8')
    return project['id'], source


def test_migration_moves_legacy_diagrams(admin_client, legacy_diagram):
    project_id, source = legacy_diagram

    database.ensure_default_project()

    assert not source.parent.exists()
    response = admin_client.get('/api/files', params={'project': project_id, 'path': source.name})
    assert response.status_code == 200
    assert response.json()['content'] == '@startuml\n@enduml'


def test_migration_is_idempotent(admin_client, legacy_diagram, data_dir):
    project_id, source = legacy_diagram
    database.ensure_default_project()
    migrated = data_dir / 'projects' / str(project_id) / 'diagrams' / source.name
    migrated.write_text('updated content', encoding='utf-8')

    database.ensure_default_project()

    assert migrated.read_text(encoding='utf-8') == 'updated content'
    assert not source.exists()
    assert [project['id'] for project in admin_client.get('/api/projects').json()] == [project_id]


def test_delete_folder_removes_folder_and_contents(admin_client, project_id, domain_dir):
    (domain_dir / 'file.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    response = admin_client.delete('/api/folders', params={'project': project_id, 'path': 'domain'})

    assert response.status_code == 200
    assert response.json()['path'] == 'domain'
    assert not domain_dir.exists()


def test_delete_folder_returns_404_if_missing(admin_client, project_id):
    response = admin_client.delete('/api/folders', params={'project': project_id, 'path': 'nonexistent'})

    assert response.status_code == 404
    assert response.json()['detail'] == 'Folder not found'


def test_workspace_tree_requires_session(admin_client, project_id):
    admin_client.cookies.clear()

    response = admin_client.get('/api/workspace/tree', params={'project': project_id})

    assert response.status_code == 401
    assert response.json()['detail'] == 'Invalid session'
    assert response.headers['WWW-Authenticate'] == 'Bearer'


def test_workspace_tree_requires_project(admin_client):
    response = admin_client.get('/api/workspace/tree')

    assert response.status_code == 422
    assert response.json()['detail'][0]['loc'] == ['query', 'project']


def test_files_are_isolated_between_projects(admin_client, project_id):
    other = admin_client.post('/api/projects', json={'name': 'Other workspace'})
    assert other.status_code == 201
    other_project_id = other.json()['id']
    assert other_project_id != project_id
    created = admin_client.post(
        '/api/files',
        params={'project': project_id},
        json={'path': 'private.puml', 'content': '@startuml\n@enduml'},
    )
    assert created.status_code == 201

    response = admin_client.get('/api/files', params={'project': other_project_id, 'path': 'private.puml'})

    assert response.status_code == 404
    assert response.json()['detail'] == 'File not found'
