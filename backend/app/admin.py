import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from passlib.context import CryptContext
from pydantic import BaseModel

from .auth import require_admin, get_current_user
from .config import settings
from .database import get_db
from .email import send_welcome_password, send_welcome_google_only
from .models import StorageOverview, UserStorageStats, InviteRequest, InviteResponse, UserResponse
from .security import resolve_workspace_file

router = APIRouter(prefix='/api/admin', tags=['admin'])
_pwd_ctx = CryptContext(schemes=['bcrypt'], deprecated='auto')


def _dir_stats(dirpath: Path) -> tuple[int, int]:
    """Returns (file_count, total_bytes) for a directory, ignoring hidden files."""
    if not dirpath.exists():
        return 0, 0
    files = [f for f in dirpath.rglob('*') if f.is_file() and not f.name.startswith('.')]
    return len(files), sum(f.stat().st_size for f in files)


@router.get('/storage', response_model=StorageOverview)
def storage_overview(admin: dict = Depends(require_admin)) -> StorageOverview:
    # Storage lives under data/projects/<project_id>/diagrams/ (not
    # data/users/<uid>/diagrams as the original implementation assumed).
    # A user's stats are aggregated across every project they OWN — we
    # deliberately ignore project_members so each file counts toward exactly
    # one user (the owner) and the totals add up.
    result: list[UserStorageStats] = []
    with get_db() as conn:
        user_rows = conn.execute(
            'SELECT id, email, display_name FROM users ORDER BY id'
        ).fetchall()
        project_rows = conn.execute(
            'SELECT id, owner_id FROM projects'
        ).fetchall()
    projects_by_owner: dict[int, list[int]] = {}
    for r in project_rows:
        projects_by_owner.setdefault(int(r['owner_id']), []).append(int(r['id']))
    for u in user_rows:
        uid = int(u['id'])
        files = 0
        total_bytes = 0
        for pid in projects_by_owner.get(uid, []):
            f, b = _dir_stats(settings.projects_diagrams_dir(pid))
            files += f
            total_bytes += b
        result.append(UserStorageStats(
            user_id=uid,
            email=u['email'],
            display_name=u['display_name'],
            file_count=files,
            total_bytes=total_bytes,
        ))
    total = sum(u.total_bytes for u in result)
    return StorageOverview(users=result, total_bytes=total)


@router.get('/files', response_model=list)
def admin_list_files(user_id: int, admin: dict = Depends(require_admin)) -> list:
    """Return the workspace file tree for any user."""
    from .workspace import list_tree_for_user
    return list_tree_for_user(user_id)


@router.delete('/files')
def admin_delete_file(user_id: int, path: str, admin: dict = Depends(require_admin)) -> dict:
    from .workspace import delete_file_for_user
    delete_file_for_user(user_id, path)
    return {'ok': True}


@router.delete('/folders')
def admin_delete_folder(user_id: int, path: str, admin: dict = Depends(require_admin)) -> dict:
    from .workspace import _resolve_admin_path
    _, target = _resolve_admin_path(user_id, path)
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail='Folder not found')
    shutil.rmtree(target)
    return {'ok': True}


class PlantyToggleRequest(BaseModel):
    planty_enabled: bool


class AppSettingRequest(BaseModel):
    value: str


def _get_setting(key: str, default: str = '') -> str:
    with get_db() as conn:
        row = conn.execute('SELECT value FROM app_settings WHERE key = ?', (key,)).fetchone()
    return row['value'] if row else default


def _set_setting(key: str, value: str) -> None:
    with get_db() as conn:
        conn.execute(
            'INSERT INTO app_settings (key, value) VALUES (?, ?) '
            'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
            (key, value),
        )


@router.get('/settings')
def list_settings(admin: dict = Depends(require_admin)) -> dict:
    from .config import settings as cfg
    return {
        'byok_planty_enabled': _get_setting('byok_planty_enabled', '0') == '1',
        # Sprint 11 — billing kill-switch. Even when Stripe is configured
        # via env vars, the admin must explicitly enable it before any
        # plan limits fire or any Stripe call is made. Default off.
        'billing_enabled': _get_setting('billing_enabled', '0') == '1',
        # Reflect the env-level config so the admin UI can show whether
        # the Stripe keys are present at all (otherwise the toggle is a
        # no-op — enabling without keys still won't activate billing).
        'billing_stripe_configured': bool(cfg.stripe_secret_key and cfg.stripe_price_id_pro),
    }


@router.put('/settings/byok_planty')
def set_byok_planty(payload: AppSettingRequest, admin: dict = Depends(require_admin)) -> dict:
    enabled = payload.value in ('1', 'true', 'on')
    _set_setting('byok_planty_enabled', '1' if enabled else '0')
    return {'byok_planty_enabled': enabled}


