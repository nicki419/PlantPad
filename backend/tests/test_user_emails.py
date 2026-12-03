from datetime import UTC, datetime

from app.database import get_db, init_db


def test_backfills_existing_primary_email_without_rewriting_it(data_dir):
    data_dir.mkdir()
    now = datetime.now(UTC).isoformat()
    with get_db() as conn:
        conn.execute('''CREATE TABLE users (
            id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT,
            role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL, last_login TEXT
        )''')
        conn.execute('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)',
                     (17, 'Legacy@Example.Test', now))

    init_db()
    init_db()

    with get_db() as conn:
        assert conn.execute('SELECT email FROM users WHERE id = 17').fetchone()[0] == 'Legacy@Example.Test'
        assert [tuple(row) for row in conn.execute('SELECT * FROM user_emails')] == [
            (17, 'legacy@example.test', now),
        ]
