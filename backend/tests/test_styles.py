GENERATED_SOURCE = (
    "' PlantPad generated style: START\r\n"
    "<style>\r\nroot { Shadowing 0 }  \r\n</style>\r\n"
    "' PlantPad generated style: END"
)


def test_create_and_list_styles(user_client):
    style = {'name': 'My Style', 'source': GENERATED_SOURCE, 'description': 'test'}
    created = user_client.post('/api/styles', json=style)
    assert created.status_code == 201
    record = created.json()
    assert {key: record[key] for key in style} == style

    listed = user_client.get('/api/styles')
    assert listed.status_code == 200
    assert listed.json() == [record]


def test_update_saved_style_in_place(user_client):
    created = user_client.post('/api/styles', json={
        'name': 'Original', 'description': 'Old note', 'source': GENERATED_SOURCE,
        'classes': [class_payload()],
    })
    assert created.status_code == 201
    original = created.json()
    replacement = {'name': 'Renamed', 'description': 'New note', 'source': LEGACY_SOURCE}
    updated = user_client.patch(f"/api/styles/{original['id']}", json=replacement)
    assert updated.status_code == 200
    record = updated.json()
    assert {key: record[key] for key in replacement} == replacement
    assert record['id'] == original['id']
    assert record['classes'] == original['classes']
    assert record['resolved_source'] != original['resolved_source']
    assert user_client.get('/api/styles').json() == [record]


def test_update_saved_style_can_clear_description(user_client):
    created = user_client.post('/api/styles', json={
        'name': 'Original', 'description': 'Old note', 'source': GENERATED_SOURCE,
    })
    assert created.status_code == 201
    original = created.json()
    url = f"/api/styles/{original['id']}"

    unchanged = user_client.patch(url, json={'name': None, 'source': None})
    assert unchanged.status_code == 200
    assert unchanged.json()['description'] == 'Old note'

    updated = user_client.patch(url, json={'description': None})
    assert updated.status_code == 200
    assert updated.json()['description'] is None
    assert updated.json()['name'] == original['name']
    assert updated.json()['source'] == original['source']
    assert user_client.get(url).json() == updated.json()


def test_update_missing_style_returns_404(user_client):
    response = user_client.patch('/api/styles/does-not-exist', json={'name': 'Changed'})
    assert response.status_code == 404


def test_style_requires_auth(anonymous_client):
    assert anonymous_client.get('/api/styles').status_code == 401
    assert anonymous_client.patch('/api/styles/whatever', json={'name': 'Changed'}).status_code == 401


LEGACY_SOURCE = 'skinparam shadowing false\r\n\t'


def test_create_legacy_style(user_client):
    response = user_client.post('/api/styles', json={'name': 'Legacy', 'source': LEGACY_SOURCE})
    assert response.status_code == 201
    record = response.json()
    assert record['classes'] == []
    assert record['resolved_source'] == record['source'] == LEGACY_SOURCE
    assert record['warnings'] == []


def test_null_classes_row(user_client):
    from app.database import get_db

    with get_db() as conn:
        user_id = conn.execute('SELECT id FROM users').fetchone()['id']
        conn.execute(
            'INSERT INTO styles (id, user_id, name, source, classes, created_at, updated_at) '
            'VALUES (?, ?, ?, ?, NULL, ?, ?)',
            ('legacy', user_id, 'Legacy', LEGACY_SOURCE, 'old', 'old'),
        )
    response = user_client.get('/api/styles/legacy')
    assert response.status_code == 200
    assert response.json()['classes'] == []
    assert response.json()['resolved_source'] == LEGACY_SOURCE


def class_payload(name='warn', prop='LineColor', value='red'):
    return {
        'name': name,
        'description': None,
        'declarations': [{'property': prop, 'value': value}],
        'scopes': [],
    }


def test_style_classes_round_trip(user_client):
    from app.models import StyleClass
    from app.style_sheet import compose_global_style

    classes = [class_payload(), class_payload('quiet', 'FontColor', 'gray')]
    response = user_client.post('/api/styles', json={
        'name': 'My classes', 'source': GENERATED_SOURCE, 'classes': classes,
    })
    assert response.status_code == 201
    record = response.json()
    assert record['classes'] == classes
    assert record['source'] == GENERATED_SOURCE
    assert record['resolved_source'] == compose_global_style([StyleClass(**c) for c in classes], GENERATED_SOURCE)
    assert record['warnings'] == []
    fetched = user_client.get(f"/api/styles/{record['id']}")
    assert fetched.status_code == 200
    assert fetched.json() == record
    listed = user_client.get('/api/styles')
    assert listed.status_code == 200
    assert listed.json() == [record]