@router.put('/settings/billing_enabled')
def set_billing_enabled(payload: AppSettingRequest, admin: dict = Depends(require_admin)) -> dict:
    """Admin kill-switch for paid features. Independent of the
    `PLANTPAD_STRIPE_*` env vars: both must be true for billing to fire."""
    enabled = payload.value in ('1', 'true', 'on')
    _set_setting('billing_enabled', '1' if enabled else '0')
    return {'billing_enabled': enabled}


def is_billing_admin_enabled() -> bool:
    """Read the admin-set billing toggle. Other modules use this together
    with the env-var presence check before touching Stripe."""
    return _get_setting('billing_enabled', '0') == '1'


@router.get('/users', response_model=list[UserResponse])
def list_users(admin: dict = Depends(require_admin)) -> list[UserResponse]:
    with get_db() as conn:
        rows = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled, avatar_url, '
            'plan, subscription_status, plan_renews_at, last_login, created_at '
            'FROM users ORDER BY id'
        ).fetchall()
    return [
        UserResponse(
            id=r['id'],
            email=r['email'],
            display_name=r['display_name'],
            role=r['role'],
            planty_enabled=bool(r['planty_enabled'] or 0),
            avatar_url=r['avatar_url'],
            plan=r['plan'] or 'free',
            subscription_status=r['subscription_status'],
            plan_renews_at=r['plan_renews_at'],
            last_login=r['last_login'],
            created_at=r['created_at'],
        )
        for r in rows
    ]


@router.post('/users/invite', response_model=InviteResponse, status_code=201)
def invite_user(payload: InviteRequest, admin: dict = Depends(require_admin)) -> InviteResponse:
    email = payload.email.lower().strip()
    if not email or '@' not in email:
        raise HTTPException(status_code=400, detail='Valid email required')
    now = datetime.now(timezone.utc).isoformat()

    if payload.password:
        # Flow B: admin sets initial password. Create user immediately, send welcome email.
        with get_db() as conn:
            existing = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail='A user with this email already exists')
            # Wipe any stale invite row for this email so re-inviting after delete works.
            conn.execute('DELETE FROM invites WHERE lower(email) = ?', (email,))
            conn.execute(
                'INSERT INTO users (email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
                (email, None, _pwd_ctx.hash(payload.password), payload.role, now),
            )
            user_id = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()['id']
        send_welcome_password(email, payload.password)
        return InviteResponse(id=user_id, email=email, role=payload.role, token='', accepted=True)

    # Flow A: email-only invite. Generate token, user picks Google or password on accept.
    token = secrets.token_urlsafe(32)
    with get_db() as conn:
        existing_user = conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone()
        if existing_user:
            raise HTTPException(status_code=409, detail='A user with this email already exists')
        existing_invite = conn.execute(
            'SELECT id, accepted_at FROM invites WHERE lower(email) = ?', (email,)
        ).fetchone()
        if existing_invite and existing_invite['accepted_at'] is None:
            raise HTTPException(status_code=409, detail='Invite already exists for this email')
        # Replace any orphaned accepted-invite row (user was deleted) with a fresh invite.
        if existing_invite:
            conn.execute('DELETE FROM invites WHERE id = ?', (existing_invite['id'],))
        conn.execute(
            'INSERT INTO invites (email, token, role, created_at) VALUES (?, ?, ?, ?)',
            (email, token, payload.role, now)
        )
        row = conn.execute('SELECT id FROM invites WHERE token = ?', (token,)).fetchone()
    send_welcome_google_only(email, accept_token=token)
    return InviteResponse(id=row['id'], email=email, role=payload.role, token=token, accepted=False)


class SetPlanRequest(BaseModel):
    plan: str  # 'free' | 'pro' | 'team'
    duration_days: int | None = None  # None = lifetime / no renews_at change


class SetRoleRequest(BaseModel):
    role: str  # 'user' | 'admin'


def _user_to_response(row) -> UserResponse:
    """Shared row→response helper so per-user PATCH endpoints all return
    the same shape `list_users` does."""
    return UserResponse(
        id=row['id'],
        email=row['email'],
        display_name=row['display_name'],
        role=row['role'],
        planty_enabled=bool(row['planty_enabled'] or 0),
        avatar_url=row['avatar_url'] if 'avatar_url' in row.keys() else None,
        plan=row['plan'] if 'plan' in row.keys() else 'free',
        subscription_status=row['subscription_status'] if 'subscription_status' in row.keys() else None,
        plan_renews_at=row['plan_renews_at'] if 'plan_renews_at' in row.keys() else None,
        last_login=row['last_login'] if 'last_login' in row.keys() else None,
        created_at=row['created_at'] if 'created_at' in row.keys() else None,
    )


