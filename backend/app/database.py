import sqlite3
from datetime import datetime, timezone
from contextlib import contextmanager
from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    email        TEXT NOT NULL UNIQUE,
    display_name TEXT,
    nickname     TEXT,
    password_hash TEXT,
    google_id    TEXT UNIQUE,
    role         TEXT NOT NULL DEFAULT 'user',
    planty_enabled INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    last_login   TEXT
);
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
    expires_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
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
CREATE TABLE IF NOT EXISTS style_shares (
    style_id     TEXT NOT NULL REFERENCES styles(id) ON DELETE CASCADE,
    shared_with  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (style_id, shared_with)
);
CREATE TABLE IF NOT EXISTS project_shares (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    token          TEXT NOT NULL UNIQUE,
    access         TEXT NOT NULL CHECK(access IN ('viewer', 'editor')),
    password_hash  TEXT,
    expires_at     TEXT,
    created_by     INTEGER NOT NULL REFERENCES users(id),
    created_at     TEXT NOT NULL,
    revoked        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_project_shares_token   ON project_shares(token);
CREATE INDEX IF NOT EXISTS idx_project_shares_project ON project_shares(project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user   ON project_members(user_id);
"""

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

def init_db() -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    with get_db() as conn:
        conn.executescript(SCHEMA)
        _ensure_columns(conn)
        _migrate_default_user_project(conn)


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
    if 'planty_enabled' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN planty_enabled INTEGER NOT NULL DEFAULT 0')
    if 'avatar_url' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN avatar_url TEXT')
    # Sprint 11 — Stripe + plan tiers. Self-hosted instances without
    # STRIPE_SECRET_KEY env never read these columns; only multi-tenant
    # deploys with billing enabled actually enforce them. Default plan is
    # 'free' so new users on a billed instance hit the free tier.
    if 'plan' not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'")
    if 'stripe_customer_id' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN stripe_customer_id TEXT')
    if 'subscription_status' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN subscription_status TEXT')
    if 'plan_renews_at' not in user_cols:
        conn.execute('ALTER TABLE users ADD COLUMN plan_renews_at TEXT')

    # Daily AI-request counter for free-tier rate limiting. The `day` column
    # is YYYY-MM-DD; we reset the count whenever it'\''s older than today.
    conn.execute('''
        CREATE TABLE IF NOT EXISTS ai_usage (
            user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            day           TEXT NOT NULL,
            request_count INTEGER NOT NULL DEFAULT 0
        )
    ''')

    # Sprint 11 — Manual plan grants. Admin generates redemption codes the
    # user redeems via /api/billing/redeem (or shares with friends). Each
    # code carries a target plan + duration; redemption stamps that plan
    # onto the redeeming user with a renews_at set duration_days in the
    # future. `redemptions` is the join table so a single code can be
    # restricted to N uses and so we can audit who used what.
    conn.execute('''
        CREATE TABLE IF NOT EXISTS redemption_codes (
            code          TEXT PRIMARY KEY,
            plan          TEXT NOT NULL CHECK(plan IN ('pro', 'team')),
            duration_days INTEGER,
            max_uses      INTEGER NOT NULL DEFAULT 1,
            used_count    INTEGER NOT NULL DEFAULT 0,
            expires_at    TEXT,
            created_by    INTEGER NOT NULL REFERENCES users(id),
            created_at    TEXT NOT NULL,
            revoked       INTEGER NOT NULL DEFAULT 0,
            note          TEXT
        )
    ''')
    conn.execute('''
        CREATE TABLE IF NOT EXISTS redemptions (
            user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            code        TEXT NOT NULL REFERENCES redemption_codes(code) ON DELETE CASCADE,
            redeemed_at TEXT NOT NULL,
            PRIMARY KEY (user_id, code)
        )
    ''')

    # GDPR audit trail. Tracks privileged actions (admin endpoints, account
    # deletions, plan grants, code creations) so an operator can answer "who
    # did what" if a user files a data request. SET NULL on actor delete so
    # the row outlives a deleted admin — we still need to know the action
    # happened, just not who exactly. Trimmed periodically by ops; no TTL
    # baked in here.
    conn.execute('''
        CREATE TABLE IF NOT EXISTS audit_log (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
            actor_email TEXT,
            action     TEXT NOT NULL,
            target_type TEXT,
            target_id  TEXT,
            details    TEXT,
            ip         TEXT,
            created_at TEXT NOT NULL
        )
    ''')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_audit_actor   ON audit_log(actor_id)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_audit_action  ON audit_log(action)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)')

    # Error log. Every uncaught backend exception and every reported frontend
    # error lands here so the admin can debug what users hit. `error_code`
    # is a short hash of (message, stack-top) so identical errors cluster —
    # `occurrences` counts how many times that code has been seen.
    # `context` is a JSON blob: { url, source_excerpt, build, … } the
    # client / server attached, useful for reproducing.
    conn.execute('''
        CREATE TABLE IF NOT EXISTS error_log (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            error_code  TEXT NOT NULL,
            severity    TEXT NOT NULL DEFAULT 'error',
            origin      TEXT NOT NULL,
            user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
            user_email  TEXT,
            message     TEXT NOT NULL,
            stack       TEXT,
            url         TEXT,
            user_agent  TEXT,
            context     TEXT,
            ip          TEXT,
            created_at  TEXT NOT NULL,
            resolved_at TEXT
        )
    ''')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_errlog_code    ON error_log(error_code)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_errlog_user    ON error_log(user_id)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_errlog_created ON error_log(created_at)')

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

    # Track which share link each member joined through so revoking the
    # share can kick everyone who came in via it. NULL means the member
    # was added directly (via MemberModal) and isn't affected by share
    # revokes. ON DELETE SET NULL keeps the member row alive if the share
    # row itself is later deleted by the cleanup job.
    member_cols = {row['name'] for row in conn.execute('PRAGMA table_info(project_members)').fetchall()}
    if 'joined_via_share_id' not in member_cols:
        conn.execute('ALTER TABLE project_members ADD COLUMN joined_via_share_id INTEGER')
    if 'joined_at' not in member_cols:
        conn.execute('ALTER TABLE project_members ADD COLUMN joined_at TEXT')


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
