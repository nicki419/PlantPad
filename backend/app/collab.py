"""Real-time collaboration relay — Sprint 12.

Architecture: dead-simple. This module is a **binary-frame relay** for
y-websocket clients. Every frame received from one client is forwarded
verbatim to every other client in the same room. Y.js handles all the
CRDT merging and awareness state client-side; we never decode the
protocol.

Why no server-side Y.js: a Python Y.js implementation would be
significantly more code, an extra dependency (immature options), and a
new failure mode. The relay approach loses one feature — offline-merge
when nobody is connected — but the existing text autosave (/api/files
PUT) recovers from disconnects because every connected client converges
on the same merged text and saves identical content.

Room key: `(project_id, file_path)`. Every editor instance on the same
file joins the same room.

Auth: validates the `plantpad_session` cookie just like the REST API,
plus requires the user to be a member of the project. Both checks happen
before `accept()` so unauthorised clients see a clean 4401/4403 close.
"""
from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from jose import JWTError, jwt

from .config import settings
from .database import get_db
from .projects import _project_role, _role_rank

router = APIRouter()

# room_key → set of currently-connected WebSocket connections.
# Module-global because there's only one process; if we ever go
# multi-worker, this needs Redis pub/sub or similar.
_rooms: dict[str, set[WebSocket]] = defaultdict(set)
_rooms_lock = asyncio.Lock()


def _validate_session(token: str | None) -> dict[str, Any] | None:
    """Decode the JWT cookie + look up the user. None on any failure —
    we never explain *why* the auth failed back to the client."""
    if not token or not settings.jwt_secret:
        return None
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=['HS256'])
        user_id = int(payload['sub'])
    except (JWTError, ValueError, KeyError):
        return None
    with get_db() as conn:
        row = conn.execute(
            'SELECT id, email, display_name, role FROM users WHERE id = ?',
            (user_id,),
        ).fetchone()
    return dict(row) if row else None


@router.websocket('/ws/collab/proj{project_id}/{path:path}')
async def collab_endpoint(ws: WebSocket, project_id: int, path: str) -> None:
    cookie = ws.cookies.get('plantpad_session')
    user = _validate_session(cookie)
    if not user:
        # 4401 is a custom WebSocket close code (RFC 6455 4000–4999 range)
        # the frontend's WebsocketProvider can map to "auth failure".
        await ws.close(code=4401, reason='Not authenticated')
        return
    role = _project_role(project_id, int(user['id']))
    if not role:
        await ws.close(code=4403, reason='No project access')
        return
    # Viewers connect read-only — they can receive Y.js updates from
    # editors so they see live changes in their own pane, but their
    # awareness state never broadcasts and any Y update they try to send
    # is silently dropped. Without this gate, a viewer could co-edit via
    # Y.js because the relay forwarded their frames and the owner's
    # autosave persisted the merged text.
    can_write = _role_rank(role) >= _role_rank('editor')

    await ws.accept()
    room_key = f'{project_id}:{path}'
    async with _rooms_lock:
        _rooms[room_key].add(ws)

    try:
        while True:
            msg = await ws.receive_bytes()
            if not can_write:
                # Drop the frame on the floor. We don't disconnect because
                # the y-websocket protocol sends awareness pings the
                # viewer's library generates automatically; killing the
                # socket would break their preview sync.
                continue
            # Snapshot the peer set so we don't hold the lock during sends.
            async with _rooms_lock:
                peers = [c for c in _rooms[room_key] if c is not ws]
            # Fire-and-forget broadcast. A failed send means the peer's
            # already gone; their own task's finally-block will clean up.
            await asyncio.gather(
                *(_safe_send(c, msg) for c in peers),
                return_exceptions=True,
            )
    except WebSocketDisconnect:
        pass
    except Exception:
        # Don't let one client's bad frame kill the connection if we
        # can avoid it; falling through to finally cleans up either way.
        pass
    finally:
        async with _rooms_lock:
            _rooms[room_key].discard(ws)
            if not _rooms[room_key]:
                del _rooms[room_key]


async def _safe_send(ws: WebSocket, data: bytes) -> None:
    try:
        await ws.send_bytes(data)
    except Exception:
        # Best-effort send; the peer's own loop handles its disconnect.
        pass
