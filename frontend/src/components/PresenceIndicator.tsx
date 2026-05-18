import type { PeerState } from '../lib/collab';

interface Props {
  peers: PeerState[];
}

/**
 * Stacked-avatar style presence indicator. Renders one dot per *other*
 * peer in the room (self omitted to keep the cluster small) with the
 * user's deterministic Y.js colour. Hover for the display name.
 *
 * Lives in the editor pane toolbar so users see who else is on this
 * file without leaving the diagram view.
 */
export function PresenceIndicator({ peers }: Props) {
  const others = peers.filter(p => !p.self);
  if (others.length === 0) return null;
  // Cap at four visible avatars to avoid the toolbar overflowing; the rest
  // surface as a `+N` chip.
  const visible = others.slice(0, 4);
  const overflow = others.length - visible.length;
  return (
    <div className="presence-indicator" title={`${others.length} other ${others.length === 1 ? 'person' : 'people'} editing`}>
      <div className="presence-dots">
        {visible.map(p => (
          <span
            key={p.clientId}
            className="presence-dot"
            style={{ background: p.user?.color ?? '#888' }}
            title={p.user?.name ?? p.user?.email ?? `Peer ${p.clientId}`}
          >
            {(p.user?.name ?? p.user?.email ?? '?').slice(0, 1).toUpperCase()}
          </span>
        ))}
        {overflow > 0 && <span className="presence-dot presence-overflow">+{overflow}</span>}
      </div>
      <span className="presence-label">live</span>
    </div>
  );
}