@router.patch('/users/{user_id}/plan', response_model=UserResponse)
def set_user_plan(user_id: int, payload: SetPlanRequest, admin: dict = Depends(require_admin)) -> UserResponse:
    """Admin override: set a user's plan directly without going through
    Stripe. Useful for friends-and-family Pro grants, comp accounts, or
    fixing a stuck subscription state."""
    from .privacy import record_audit
    record_audit(admin, 'admin.user.set_plan', target_type='user', target_id=user_id,
                 details={'plan': payload.plan, 'duration_days': payload.duration_days})
    if payload.plan not in ('free', 'pro', 'team'):
        raise HTTPException(status_code=400, detail='Invalid plan')
    renews_at: str | None = None
    sub_status = 'active' if payload.plan != 'free' else 'canceled'
    if payload.plan != 'free' and payload.duration_days and payload.duration_days > 0:
        from datetime import timedelta
        renews_at = (datetime.now(timezone.utc) + timedelta(days=payload.duration_days)).isoformat()
    with get_db() as conn:
        row = conn.execute('SELECT id FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        conn.execute(
            'UPDATE users SET plan = ?, subscription_status = ?, plan_renews_at = ? WHERE id = ?',
            (payload.plan, sub_status, renews_at, user_id),
        )
        updated = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled, avatar_url, plan, '
            'subscription_status, plan_renews_at, last_login, created_at '
            'FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    return _user_to_response(updated)


