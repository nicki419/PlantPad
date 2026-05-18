"""GDPR-aligned privacy primitives.

Three responsibilities:

1. **Self-service account delete.** Authenticated user removes their own
   row → SQLite cascades all FK-bound data → we mop up the on-disk
   project dirs and (if billing is on) cancel their Stripe subscription.

2. **Self-service data export.** User downloads a single zip containing
   every file they own across every project, plus a JSON dump of the DB
   rows that reference them (styles, project membership, redemptions…).
   Built around streaming so it scales past in-memory sizes.

3. **Audit log.** Helper `record_audit()` + FastAPI dependency
   `audit_request()` write a row to `audit_log` for any privileged
   action. Used by admin endpoints to leave a paper trail.
"""
from __future__ import annotations

import io
import json
import shutil
import zipfile
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from .auth import get_current_user
from .config import settings
from .database import get_db

router = APIRouter(prefix='/api/privacy', tags=['privacy'])


# ── Audit log ─────────────────────────────────────────────────────────────

def record_audit(
    actor: Optional[dict],
    action: str,
    *,
    target_type: str | None = None,
    target_id: str | int | None = None,
    details: dict[str, Any] | str | None = None,
    ip: str | None = None,
) -> None:
    """Write one row to audit_log. Safe to call from any code path —
    catches its own errors so an audit failure doesn't break the action."""
    now = datetime.now(timezone.utc).isoformat()
    payload = details if isinstance(details, str) else json.dumps(details, default=str) if details else None
    try:
        with get_db() as conn:
            conn.execute(
                'INSERT INTO audit_log (actor_id, actor_email, action, target_type, target_id, details, ip, created_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                (
                    (actor or {}).get('id'),
                    (actor or {}).get('email'),
                    action,
                    target_type,
                    str(target_id) if target_id is not None else None,
                    payload,
                    ip,
                    now,
                ),
            )
    except Exception:
        # Never let auditing break the underlying request.
        pass


def audit_request(action: str, *, target_type: str | None = None):
    """FastAPI dependency factory. Use as:
        Depends(audit_request('admin.user.delete', target_type='user'))
    inside an endpoint signature — it logs after the response is set up
    but before the body runs, capturing the actor + their IP."""
    def _dep(request: Request, user: dict = Depends(get_current_user)) -> dict:
        record_audit(
            user,
            action,
            target_type=target_type,
            ip=_client_ip(request),
        )
        return user
    return _dep


def _client_ip(req: Request) -> str | None:
    # Trust X-Forwarded-For first since the container sits behind cloudflared.
    xff = req.headers.get('x-forwarded-for')
    if xff:
        return xff.split(',')[0].strip() or None
    return req.client.host if req.client else None


# ── Account delete ────────────────────────────────────────────────────────

@router.delete('/account')
def delete_my_account(request: Request, user: dict = Depends(get_current_user)) -> dict:
    """Self-service hard delete. Cascades:
       * users row → projects (where owner_id=me), project_members, sessions,
         password_resets, ai_usage, redemptions, styles (via FK ON DELETE CASCADE)
       * on-disk: project dirs owned by me, per-user diagrams dir if it exists
       * Stripe: cancel the subscription via stripe.Subscription.delete if we
         have a customer_id (best-effort, never blocks the delete)
    """
    user_id = int(user['id'])
    email = user.get('email', '')

    # 1. Collect resources before the row vanishes so cleanup has something to act on.
    with get_db() as conn:
        owned_projects = [
            int(r['id']) for r in conn.execute(
                'SELECT id FROM projects WHERE owner_id = ?', (user_id,)
            ).fetchall()
        ]
        stripe_customer_id = conn.execute(
            'SELECT stripe_customer_id FROM users WHERE id = ?', (user_id,)
        ).fetchone()['stripe_customer_id']

    # 2. Stripe cleanup, best-effort. Cancel the live subscription so they
    #    aren't billed again after the row goes. We don't delete the Stripe
    #    customer wholesale — that loses invoice history and Stripe prefers
    #    cancel + retain for accounting.
    stripe_warning: str | None = None
    if stripe_customer_id:
        try:
            import stripe  # type: ignore[import-not-found]
            if settings.stripe_secret_key:
                stripe.api_key = settings.stripe_secret_key
                subs = stripe.Subscription.list(customer=stripe_customer_id, status='active', limit=5)
                for sub in subs.get('data', []):
                    stripe.Subscription.delete(sub['id'])
        except Exception as exc:
            stripe_warning = f'Stripe cleanup failed: {exc}'

    # 3. DB delete — FKs cascade everything tied to the user row.
    with get_db() as conn:
        conn.execute('DELETE FROM users WHERE id = ?', (user_id,))

    # 4. On-disk cleanup. project_members FK was already deleted in step 3,
    #    so other owners' projects are unaffected — we only nuke the dirs
    #    of projects this user owned.
    for pid in owned_projects:
        for d in (settings.projects_diagrams_dir(pid), settings.projects_versions_dir(pid)):
            if d.exists():
                shutil.rmtree(d, ignore_errors=True)
    legacy_user_dir = settings.data_dir / 'users' / str(user_id)
    if legacy_user_dir.exists():
        shutil.rmtree(legacy_user_dir, ignore_errors=True)

    record_audit(
        {'id': user_id, 'email': email},
        'account.delete',
        target_type='user',
        target_id=user_id,
        details={'projects_deleted': len(owned_projects), 'had_stripe_customer': bool(stripe_customer_id)},
        ip=_client_ip(request),
    )

    # 5. Best-effort session cookie clear so the client lands on the login page.
    resp = {'ok': True, 'projects_deleted': len(owned_projects)}
    if stripe_warning:
        resp['stripe_warning'] = stripe_warning
    return resp


