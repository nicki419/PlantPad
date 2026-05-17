import { useEffect, useState } from 'react';
import { projectsApi, type ProjectShare } from '../api/client';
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
    if (!window.confirm('Revoke this share link? Anyone with the URL will lose access.')) return;
    try {
      await projectsApi.revokeShare(share.id);
      setShares(s => s.map(x => x.id === share.id ? { ...x, revoked: true } : x));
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
            active.map(s => (
              <div key={s.id} className="share-row">
                <div className="share-row-main">
                  <input className="share-row-url" readOnly value={shareUrl(s.token)} onFocus={e => e.currentTarget.select()} />
                  <button className="btn sm" onClick={() => copyLink(s)}>
                    {justCopied === s.id ? '✓ Copied' : 'Copy'}
                  </button>
                  <button className="btn sm danger" onClick={() => handleRevoke(s)}>Revoke</button>
                </div>
                <div className="share-row-meta">
                  <span className={`share-badge ${s.access}`}>{s.access}</span>
                  {s.has_password && <span className="share-badge pw">🔒 password</span>}
                  <span className="share-row-expiry">expires: {formatExpiry(s.expires_at)}</span>
                </div>
              </div>
            ))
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