@router.patch('/users/{user_id}/role', response_model=UserResponse)
def set_user_role(user_id: int, payload: SetRoleRequest, admin: dict = Depends(require_admin)) -> UserResponse:
    """Promote / demote between user and admin. Guards against demoting
    the last admin — there must always be at least one to manage settings."""
    if payload.role not in ('user', 'admin'):
        raise HTTPException(status_code=400, detail='Invalid role')
    with get_db() as conn:
        row = conn.execute('SELECT role FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        if row['role'] == 'admin' and payload.role != 'admin':
            n_admins = conn.execute(
                "SELECT COUNT(*) AS n FROM users WHERE role = 'admin'",
            ).fetchone()['n']
            if n_admins <= 1:
                raise HTTPException(status_code=400, detail="Can't demote the only remaining admin")
        conn.execute('UPDATE users SET role = ? WHERE id = ?', (payload.role, user_id))
        updated = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled, avatar_url, plan, '
            'subscription_status, plan_renews_at, last_login, created_at '
            'FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    return _user_to_response(updated)


# ── Redemption codes — admin generates, users redeem via /api/billing/redeem.

class RedemptionCodeRequest(BaseModel):
    plan: str  # 'pro' | 'team'
    duration_days: int | None = 30
    max_uses: int = 1
    expires_at: str | None = None  # ISO timestamp
    note: str | None = None
    custom_code: str | None = None  # Admin can pick a memorable code


class RedemptionCodeOut(BaseModel):
    code: str
    plan: str
    duration_days: int | None
    max_uses: int
    used_count: int
    expires_at: str | None
    revoked: bool
    created_at: str
    note: str | None


@router.post('/redemption-codes', response_model=RedemptionCodeOut, status_code=201)
def create_redemption_code(payload: RedemptionCodeRequest, admin: dict = Depends(require_admin)) -> RedemptionCodeOut:
    if payload.plan not in ('pro', 'team'):
        raise HTTPException(status_code=400, detail='Invalid plan')
    from .privacy import record_audit
    record_audit(admin, 'admin.code.create', target_type='redemption_code',
                 details={'plan': payload.plan, 'duration_days': payload.duration_days, 'max_uses': payload.max_uses})
    code = (payload.custom_code or secrets.token_urlsafe(8)).strip()
    if not code:
        raise HTTPException(status_code=400, detail='Code may not be empty')
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        existing = conn.execute('SELECT code FROM redemption_codes WHERE code = ?', (code,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail='Code already exists')
        conn.execute(
            'INSERT INTO redemption_codes (code, plan, duration_days, max_uses, expires_at, '
            'created_by, created_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            (code, payload.plan, payload.duration_days, max(1, int(payload.max_uses)),
             payload.expires_at, admin['id'], now, payload.note),
        )
        row = conn.execute('SELECT * FROM redemption_codes WHERE code = ?', (code,)).fetchone()
    return _code_to_out(row)


def _code_to_out(row) -> RedemptionCodeOut:
    return RedemptionCodeOut(
        code=row['code'], plan=row['plan'],
        duration_days=row['duration_days'], max_uses=row['max_uses'],
        used_count=row['used_count'], expires_at=row['expires_at'],
        revoked=bool(row['revoked']), created_at=row['created_at'],
        note=row['note'],
    )


@router.get('/redemption-codes', response_model=list[RedemptionCodeOut])
def list_redemption_codes(admin: dict = Depends(require_admin)) -> list[RedemptionCodeOut]:
    with get_db() as conn:
        rows = conn.execute('SELECT * FROM redemption_codes ORDER BY created_at DESC').fetchall()
    return [_code_to_out(r) for r in rows]


@router.delete('/redemption-codes/{code}')
def revoke_redemption_code(code: str, admin: dict = Depends(require_admin)) -> dict:
    with get_db() as conn:
        row = conn.execute('SELECT code FROM redemption_codes WHERE code = ?', (code,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Code not found')
        conn.execute('UPDATE redemption_codes SET revoked = 1 WHERE code = ?', (code,))
    return {'ok': True, 'code': code}


@router.patch('/users/{user_id}/planty', response_model=UserResponse)
def toggle_planty(user_id: int, payload: PlantyToggleRequest, admin: dict = Depends(require_admin)) -> UserResponse:
    with get_db() as conn:
        row = conn.execute('SELECT id FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        conn.execute(
            'UPDATE users SET planty_enabled = ? WHERE id = ?',
            (1 if payload.planty_enabled else 0, user_id),
        )
        updated = conn.execute(
            'SELECT id, email, display_name, role, planty_enabled FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    return UserResponse(
        id=updated['id'],
        email=updated['email'],
        display_name=updated['display_name'],
        role=updated['role'],
        planty_enabled=bool(updated['planty_enabled'] or 0),
    )


@router.get('/users/invites', response_model=list[InviteResponse])
def list_invites(admin: dict = Depends(require_admin)) -> list[InviteResponse]:
    with get_db() as conn:
        rows = conn.execute('SELECT id, email, role, token, accepted_at FROM invites ORDER BY id DESC').fetchall()
    return [InviteResponse(id=r['id'], email=r['email'], role=r['role'], token=r['token'], accepted=r['accepted_at'] is not None) for r in rows]


@router.delete('/users/invites/{invite_id}')
def delete_invite(invite_id: int, admin: dict = Depends(require_admin)) -> dict:
    with get_db() as conn:
        row = conn.execute('SELECT id, accepted_at FROM invites WHERE id = ?', (invite_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Invite not found')
        if row['accepted_at'] is not None:
            raise HTTPException(status_code=400, detail='Invite was already accepted; delete the user instead')
        conn.execute('DELETE FROM invites WHERE id = ?', (invite_id,))
    return {'ok': True}


@router.post('/users/invites/{invite_id}/resend', response_model=InviteResponse)
def resend_invite(invite_id: int, admin: dict = Depends(require_admin)) -> InviteResponse:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, role, token, accepted_at FROM invites WHERE id = ?',
            (invite_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Invite not found')
        if row['accepted_at'] is not None:
            raise HTTPException(status_code=400, detail='Invite was already accepted')
    send_welcome_google_only(row['email'], accept_token=row['token'])
    return InviteResponse(id=row['id'], email=row['email'], role=row['role'], token=row['token'], accepted=False)


@router.delete('/users/{user_id}')
def delete_user(user_id: int, admin: dict = Depends(require_admin)) -> dict:
    if user_id == admin['id']:
        raise HTTPException(status_code=400, detail='Cannot delete your own account')
    with get_db() as conn:
        row = conn.execute('SELECT id, email FROM users WHERE id = ?', (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='User not found')
        conn.execute('DELETE FROM users WHERE id = ?', (user_id,))
        # Clean up any invite rows for this email so the address can be re-invited later.
        conn.execute('DELETE FROM invites WHERE lower(email) = ?', (row['email'].lower(),))
    user_dir = settings.data_dir / 'users' / str(user_id)
    if user_dir.exists():
        shutil.rmtree(user_dir)
    from .privacy import record_audit
    record_audit(admin, 'admin.user.delete', target_type='user', target_id=user_id,
                 details={'email': row['email']})
    return {'ok': True}


@router.get('/users/search', response_model=list[UserResponse])
def search_users(q: str = '', user: dict = Depends(get_current_user)) -> list[UserResponse]:
    """Any authenticated user can search for other users (for sharing styles)."""
    pattern = f'%{q.lower()}%'
    with get_db() as conn:
        rows = conn.execute(
            'SELECT id, email, display_name, role, avatar_url FROM users WHERE lower(email) LIKE ? OR lower(coalesce(display_name,"")) LIKE ? ORDER BY display_name, email LIMIT 20',
            (pattern, pattern)
        ).fetchall()
    return [UserResponse(**dict(r)) for r in rows]
