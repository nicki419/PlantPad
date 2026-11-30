"""Authentication and admin endpoints for legacy per-user storage."""
from app.config import Settings
from app.database import get_db, init_db


def test_storage_stats_returns_data(admin_client, data_dir):

    # Create a user directory with a couple of diagram files
    diagrams_dir = data_dir / 'users' / '1' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'hello.puml').write_text('@startuml\n@enduml', encoding='utf-8')
    (diagrams_dir / 'world.puml').write_text('@startuml\nAlice -> Bob\n@enduml', encoding='utf-8')

    r = admin_client.get('/api/admin/storage')
    assert r.status_code == 200
    data = r.json()
    assert 'users' in data
    assert 'total_bytes' in data
    assert isinstance(data['users'], list)
    assert len(data['users']) == 1
    user_entry = data['users'][0]
    assert user_entry['user_id'] == 1
    assert user_entry['file_count'] == 2
    assert user_entry['total_bytes'] > 0
    assert data['total_bytes'] == user_entry['total_bytes']


def test_storage_stats_empty_when_no_user_directories(admin_client):
    # No users directory at all
    r = admin_client.get('/api/admin/storage')
    assert r.status_code == 200
    data = r.json()
    assert data['users'] == []
    assert data['total_bytes'] == 0


def test_admin_list_files_returns_tree(admin_client, data_dir):
    diagrams_dir = data_dir / 'users' / '2' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'arch.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = admin_client.get('/api/admin/files', params={'user_id': 2})
    assert r.status_code == 200
    tree = r.json()
    assert isinstance(tree, list)
    assert any(node['name'] == 'arch.puml' for node in tree)


def test_admin_delete_file_removes_it(admin_client, data_dir):
    diagrams_dir = data_dir / 'users' / '3' / 'diagrams'
    diagrams_dir.mkdir(parents=True)
    (diagrams_dir / 'to_delete.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = admin_client.delete('/api/admin/files', params={'user_id': 3, 'path': 'to_delete.puml'})
    assert r.status_code == 200
    assert r.json() == {'ok': True}
    assert not (diagrams_dir / 'to_delete.puml').exists()


def test_admin_delete_folder_removes_it(admin_client, data_dir):
    folder = data_dir / 'users' / '4' / 'diagrams' / 'myfolder'
    folder.mkdir(parents=True)
    (folder / 'nested.puml').write_text('@startuml\n@enduml', encoding='utf-8')

    r = admin_client.delete('/api/admin/folders', params={'user_id': 4, 'path': 'myfolder'})
    assert r.status_code == 200
    assert r.json() == {'ok': True}
    assert not folder.exists()


def test_admin_storage_requires_auth(anonymous_client):
    assert anonymous_client.get('/api/admin/storage').status_code == 401


def test_admin_storage_rejects_non_admin(user_client):
    assert user_client.get('/api/admin/storage').status_code == 403


def test_init_db_creates_tables(data_dir):
    init_db()
    assert (data_dir / 'auth.db').is_file()
    with get_db() as conn:
        tables = {row['name'] for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        )}
    assert {'users', 'invites', 'sessions', 'projects', 'project_members'} <= tables


def test_config_leaves_jwt_secret_unset_by_default(monkeypatch):
    monkeypatch.delenv('PLANTPAD_JWT_SECRET', raising=False)
    assert Settings(_env_file=None).jwt_secret is None


def test_login_returns_401_for_unknown_user(anonymous_client):
    response = anonymous_client.post('/api/auth/login', json={'email': 'x@x.com', 'password': 'bad'})
    assert response.status_code == 401


def test_me_returns_401_when_not_logged_in(anonymous_client):
    assert anonymous_client.get('/api/auth/me').status_code == 401


def test_invite_requires_login(anonymous_client):
    response = anonymous_client.post('/api/admin/users/invite', json={'email': 'new@example.test', 'role': 'user'})
    assert response.status_code == 401


def test_list_users_requires_login(anonymous_client):
    assert anonymous_client.get('/api/admin/users').status_code == 401