def test_patch_classes_replaces_preserves_and_clears(user_client):
    from app.database import get_db

    initial = user_client.post('/api/styles', json={
        'name': 'My classes', 'source': LEGACY_SOURCE, 'classes': [class_payload()],
    })
    assert initial.status_code == 201
    record = initial.json()
    style_id = record['id']
    url = f'/api/styles/{style_id}'
    replacement = [class_payload('other', 'LineStyle', 'dashed')]
    replaced = user_client.patch(url, json={'classes': replacement})
    assert replaced.status_code == 200
    assert replaced.json()['updated_at'] > record['updated_at']
    assert replaced.json()['classes'] == replacement
    assert replaced.json()['warnings'] == ["unknown style property 'LineStyle' in class 'other'"]
    assert user_client.get(url).json()['classes'] == replacement

    for data in ({'name': 'Still has classes'}, {'classes': None}):
        unchanged = user_client.patch(url, json=data)
        assert unchanged.status_code == 200
        assert unchanged.json()['classes'] == replacement
        assert unchanged.json()['warnings'] == []

    cleared = user_client.patch(url, json={'classes': []})
    assert cleared.status_code == 200
    assert cleared.json()['classes'] == []
    assert cleared.json()['resolved_source'] == LEGACY_SOURCE
    with get_db() as conn:
        assert conn.execute('SELECT classes FROM styles WHERE id = ?', (style_id,)).fetchone()['classes'] is None


def test_invalid_style_classes_are_not_created(user_client):
    for names, field, rule in (
        (['Warn', 'warn'], 'classes[1].name', 'duplicate-name'),
        (['my_class'], 'classes[0].name', 'invalid-name'),
    ):
        response = user_client.post('/api/styles', json={
            'name': 'Invalid', 'source': '', 'classes': [class_payload(name) for name in names],
        })
        assert response.status_code == 422
        assert response.json()['detail']['field'] == field
        assert response.json()['detail']['rule'] == rule
        assert response.json()['detail']['error']
        assert user_client.get('/api/styles').json() == []


def test_invalid_class_patch_does_not_change_style(user_client):
    created = user_client.post('/api/styles', json={
        'name': 'Initial', 'source': LEGACY_SOURCE, 'classes': [class_payload()],
    })
    assert created.status_code == 201
    record = created.json()
    url = f"/api/styles/{record['id']}"
    response = user_client.patch(url, json={'name': 'Changed', 'classes': [class_payload('1warn')]})
    assert response.status_code == 422
    assert response.json()['detail']['rule'] == 'invalid-name'
    assert user_client.get(url).json() == record


def test_unknown_property_warns_on_create_only_and_persists(user_client):
    classes = [class_payload(prop='LineStyle', value='dashed')]
    created = user_client.post('/api/styles', json={'name': 'Unknown property', 'source': '', 'classes': classes})
    assert created.status_code == 201
    record = created.json()
    assert record['warnings'] == ["unknown style property 'LineStyle' in class 'warn'"]
    fetched = user_client.get(f"/api/styles/{record['id']}")
    assert fetched.status_code == 200
    assert fetched.json()['classes'] == classes
    assert fetched.json()['warnings'] == []


def test_library_tolerates_malformed_class_rows(user_client, caplog):
    from app.database import get_db

    invalid_payloads = ['{', '{}', '[{}]']
    with get_db() as conn:
        user_id = conn.execute('SELECT id FROM users').fetchone()['id']
        conn.executemany(
            'INSERT INTO styles (id, user_id, name, source, classes, created_at, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            [(str(i), user_id, 'Legacy', LEGACY_SOURCE, raw, 'old', 'old')
             for i, raw in enumerate(invalid_payloads)],
        )
    response = user_client.get('/api/styles')
    assert response.status_code == 200
    records = response.json()
    assert len(records) == len(invalid_payloads)
    assert all(record['classes'] == [] and record['resolved_source'] == LEGACY_SOURCE for record in records)
    warnings = [record for record in caplog.records if record.name == 'app.styles' and record.levelname == 'WARNING']
    assert len(warnings) == len(invalid_payloads)


def test_existing_database_gains_classes_column(tmp_path, monkeypatch):
    import sqlite3
    from contextlib import closing

    from app.config import settings
    from app.database import init_db
    from app.styles import _row_to_record

    data_dir = tmp_path / 'data'
    data_dir.mkdir()
    db_path = data_dir / 'auth.db'
    legacy_source = 'skinparam shadowing false\r\n'
    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript('''
            CREATE TABLE users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                display_name TEXT,
                nickname TEXT,
                password_hash TEXT,
                google_id TEXT UNIQUE,
                role TEXT NOT NULL DEFAULT 'user',
                created_at TEXT NOT NULL,
                last_login TEXT
            );
            CREATE TABLE styles (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                description TEXT,
                source TEXT NOT NULL,
                is_global INTEGER NOT NULL DEFAULT 0,
                share_token TEXT UNIQUE,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            INSERT INTO users (id, email, created_at) VALUES (2, 'legacy@example.test', 'old');
        ''')
        conn.execute(
            'INSERT INTO styles (id, user_id, name, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            ('legacy-row', 2, 'Legacy', legacy_source, 'old', 'old'),
        )
        conn.commit()

    monkeypatch.setattr(settings, 'data_dir', data_dir)
    monkeypatch.setattr(settings, 'admin_email', None)
    monkeypatch.setattr(settings, 'admin_password', None)
    monkeypatch.setattr(settings, 'default_user_id', 1)
    init_db()

    with closing(sqlite3.connect(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        assert 'classes' in {row['name'] for row in conn.execute('PRAGMA table_info(styles)')}
        row = conn.execute('SELECT * FROM styles WHERE id = ?', ('legacy-row',)).fetchone()
        assert row is not None
        record = _row_to_record(row)
    assert record.classes == []
    assert record.resolved_source == record.source == legacy_source
    assert record.warnings == []
