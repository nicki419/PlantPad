/**
 * Real-time collab helpers. Wraps Y.js + y-websocket + y-codemirror.next
 * into a single object an EditorPane can mount/unmount cleanly per file.
 *
 * Backend is a dumb binary-frame relay (`/ws/collab/proj{N}/{path}`) — all
 * CRDT merging and awareness state lives client-side. When solo, the
 * provider just doesn't have peers to talk to; the editor behaves like
 * a plain CodeMirror editor backed by a Y.Text.
 */
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { yCollab } from 'y-codemirror.next';
import type { Extension } from '@codemirror/state';

export interface CollabSession {
  ydoc: Y.Doc;
  ytext: Y.Text;
  provider: WebsocketProvider;
  /** CodeMirror extension that binds the editor to ytext. Drop into
   *  EditorState.create({ extensions: [...] }). */
  extension: Extension;
  destroy: () => void;
}

export interface PeerState {
  clientId: number;
  user?: { name?: string; email?: string; color?: string };
  cursor?: { anchor: number; head: number } | null;
  self: boolean;
}

/** Stable colour picked deterministically from the user id so the same
 *  user always shows up as the same colour across reloads. */
export function userColor(userId: number | string): string {
  const palette = [
    '#e76f51', '#2a9d8f', '#f4a261', '#e9c46a', '#264653',
    '#b56576', '#6d597a', '#355070', '#83c5be', '#ef6f6c',
  ];
  const s = String(userId);
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

function buildWsUrl(projectId: number): string {
  // y-websocket builds the URL as `${baseUrl}/${roomName}`, so the room
  // name (encoded path) becomes the second path segment under our
  // FastAPI route `/ws/collab/proj{N}/{path:path}`.
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/collab/proj${projectId}`;
}

/**
 * Open a fresh collab session for one (project, path) pair. The caller
 * is responsible for calling `session.destroy()` on tab switch /
 * unmount; we don't keep a cache here because keeping stale Y.Doc
 * instances around grows memory unboundedly.
 *
 * `initialContent` seeds the Y.Text when nobody else is in the room
 * yet. If another client is already connected, their state wins via
 * Y.js sync and our seed is silently absorbed (CRDT merge is idempotent).
 */
export function createCollabSession(opts: {
  projectId: number;
  path: string;
  initialContent: string;
  user: { id: number; email: string; display_name?: string | null };
}): CollabSession {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('source');

  const wsUrl = buildWsUrl(opts.projectId);
  const roomName = encodeURIComponent(opts.path);
  const provider = new WebsocketProvider(wsUrl, roomName, ydoc, {
    // Auth cookie is sent automatically by the browser; no extra params.
  });

  // Defer the local seed until *after* initial sync so we don't race
  // an already-connected peer. If we're the first into the room, sync
  // completes immediately with no incoming updates and ytext is still
  // empty — we seed. If a peer is already there, their content arrives
  // first and ytext is non-empty, so we leave it alone.
  const seed = () => {
    if (ytext.length === 0 && opts.initialContent) {
      ytext.insert(0, opts.initialContent);
    }
  };
  if (provider.synced) seed();
  else provider.once('sync', seed);

  // Awareness state — broadcast our identity so peers can render us.
  const displayName = opts.user.display_name || opts.user.email.split('@')[0];
  provider.awareness.setLocalStateField('user', {
    name: displayName,
    email: opts.user.email,
    color: userColor(opts.user.id),
  });

  const extension = yCollab(ytext, provider.awareness);

  return {
    ydoc, ytext, provider, extension,
    destroy: () => {
      try { provider.awareness.setLocalState(null); } catch { /* ignore */ }
      provider.destroy();
      ydoc.destroy();
    },
  };
}

/** Snapshot of all peers (including self) for the presence indicator. */
export function readPeers(provider: WebsocketProvider): PeerState[] {
  const out: PeerState[] = [];
  provider.awareness.getStates().forEach((state, clientId) => {
    const isSelf = clientId === provider.awareness.clientID;
    const s = state as { user?: PeerState['user']; cursor?: PeerState['cursor'] };
    out.push({ clientId, user: s.user, cursor: s.cursor ?? null, self: isSelf });
  });
  return out;
}
