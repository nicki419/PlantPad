import json
import logging
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from .auth import get_current_user
from .database import get_db
from .models import CreateStyleRequest, StyleClass, StyleRecord, UpdateStyleRequest
from .style_sheet import StyleClassesInvalid, compose_global_style, validate_classes

logger = logging.getLogger(__name__)
router = APIRouter(prefix='/api/styles', tags=['styles'])

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()

def _decode_classes(raw: str | None) -> list[StyleClass]:
    if not raw:
        return []
    try:
        payload = json.loads(raw)
        if isinstance(payload, list):
            return [StyleClass.model_validate(item) for item in payload]
    except (ValueError, RecursionError, TypeError):
        pass
    logger.warning('Ignoring malformed stored style classes')
    return []

def _encode_classes(classes: list[StyleClass]) -> str | None:
    return json.dumps([c.model_dump() for c in classes]) if classes else None

def _validate_request_classes(classes: list[StyleClass] | None) -> tuple[list[StyleClass], list[str]]:
    try:
        return validate_classes(classes)
    except StyleClassesInvalid as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc

def _row_to_record(row, warnings: list[str] | None = None) -> StyleRecord:
    classes = _decode_classes(row['classes'])
    return StyleRecord(
        id=row['id'],
        name=row['name'],
        description=row['description'],
        source=row['source'],
        is_global=bool(row['is_global']),
        share_token=row['share_token'],
        created_at=row['created_at'],
        updated_at=row['updated_at'],
        classes=classes,
        resolved_source=compose_global_style(classes, row['source']),
        warnings=warnings or [],
    )

@router.get('', response_model=list[StyleRecord])
def list_styles(user: dict = Depends(get_current_user)) -> list[StyleRecord]:
    with get_db() as conn:
        rows = conn.execute(
            'SELECT * FROM styles WHERE user_id = ? ORDER BY updated_at DESC',
            (user['id'],)
        ).fetchall()
    return [_row_to_record(r) for r in rows]

@router.post('', response_model=StyleRecord, status_code=201)
def create_style(payload: CreateStyleRequest, user: dict = Depends(get_current_user)) -> StyleRecord:
    classes, warnings = _validate_request_classes(payload.classes)
    style_id = secrets.token_urlsafe(16)
    now = _now()
    with get_db() as conn:
        conn.execute(
            'INSERT INTO styles (id, user_id, name, description, source, classes, is_global, created_at, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)',
            (style_id, user['id'], payload.name, payload.description, payload.source, _encode_classes(classes), now, now),
        )
        row = conn.execute('SELECT * FROM styles WHERE id = ?', (style_id,)).fetchone()
    return _row_to_record(row, warnings)

# IMPORTANT: shared/{token} and shared-with-me MUST be before /{style_id}
@router.get('/shared/{token}', response_model=StyleRecord)
def get_shared_style(token: str) -> StyleRecord:
    with get_db() as conn:
        row = conn.execute('SELECT * FROM styles WHERE share_token = ?', (token,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='Shared style not found')
    return _row_to_record(row)

@router.get('/shared-with-me', response_model=list[StyleRecord])
def styles_shared_with_me(user: dict = Depends(get_current_user)) -> list[StyleRecord]:
    with get_db() as conn:
        rows = conn.execute(
            'SELECT s.* FROM styles s JOIN style_shares ss ON s.id = ss.style_id WHERE ss.shared_with = ?',
            (user['id'],)
        ).fetchall()
    return [_row_to_record(r) for r in rows]

@router.get('/{style_id}', response_model=StyleRecord)
def get_style(style_id: str, user: dict = Depends(get_current_user)) -> StyleRecord:
    with get_db() as conn:
        row = conn.execute(
            'SELECT * FROM styles WHERE id = ? AND user_id = ?',
            (style_id, user['id'])
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='Style not found')
    return _row_to_record(row)

@router.patch('/{style_id}', response_model=StyleRecord)
def update_style(style_id: str, payload: UpdateStyleRequest, user: dict = Depends(get_current_user)) -> StyleRecord:
    with get_db() as conn:
        existing = conn.execute(
            'SELECT id FROM styles WHERE id = ? AND user_id = ?',
            (style_id, user['id'])
        ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail='Style not found')
    updates = payload.model_dump(exclude_none=True, exclude={'classes'})
    # Unlike other nullable PATCH inputs, an explicitly cleared note is stored as NULL.
    if 'description' in payload.model_fields_set:
        updates['description'] = payload.description
    warnings: list[str] = []
    if payload.classes is not None:
        classes, warnings = _validate_request_classes(payload.classes)
        updates['classes'] = _encode_classes(classes)
    updates['updated_at'] = _now()
    set_clause = ', '.join(f'{k} = ?' for k in updates)
    with get_db() as conn:
        conn.execute(
            f'UPDATE styles SET {set_clause} WHERE id = ?',
            list(updates.values()) + [style_id]
        )
        row = conn.execute('SELECT * FROM styles WHERE id = ?', (style_id,)).fetchone()
    return _row_to_record(row, warnings)

@router.delete('/{style_id}')
def delete_style(style_id: str, user: dict = Depends(get_current_user)) -> dict:
    with get_db() as conn:
        result = conn.execute(
            'DELETE FROM styles WHERE id = ? AND user_id = ?',
            (style_id, user['id'])
        )
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail='Style not found')
    return {'ok': True}

@router.post('/{style_id}/share')
def generate_share_link(style_id: str, user: dict = Depends(get_current_user)) -> dict:
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, share_token FROM styles WHERE id = ? AND user_id = ?',
            (style_id, user['id'])
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='Style not found')
    if row['share_token']:
        return {'token': row['share_token']}
    token = secrets.token_urlsafe(24)
    with get_db() as conn:
        conn.execute('UPDATE styles SET share_token = ? WHERE id = ?', (token, style_id))
    return {'token': token}

@router.post('/{style_id}/share-with')
def share_with_user(style_id: str, body: dict, user: dict = Depends(get_current_user)) -> dict:
    target_user_id: int = body.get('user_id')
    if not target_user_id:
        raise HTTPException(status_code=400, detail='user_id required')
    with get_db() as conn:
        row = conn.execute(
            'SELECT id FROM styles WHERE id = ? AND user_id = ?',
            (style_id, user['id'])
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Style not found')
        conn.execute(
            'INSERT OR IGNORE INTO style_shares (style_id, shared_with) VALUES (?, ?)',
            (style_id, target_user_id)
        )
    return {'ok': True}
