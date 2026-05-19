"""Error logging — backend exceptions + frontend reports.

Every uncaught backend exception (via the FastAPI exception middleware) and
every JS error / unhandled promise rejection the frontend POSTs to
`/api/errors` lands in `error_log`. Each entry carries:

  * `error_code`  short hash of (message, stack-top) so identical errors
                  cluster — admin sees one row per *kind* of failure with
                  an occurrence counter
  * `severity`    'error' | 'warning' | 'info'
  * `origin`      'backend' | 'frontend'
  * `user_id`     who hit it (NULL for anonymous / not logged in)
  * `context`     JSON blob with request path, browser, source excerpt
  * `stack`       Python traceback or JS stack, truncated

The admin endpoint at /api/admin/errors returns grouped + paginated rows
with copy-friendly formatting.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import traceback
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .auth import get_current_user, require_admin
from .database import get_db

logger = logging.getLogger('plantpad.errlog')

router = APIRouter(prefix='/api', tags=['errors'])

_STACK_TOP_RE = re.compile(r'^(?:\s+at\s+)?([^\s(]+).*?(?:\(([^)]+)\))?$', re.MULTILINE)


def _hash_code(message: str, stack: str) -> str:
    """6-char alphanumeric hash so identical errors cluster but log churn
    doesn't push every minor variation into its own bucket."""
    norm_msg = re.sub(r'\d+', 'N', (message or '').strip()[:200])
    # Pull the first frame of the stack — the bottom is usually framework
    # boilerplate that's identical across many errors. Top frame is the
    # actual call site that varies between bug-types.
    stack_top = ''
    if stack:
        for line in stack.split('\n')[:10]:
            line = line.strip()
            if not line or line in ('Traceback (most recent call last):',):
                continue
            stack_top = re.sub(r':\d+', ':N', line)
            break
    digest = hashlib.sha1(f'{norm_msg}|{stack_top}'.encode('utf-8')).hexdigest()
    # Make it pronounceable-ish: 6 hex chars in two groups for readability.
    return f'{digest[:3].upper()}-{digest[3:6].upper()}'


def _client_ip(req: Request) -> str | None:
    xff = req.headers.get('x-forwarded-for')
    if xff:
        return xff.split(',')[0].strip() or None
    return req.client.host if req.client else None


def record_error(
    *,
    origin: str,                          # 'backend' | 'frontend'
    message: str,
    stack: Optional[str] = None,
    severity: str = 'error',
    user: Optional[dict[str, Any]] = None,
    url: Optional[str] = None,
    user_agent: Optional[str] = None,
    context: Optional[dict[str, Any]] = None,
    ip: Optional[str] = None,
) -> str:
    """Insert one row. Returns the error_code so callers can surface it
    to the user ('please give the admin code AB1-2CD'). Never raises —
    a failure to log is logged to stdout but doesn't break the caller."""
    code = _hash_code(message, stack or '')
    now = datetime.now(timezone.utc).isoformat()
    ctx_json = None
    if context:
        try:
            ctx_json = json.dumps(context, default=str)[:8192]
        except Exception:
            ctx_json = None
    try:
        with get_db() as conn:
            conn.execute(
                'INSERT INTO error_log (error_code, severity, origin, user_id, user_email, '
                'message, stack, url, user_agent, context, ip, created_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (
                    code, severity, origin,
                    (user or {}).get('id'),
                    (user or {}).get('email'),
                    (message or '')[:4000],
                    (stack or '')[:16000],
                    (url or '')[:1000] if url else None,
                    (user_agent or '')[:500] if user_agent else None,
                    ctx_json,
                    ip,
                    now,
                ),
            )
    except Exception as exc:
        logger.warning('failed to write error_log row: %s', exc)
    return code


# ── FastAPI exception middleware ─────────────────────────────────────────


async def error_logging_middleware(request: Request, call_next):
    """Catch unhandled backend exceptions and log them. HTTP 4xx that the
    app raised intentionally (HTTPException) doesn't go here — those are
    handled by FastAPI's own logic and are not bugs."""
    try:
        response = await call_next(request)
        return response
    except HTTPException:
        raise
    except Exception as exc:
        # Try to attach the authenticated user if there is one. We can't
        # use Depends here, so reach for the cookie ourselves.
        user: Optional[dict[str, Any]] = None
        try:
            from .config import settings as _s
            from jose import jwt
            tok = request.cookies.get('plantpad_session')
            if tok and _s.jwt_secret:
                payload = jwt.decode(tok, _s.jwt_secret, algorithms=['HS256'])
                with get_db() as conn:
                    row = conn.execute(
                        'SELECT id, email FROM users WHERE id = ?',
                        (int(payload['sub']),),
                    ).fetchone()
                if row:
                    user = dict(row)
        except Exception:
            pass

        code = record_error(
            origin='backend',
            message=f'{type(exc).__name__}: {exc}',
            stack=''.join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            user=user,
            url=str(request.url),
            user_agent=request.headers.get('user-agent'),
            context={
                'method': request.method,
                'path': request.url.path,
                'query': str(request.url.query) if request.url.query else None,
            },
            ip=_client_ip(request),
        )
        # Tell the caller their code so they can include it when reporting.
        return JSONResponse(
            status_code=500,
            content={
                'detail': 'Server error',
                'error_code': code,
                'hint': f'Tell the admin code {code} when you report this.',
            },
        )


# ── Frontend error report endpoint ───────────────────────────────────────


