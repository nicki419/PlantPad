import hashlib
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .config import settings


def _db_path() -> Path:
    return settings.data_dir / 'auth.db'


@contextmanager
def get_conn():
    conn = sqlite3.connect(str(_db_path()))
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA foreign_keys=ON')
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    email          TEXT NOT NULL UNIQUE,
    password_hash  TEXT,
    google_id      TEXT UNIQUE,
    role           TEXT NOT NULL DEFAULT 'user',
    planty_enabled INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL,
    last_login     TEXT
);
CREATE TABLE IF NOT EXISTS projects (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    owner_id   INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_members_user  ON project_members(user_id);
"""


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _add_migrations(conn: sqlite3.Connection) -> None:
    cols = {row[1] for row in conn.execute('PRAGMA table_info(users)').fetchall()}
    if 'nickname' not in cols:
        conn.execute('ALTER TABLE users ADD COLUMN nickname TEXT')


def init_db() -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        conn.executescript(_SCHEMA)
        _seed_admin(conn)
        _migrate_to_projects(conn)
        _add_migrations(conn)


def _migrate_to_projects(conn: sqlite3.Connection) -> None:
    legacy = settings.data_dir / 'users' / '1'
    new_root = settings.data_dir / 'projects' / '1'
    if legacy.exists() and not new_root.exists():
        new_root.parent.mkdir(parents=True, exist_ok=True)
        legacy.rename(new_root)

    if (settings.data_dir / 'projects' / '1').exists():
        if conn.execute('SELECT id FROM projects WHERE id = 1').fetchone() is None:
            admin = conn.execute("SELECT id FROM users WHERE role='admin'").fetchone()
            owner_id = admin['id'] if admin else 1
            conn.execute(
                'INSERT OR IGNORE INTO projects (id, name, owner_id, created_at) VALUES (1,?,?,?)',
                ('My Diagrams', owner_id, datetime.now(UTC).isoformat()),
            )


def _seed_admin(conn: sqlite3.Connection) -> None:
    if conn.execute('SELECT COUNT(*) as n FROM users').fetchone()['n'] > 0:
        return
    email = settings.admin_email
    if not email:
        raise RuntimeError(
            'Users table is empty and PLANTPAD_ADMIN_EMAIL is not set. '
            'Set PLANTPAD_ADMIN_EMAIL (and optionally PLANTPAD_ADMIN_PASSWORD) to bootstrap.'
        )
    from passlib.context import CryptContext
    pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')
    now = datetime.now(UTC).isoformat()
    pw_hash = pwd_ctx.hash(settings.admin_password) if settings.admin_password else None
    conn.execute(
        'INSERT INTO users (email, password_hash, role, planty_enabled, created_at) VALUES (?,?,?,1,?)',
        (email, pw_hash, 'admin', now),
    )
    admin_id = conn.execute('SELECT id FROM users WHERE email=?', (email,)).fetchone()['id']
    conn.execute(
        'INSERT INTO projects (name, owner_id, created_at) VALUES (?,?,?)',
        ('My Diagrams', admin_id, now),
    )
