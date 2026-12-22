import sqlite3
import logging
from datetime import datetime, timezone
from contextlib import contextmanager
from .config import settings

logger = logging.getLogger(__name__)

OAUTH_TABLES = (
    """CREATE TABLE IF NOT EXISTS oauth_states (
        state         TEXT PRIMARY KEY,
        provider      TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        nonce         TEXT NOT NULL,
        created_at    TEXT NOT NULL,
        expires_at    TEXT NOT NULL,
        consumed_at   TEXT
    )""",
    """CREATE TABLE IF NOT EXISTS user_oauth_tokens (
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider      TEXT NOT NULL,
        access_token  TEXT,
        refresh_token TEXT,
        id_token      TEXT,
        token_type    TEXT,
        scope         TEXT,
        expires_at    TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        PRIMARY KEY (user_id, provider)
    )""",
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    email        TEXT NOT NULL UNIQUE,
    display_name TEXT,
    nickname     TEXT,
    password_hash TEXT,
    google_id    TEXT UNIQUE,
    microsoft_id TEXT,
    role         TEXT NOT NULL DEFAULT 'user',
    created_at   TEXT NOT NULL,
    last_login   TEXT
);
CREATE TABLE IF NOT EXISTS user_emails (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(email COLLATE NOCASE)
);
CREATE INDEX IF NOT EXISTS idx_user_emails_user ON user_emails(user_id);
CREATE TABLE IF NOT EXISTS invites (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    email        TEXT NOT NULL UNIQUE,
    token        TEXT NOT NULL UNIQUE,
    role         TEXT NOT NULL DEFAULT 'user',
    created_at   TEXT NOT NULL,
    accepted_at  TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'web',
    revoked_at   TEXT,
    last_seen_at TEXT,
    user_agent   TEXT,
    ttl_seconds  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS projects (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    archived_at TEXT
);
CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS styles (
    id           TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL,
    name         TEXT NOT NULL,
    description  TEXT,
    classes      TEXT,
    source       TEXT NOT NULL,
    is_global    INTEGER NOT NULL DEFAULT 0,
    share_token  TEXT UNIQUE,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS plantuml_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    version TEXT NOT NULL,
    display_name TEXT NOT NULL,
    file_name TEXT NOT NULL UNIQUE,
    sha256 TEXT,
    source_url TEXT,
    is_legacy INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    supports_latex INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plantuml_versions_legacy
    ON plantuml_versions(is_legacy) WHERE is_legacy = 1;
CREATE TABLE IF NOT EXISTS style_shares (
    style_id     TEXT NOT NULL REFERENCES styles(id) ON DELETE CASCADE,
    shared_with  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (style_id, shared_with)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
""" + ';\n'.join(OAUTH_TABLES) + ';\n'

def _db_path() -> str:
    return str(settings.data_dir / 'auth.db')

@contextmanager
def get_db():
    conn = sqlite3.connect(_db_path())
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys = ON')
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def find_user_by_email(conn: sqlite3.Connection, email: str) -> sqlite3.Row | None:
    email = email.strip().lower()
    return conn.execute('''
        SELECT * FROM users
        WHERE email = ? COLLATE NOCASE
           OR id = (SELECT user_id FROM user_emails WHERE email = ? COLLATE NOCASE)
        ORDER BY (email = ? COLLATE NOCASE) DESC, id LIMIT 1
    ''', (email, email, email)).fetchone()


def init_db(*, migrate_legacy: bool = True) -> None:
    """Create the schema. ``migrate_legacy`` bootstraps the default user's project.

    The web app wants the 'My Diagrams' project on first boot, so the default is
    on. Read-only consumers (the MCP server) pass ``migrate_legacy=False`` so
    opening a database never creates a project behind the user's back.
    """
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    with get_db() as conn:
        conn.executescript(SCHEMA)
        _ensure_columns(conn)
        _seed_admin(conn)
        conn.execute('''
            INSERT OR IGNORE INTO user_emails (user_id, email, created_at)
            SELECT id, lower(email), created_at FROM users ORDER BY id
        ''')
        if migrate_legacy:
            _migrate_default_user_project(conn)
        from .plantuml_versions import seed_plantuml_versions
        seed_plantuml_versions(conn)


def _seed_admin(conn: sqlite3.Connection) -> None:
    """Create the first admin from PLANTPAD_ADMIN_EMAIL on an empty install.

    A password is optional: Google-only installs bootstrap a password-less admin
    that the OAuth callback can then claim, and the owner sets a password later
    from the profile page. Without an email there is nothing to create, so say so
    loudly instead of booting into a state where nobody can sign in.
    """
    if conn.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n'] > 0:
        return
    email = (settings.admin_email or '').strip().lower()
    if not email:
        logger.warning(
            'No users and PLANTPAD_ADMIN_EMAIL is unset: PlantPad started with no '
            'account that can sign in.'
        )
        return

    password_hash = None
    if settings.admin_password:
        from passlib.context import CryptContext
        password_hash = CryptContext(schemes=['bcrypt'], deprecated='auto').hash(settings.admin_password)

    conn.execute(
        'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
        (email, 'Admin', password_hash, 'admin', datetime.now(timezone.utc).isoformat()),
    )
    logger.info('Bootstrapped admin account %s (password %s)', email, 'set' if password_hash else 'not set')


def ensure_default_project() -> None:
    with get_db() as conn:
        _migrate_default_user_project(conn)


def _ensure_columns(conn: sqlite3.Connection) -> None:
    user_cols = {row['name'] for row in conn.execute('PRAGMA table_info(users)').fetchall()}
    if 'display_name' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN display_name TEXT')
    if 'nickname' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN nickname TEXT')
    if 'google_id' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN google_id TEXT')
    if 'microsoft_id' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN microsoft_id TEXT')
    conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_microsoft_id '
                 'ON users(microsoft_id) WHERE microsoft_id IS NOT NULL')
    for statement in OAUTH_TABLES:
        conn.execute(statement)
    if 'avatar_url' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN avatar_url TEXT')

    # Password reset tokens (5-min hashed tokens, single-use)
    conn.execute('''
        CREATE TABLE IF NOT EXISTS password_resets (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token_hash   TEXT NOT NULL UNIQUE,
            created_at   TEXT NOT NULL,
            expires_at   TEXT NOT NULL,
            used_at      TEXT
        )
    ''')

    session_cols = {row['name'] for row in conn.execute('PRAGMA table_info(sessions)').fetchall()}
    if 'created_at' not in session_cols:
        conn.execute('ALTER TABLE sessions ADD COLUMN created_at TEXT')
    if 'kind' not in session_cols:
        conn.execute("ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'web'")
    if 'revoked_at' not in session_cols:
        conn.execute('ALTER TABLE sessions ADD COLUMN revoked_at TEXT')
    if 'last_seen_at' not in session_cols:
        conn.execute('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT')
    if 'user_agent' not in session_cols:
        conn.execute('ALTER TABLE sessions ADD COLUMN user_agent TEXT')
    if 'ttl_seconds' not in session_cols:
        conn.execute('ALTER TABLE sessions ADD COLUMN ttl_seconds INTEGER')

    project_cols = {row['name'] for row in conn.execute('PRAGMA table_info(projects)').fetchall()}
    if 'archived_at' not in project_cols:
        conn.execute('ALTER TABLE projects ADD COLUMN archived_at TEXT')
    if 'default_plantuml_version' not in project_cols:
        conn.execute('ALTER TABLE projects ADD COLUMN default_plantuml_version TEXT')

    style_cols = {row['name'] for row in conn.execute('PRAGMA table_info(styles)').fetchall()}
    if 'classes' not in style_cols:
        conn.execute('ALTER TABLE styles ADD COLUMN classes TEXT')


def _migrate_default_user_project(conn: sqlite3.Connection) -> None:
    """Ensure existing single-user data has a project container without deleting anything."""
    user = conn.execute(
        "SELECT id FROM users WHERE id = ? OR role = 'admin' ORDER BY id LIMIT 1",
        (settings.default_user_id,),
    ).fetchone()
    if user is None:
        return

    project = conn.execute(
        'SELECT id FROM projects WHERE owner_id = ? ORDER BY id LIMIT 1',
        (user['id'],),
    ).fetchone()
    if project is None:
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            'INSERT INTO projects (name, owner_id, created_at) VALUES (?, ?, ?)',
            ('My Diagrams', user['id'], now),
        )
        project_id = conn.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    else:
        project_id = project['id']

    legacy = settings.diagrams_dir
    project_root = settings.projects_diagrams_dir(project_id)
    if legacy.exists() and not project_root.exists():
        project_root.parent.mkdir(parents=True, exist_ok=True)
        try:
            legacy.rename(project_root)
        except OSError:
            import shutil
            shutil.copytree(legacy, project_root, dirs_exist_ok=True)