class FrontendErrorReport(BaseModel):
    message: str
    stack: str | None = None
    severity: str | None = 'error'
    url: str | None = None
    context: dict[str, Any] | None = None


@router.post('/errors')
def report_frontend_error(
    request: Request,
    payload: FrontendErrorReport,
) -> dict[str, Any]:
    """The frontend POSTs here on uncaught errors / promise rejections /
    ErrorBoundary catches. Auth is *optional* — anonymous users hitting
    the login page can still report login-flow bugs."""
    user: dict | None = None
    # Best-effort auth attach — we don't fail anonymous reports.
    try:
        from .config import settings as _s
        from jose import jwt
        tok = request.cookies.get('plantpad_session')
        if tok and _s.jwt_secret:
            payload_jwt = jwt.decode(tok, _s.jwt_secret, algorithms=['HS256'])
            with get_db() as conn:
                row = conn.execute(
                    'SELECT id, email FROM users WHERE id = ?',
                    (int(payload_jwt['sub']),),
                ).fetchone()
            if row:
                user = dict(row)
    except Exception:
        pass

    sev = payload.severity if payload.severity in ('error', 'warning', 'info') else 'error'
    code = record_error(
        origin='frontend',
        message=payload.message,
        stack=payload.stack,
        severity=sev,
        user=user,
        url=payload.url,
        user_agent=request.headers.get('user-agent'),
        context=payload.context,
        ip=_client_ip(request),
    )
    return {'ok': True, 'error_code': code}


# ── Admin: list + resolve ────────────────────────────────────────────────


class ErrorLogRow(BaseModel):
    id: int
    error_code: str
    severity: str
    origin: str
    user_id: int | None
    user_email: str | None
    message: str
    stack: str | None
    url: str | None
    user_agent: str | None
    context: dict | str | None
    ip: str | None
    created_at: str
    resolved_at: str | None


class ErrorLogGroup(BaseModel):
    """One row per error_code with the latest example + occurrence count."""
    error_code: str
    severity: str
    origin: str
    message: str
    last_seen: str
    first_seen: str
    occurrences: int
    distinct_users: int
    sample: ErrorLogRow


@router.get('/admin/errors')
def list_errors(
    limit: int = 50,
    group: bool = True,
    severity: str | None = None,
    admin: dict = Depends(require_admin),
) -> dict[str, Any]:
    """Latest errors. With `group=true` (default) returns one row per
    error_code with the count + most recent example; with `group=false`
    returns the raw rows."""
    limit = max(1, min(int(limit or 50), 500))
    where = []
    params: list[Any] = []
    if severity in ('error', 'warning', 'info'):
        where.append('severity = ?'); params.append(severity)
    where_sql = (' WHERE ' + ' AND '.join(where)) if where else ''

    with get_db() as conn:
        if group:
            rows = conn.execute(
                'SELECT error_code, severity, origin, message, '
                'MAX(created_at) AS last_seen, MIN(created_at) AS first_seen, '
                'COUNT(*) AS occurrences, COUNT(DISTINCT user_id) AS distinct_users, '
                'MAX(id) AS sample_id '
                f'FROM error_log {where_sql} '
                'GROUP BY error_code ORDER BY MAX(created_at) DESC LIMIT ?',
                (*params, limit),
            ).fetchall()
            groups: list[dict[str, Any]] = []
            for r in rows:
                sample = conn.execute(
                    'SELECT * FROM error_log WHERE id = ?', (r['sample_id'],),
                ).fetchone()
                groups.append({
                    'error_code': r['error_code'], 'severity': r['severity'],
                    'origin': r['origin'], 'message': r['message'],
                    'last_seen': r['last_seen'], 'first_seen': r['first_seen'],
                    'occurrences': r['occurrences'], 'distinct_users': r['distinct_users'],
                    'sample': _row_to_dict(sample),
                })
            return {'groups': groups, 'mode': 'grouped'}
        else:
            rows = conn.execute(
                f'SELECT * FROM error_log {where_sql} ORDER BY id DESC LIMIT ?',
                (*params, limit),
            ).fetchall()
            return {'rows': [_row_to_dict(r) for r in rows], 'mode': 'flat'}


@router.get('/admin/errors/{error_code}')
def get_error_detail(error_code: str, admin: dict = Depends(require_admin)) -> dict[str, Any]:
    """Every occurrence of a single error_code, newest first."""
    with get_db() as conn:
        rows = conn.execute(
            'SELECT * FROM error_log WHERE error_code = ? ORDER BY id DESC LIMIT 200',
            (error_code,),
        ).fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail='No errors with that code')
    return {'rows': [_row_to_dict(r) for r in rows]}


@router.post('/admin/errors/{error_code}/resolve')
def mark_resolved(error_code: str, admin: dict = Depends(require_admin)) -> dict[str, Any]:
    """Mark every occurrence of an error_code as resolved. New occurrences
    after this will still appear (resolved_at NULL on the new rows) so the
    admin sees recurrence."""
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        cur = conn.execute(
            'UPDATE error_log SET resolved_at = ? WHERE error_code = ? AND resolved_at IS NULL',
            (now, error_code),
        )
    return {'ok': True, 'resolved': cur.rowcount}


def _row_to_dict(r) -> dict[str, Any]:
    if r is None:
        return {}
    d = dict(r)
    ctx = d.get('context')
    if isinstance(ctx, str):
        try:
            d['context'] = json.loads(ctx)
        except Exception:
            pass  # leave as string
    return d
