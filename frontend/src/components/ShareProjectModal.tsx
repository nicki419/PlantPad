import { useEffect, useState } from 'react';
import { projectsApi, type ProjectShare, type ShareMember } from '../api/client';
import type { Project } from '../types';

interface Props {
  project: Project;
  onClose: () => void;
}

function shareUrl(token: string): string {
  return `${window.location.origin}/accept-share/${token}`;
}

function formatExpiry(iso: string | null): string {
  if (!iso) return 'never';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function ShareProjectModal({ project, onClose }: Props) {
  const [shares, setShares] = useState<ProjectShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  // Create-form state
  const [access, setAccess] = useState<'viewer' | 'editor'>('viewer');
  const [password, setPassword] = useState('');
  const [expiresInDays, setExpiresInDays] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [justCopied, setJustCopied] = useState<number | null>(null);
  // Per-share members panel (lazy-loaded when the user expands a row so
  // we don't fire N requests on modal open).
  const [expandedShareId, setExpandedShareId] = useState<number | null>(null);
  const [membersByShare, setMembersByShare] = useState<Record<number, ShareMember[] | 'loading' | 'error'>>({});

  async function loadMembers(shareId: number) {
    if (membersByShare[shareId] && membersByShare[shareId] !== 'error') return;
    setMembersByShare(m => ({ ...m, [shareId]: 'loading' }));
    try {
      const members = await projectsApi.listShareMembers(shareId);
      setMembersByShare(m => ({ ...m, [shareId]: members }));
    } catch {
      setMembersByShare(m => ({ ...m, [shareId]: 'error' }));
    }
  }

  function toggleExpand(shareId: number) {
    setExpandedShareId(prev => {
      const next = prev === shareId ? null : shareId;
      if (next !== null) loadMembers(next);
      return next;
    });
  }

  // Editor-level shares are owner-only; the backend enforces this but we
  // also hide the toggle if the user isn't an owner.
  const canCreateEditorShare = project.role === 'owner';

  useEffect(() => {
    setLoading(true);
    projectsApi.listShares(project.id)
      .then(setShares)
      .catch(e => setErr(e instanceof Error ? e.message : 'Failed to load shares'))
      .finally(() => setLoading(false));
  }, [project.id]);

  async function handleCreate() {
    setErr(null);
    setCreating(true);
    try {
      const created = await projectsApi.createShare(project.id, {
        access,
        password: password || undefined,
        expires_in_days: expiresInDays ?? undefined,
      });
      setShares(s => [created, ...s]);
      setPassword('');
      setExpiresInDays(null);
      // Auto-copy the new link so the user has it on the clipboard immediately.
      try { await navigator.clipboard.writeText(shareUrl(created.token)); } catch {}
      setJustCopied(created.id);
      setTimeout(() => setJustCopied(null), 1500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(share: ProjectShare) {
    // Make sure we have an accurate member count before asking the user.
    const cached = membersByShare[share.id];
    let members: ShareMember[] = [];
    if (Array.isArray(cached)) {
      members = cached;
    } else {
      try { members = await projectsApi.listShareMembers(share.id); }
      catch { /* fall through; revoke can still proceed */ }
    }
    const memberLine = members.length > 0
      ? `\n\n${members.length} ${members.length === 1 ? 'person who already accepted this link' : 'people who already accepted this link'} will be removed from the project:\n  • ${members.map(m => m.display_name || m.email).join('\n  • ')}`
      : '\n\nNobody has accepted this link yet, so revoking only disables the URL.';
    if (!window.confirm(
      `Revoke this share link?\n\nThe link itself stops working immediately.${memberLine}`
    )) return;
    try {
      const result = await projectsApi.revokeShare(share.id);
      setShares(s => s.map(x => x.id === share.id ? { ...x, revoked: true } : x));
      setMembersByShare(m => ({ ...m, [share.id]: [] }));
      if (result.members_kicked > 0) {
        // Brief inline confirmation so the owner sees their action took effect.
        setErr(`Revoked. ${result.members_kicked} member${result.members_kicked === 1 ? '' : 's'} removed.`);
        setTimeout(() => setErr(null), 4000);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Revoke failed');
    }
  }

  async function copyLink(share: ProjectShare) {
    try {
      await navigator.clipboard.writeText(shareUrl(share.token));
      setJustCopied(share.id);
      setTimeout(() => setJustCopied(null), 1500);
    } catch {/* silent */}
  }

  const active = shares.filter(s => !s.revoked);
  const revoked = shares.filter(s => s.revoked);

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal share-project-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Share <code>{project.name}</code></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        {err && <div className="share-error">⚠ {err}</div>}

        <div className="share-create">
          <div className="share-create-title">Create a new share link</div>
          <div className="share-create-row">
            <label className="field-label">
              Access
              <select value={access} onChange={e => setAccess(e.target.value as 'viewer' | 'editor')}>
                <option value="viewer">Read-only (viewer)</option>
                <option value="editor" disabled={!canCreateEditorShare}>
                  Edit (editor){!canCreateEditorShare ? ' — owner only' : ''}
                </option>
              </select>
            </label>
            <label className="field-label">
              Password <small>(optional)</small>
              <input
                type="text"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="leave empty for no password"
              />
            </label>
            <label className="field-label">
              Expires in
              <select
                value={expiresInDays ?? ''}
                onChange={e => setExpiresInDays(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">never</option>
                <option value={1}>1 day</option>
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </label>
          </div>
          <button className="btn primary sm" onClick={handleCreate} disabled={creating}>
            {creating ? 'Creating…' : 'Create share link'}
          </button>
        </div>

        <div className="share-list">
          <div className="share-list-title">Active links {active.length > 0 && <span>({active.length})</span>}</div>
          {loading ? (
            <div className="share-empty">Loading…</div>
          ) : active.length === 0 ? (
            <div className="share-empty">No active share links yet.</div>
          ) : (
            active.map(s => {
              const memberState = membersByShare[s.id];
              const isExpanded = expandedShareId === s.id;
              const memberCount = Array.isArray(memberState) ? memberState.length : null;
              return (
                <div key={s.id} className="share-row">
                  <div className="share-row-main">
                    <input className="share-row-url" readOnly value={shareUrl(s.token)} onFocus={e => e.currentTarget.select()} />
                    <button className="btn sm" onClick={() => copyLink(s)}>
                      {justCopied === s.id ? '✓ Copied' : 'Copy'}
                    </button>
                    <button className="btn sm danger" onClick={() => handleRevoke(s)} title="Revoke link AND remove every member who accepted it">Revoke</button>
                  </div>
                  <div className="share-row-meta">
                    <span className={`share-badge ${s.access}`}>{s.access}</span>
                    {s.has_password && <span className="share-badge pw">🔒 password</span>}
                    <span className="share-row-expiry">expires: {formatExpiry(s.expires_at)}</span>
                    <button
                      className="link-btn share-row-members-toggle"
                      onClick={() => toggleExpand(s.id)}
                    >
                      {isExpanded ? '▾' : '▸'} {memberCount !== null ? `${memberCount} accepted` : 'who has accepted?'}
                    </button>
                  </div>
                  {isExpanded && (
                    <div className="share-row-members">
                      {memberState === 'loading' && <small>Loading…</small>}
                      {memberState === 'error' && <small style={{ color: '#a33' }}>Failed to load.</small>}
                      {Array.isArray(memberState) && memberState.length === 0 && (
                        <small style={{ color: 'var(--text-2)' }}>Nobody has accepted this link yet.</small>
                      )}
                      {Array.isArray(memberState) && memberState.length > 0 && (
                        <ul>
                          {memberState.map(m => (
                            <li key={m.user_id}>
                              <strong>{m.display_name || m.email}</strong>
                              {m.display_name && <small> · {m.email}</small>}
                              {m.joined_at && <small> · joined {new Date(m.joined_at).toLocaleDateString()}</small>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {revoked.length > 0 && (
            <details className="share-revoked-details">
              <summary>Revoked ({revoked.length})</summary>
              {revoked.map(s => (
                <div key={s.id} className="share-row revoked">
                  <span className="share-row-url muted">{s.token.slice(0, 14)}…</span>
                  <span className={`share-badge ${s.access}`}>{s.access}</span>
                </div>
              ))}
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