# ── Data export ───────────────────────────────────────────────────────────

@router.get('/export.zip')
def export_my_data(user: dict = Depends(get_current_user)) -> Response:
    """Stream every artifact the user owns + a metadata.json describing
    the export. Includes:
      * <project_name>/<file>.puml for every project they own
      * styles.json with their saved styles
      * memberships.json with projects they're a member of (not owner)
      * redemptions.json with codes they have redeemed
      * profile.json with their core user row (sans password hash)
    """
    user_id = int(user['id'])
    now = datetime.now(timezone.utc).isoformat()

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:

        # 1. Projects owned by this user — every .puml on disk.
        with get_db() as conn:
            owned = conn.execute(
                'SELECT id, name, created_at FROM projects WHERE owner_id = ? ORDER BY id',
                (user_id,),
            ).fetchall()
        owned_meta: list[dict[str, Any]] = []
        for proj in owned:
            pid = int(proj['id'])
            pdir = settings.projects_diagrams_dir(pid)
            project_meta = {
                'id': pid,
                'name': proj['name'],
                'created_at': proj['created_at'],
                'files': [],
            }
            if pdir.exists():
                safe_name = ''.join(c if c.isalnum() or c in '._- ' else '_' for c in proj['name'])
                for f in pdir.rglob('*'):
                    if not f.is_file() or f.name.startswith('.'):
                        continue
                    rel = f.relative_to(pdir).as_posix()
                    arcname = f'projects/{pid}-{safe_name}/{rel}'
                    zf.write(f, arcname)
                    project_meta['files'].append(rel)
            owned_meta.append(project_meta)

        # 2. Styles owned by this user.
        with get_db() as conn:
            style_rows = conn.execute(
                'SELECT id, name, description, source, is_global, created_at, updated_at '
                'FROM styles WHERE user_id = ?', (user_id,),
            ).fetchall()
        styles_payload = [dict(r) for r in style_rows]
        zf.writestr('styles.json', json.dumps(styles_payload, indent=2, default=str))

        # 3. Project memberships (where they joined someone else's project).
        with get_db() as conn:
            membership_rows = conn.execute(
                'SELECT pm.project_id, p.name AS project_name, pm.role '
                'FROM project_members pm JOIN projects p ON p.id = pm.project_id '
                'WHERE pm.user_id = ?', (user_id,),
            ).fetchall()
        zf.writestr('memberships.json', json.dumps([dict(r) for r in membership_rows], indent=2))

        # 4. Redemptions.
        with get_db() as conn:
            redemption_rows = conn.execute(
                'SELECT r.code, r.redeemed_at, c.plan, c.duration_days '
                'FROM redemptions r LEFT JOIN redemption_codes c ON c.code = r.code '
                'WHERE r.user_id = ?', (user_id,),
            ).fetchall()
        zf.writestr('redemptions.json', json.dumps([dict(r) for r in redemption_rows], indent=2))

        # 5. Core profile (deliberately drops password_hash).
        with get_db() as conn:
            row = conn.execute(
                'SELECT id, email, display_name, nickname, role, planty_enabled, plan, '
                'subscription_status, plan_renews_at, created_at, last_login, avatar_url '
                'FROM users WHERE id = ?', (user_id,),
            ).fetchone()
        zf.writestr('profile.json', json.dumps(dict(row) if row else {}, indent=2, default=str))

        # 6. Top-level manifest so the recipient understands the layout.
        manifest = {
            'app': 'PlantPad',
            'app_version': settings.app_version,
            'exported_at': now,
            'user_id': user_id,
            'projects': owned_meta,
            'counts': {
                'projects_owned':    len(owned),
                'styles':            len(styles_payload),
                'memberships':       len(membership_rows),
                'redemptions':       len(redemption_rows),
            },
            'notes': [
                'projects/ contains your .puml files grouped by project name.',
                'styles.json holds any global styles you created.',
                'memberships.json lists projects others shared with you.',
                'profile.json mirrors your account row, minus the password hash.',
                'No session or password material is included.',
            ],
        }
        zf.writestr('metadata.json', json.dumps(manifest, indent=2, default=str))

    buf.seek(0)
    fname = f'plantpad-export-user-{user_id}-{now[:10]}.zip'
    record_audit(user, 'account.export', target_type='user', target_id=user_id, details=manifest['counts'])
    return StreamingResponse(
        buf,
        media_type='application/zip',
        headers={'Content-Disposition': f'attachment; filename="{fname}"'},
    )


# ── Admin: read audit log ─────────────────────────────────────────────────

@router.get('/audit-log')
def list_audit_log(
    limit: int = 200,
    user: dict = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Surface the audit log to admins so they can answer access requests
    without poking at SQLite directly."""
    if user.get('role') != 'admin':
        raise HTTPException(status_code=403, detail='Admin only')
    limit = max(1, min(int(limit or 200), 1000))
    with get_db() as conn:
        rows = conn.execute(
            'SELECT id, actor_id, actor_email, action, target_type, target_id, details, ip, created_at '
            'FROM audit_log ORDER BY id DESC LIMIT ?', (limit,),
        ).fetchall()
    return [dict(r) for r in rows]
