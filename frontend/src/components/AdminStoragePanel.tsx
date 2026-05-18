import React, { useEffect, useRef, useState } from 'react';
import type { FileNode } from '../types';
import {
  fetchStorageOverview, fetchAdminUserFiles, adminDeleteFile, adminDeleteFolder,
  listAdminUsers, createInvite, setUserPlanty, adminDeleteUser,
  listAdminInvites, deleteInvite, resendInvite,
  fetchAdminSettings, setByokPlanty, setBillingEnabled,
  type StorageOverview, type AuthUser, type InviteResult,
} from '../api/client';
import { Avatar } from './Avatar';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function FileTree({
  nodes, userId, onDeleted,
}: { nodes: FileNode[]; userId: number; onDeleted: () => void; }) {
  async function handleDeleteFile(path: string) {
    if (!window.confirm(`Delete ${path}?`)) return;
    await adminDeleteFile(userId, path);
    onDeleted();
  }
  async function handleDeleteFolder(path: string) {
    if (!window.confirm(`Delete folder "${path}" and all its contents?`)) return;
    await adminDeleteFolder(userId, path);
    onDeleted();
  }
  function renderNode(node: FileNode, depth: number): React.ReactNode {
    const indent = depth * 14;
    if (node.type === 'folder') {
      return (
        <div key={node.path}>
          <div className="admin-tree-row" style={{ paddingLeft: indent }}>
            <span className="admin-tree-icon">📁</span>
            <span className="admin-tree-name">{node.name}</span>
            <button className="btn sm danger admin-tree-delete" onClick={() => handleDeleteFolder(node.path)}>Delete</button>
          </div>
          {node.children?.map(child => renderNode(child, depth + 1))}
        </div>
      );
    }
    return (
      <div key={node.path} className="admin-tree-row" style={{ paddingLeft: indent }}>
        <span className="admin-tree-icon">📄</span>
        <span className="admin-tree-name">{node.name}</span>
        <button className="btn sm danger admin-tree-delete" onClick={() => handleDeleteFile(node.path)}>Delete</button>
      </div>
    );
  }
  if (nodes.length === 0) return <div className="admin-tree-empty">No files.</div>;
  return <div className="admin-tree">{nodes.map(n => renderNode(n, 1))}</div>;
}

function UsersTab() {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<InviteResult[]>([]);
  const [error, setError] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'user' | 'admin'>('user');
  const [inviteMode, setInviteMode] = useState<'email-only' | 'with-password'>('email-only');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteMsg, setInviteMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyInvite, setBusyInvite] = useState<number | null>(null);
  const [byokEnabled, setByokEnabled] = useState<boolean>(false);
  const [billingEnabled, setBillingEnabledState] = useState<boolean>(false);
  const [billingStripeConfigured, setBillingStripeConfigured] = useState<boolean>(false);

  async function load() {
    try {
      const [u, inv, s] = await Promise.all([
        listAdminUsers(),
        listAdminInvites(),
        fetchAdminSettings().catch(() => ({
          byok_planty_enabled: false, billing_enabled: false, billing_stripe_configured: false,
        })),
      ]);
      setUsers(u);
      setInvites(inv);
      setByokEnabled(s.byok_planty_enabled);
      setBillingEnabledState(s.billing_enabled);
      setBillingStripeConfigured(s.billing_stripe_configured);
      setError('');
    } catch {
      setError('Could not load users. Are you signed in as admin?');
    }
  }

  async function handleByokToggle(next: boolean) {
    setByokEnabled(next);
    try { await setByokPlanty(next); } catch { setByokEnabled(!next); }
  }

  async function handleBillingToggle(next: boolean) {
    setBillingEnabledState(next);
    try { await setBillingEnabled(next); } catch { setBillingEnabledState(!next); }
  }
  useEffect(() => { load(); }, []);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteMsg('');
    setSubmitting(true);
    try {
      const pw = inviteMode === 'with-password' ? invitePassword : undefined;
      const result = await createInvite(inviteEmail.trim().toLowerCase(), inviteRole, pw);
      if (result.token) {
        setInviteMsg(
          `Invite created. Share: ${window.location.origin}/accept-invite?token=${result.token}`
        );
      } else {
        setInviteMsg(`User created. Welcome email sent to ${result.email}.`);
      }
      setInviteEmail('');
      setInvitePassword('');
      await load();
    } catch (err) {
      setInviteMsg(err instanceof Error ? err.message : 'Invite failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePlanty(u: AuthUser) {
    const next = !u.planty_enabled;
    try {
      const updated = await setUserPlanty(u.id, next);
      setUsers(us => us.map(x => x.id === u.id ? { ...x, planty_enabled: updated.planty_enabled } : x));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Toggle failed');
    }
  }

  async function handleDelete(u: AuthUser) {
    if (!window.confirm(`Delete user ${u.email} and all their data?`)) return;
    try {
      await adminDeleteUser(u.id);
      setUsers(us => us.filter(x => x.id !== u.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleResendInvite(invite: InviteResult) {
    setBusyInvite(invite.id);
    try {
      await resendInvite(invite.id);
      setInviteMsg(`Re-sent invite email to ${invite.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resend failed');
    } finally {
      setBusyInvite(null);
    }
  }

  async function handleCancelInvite(invite: InviteResult) {
    if (!window.confirm(`Cancel pending invite for ${invite.email}? The accept link will stop working.`)) return;
    setBusyInvite(invite.id);
    try {
      await deleteInvite(invite.id);
      setInvites(is => is.filter(i => i.id !== invite.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusyInvite(null);
    }
  }

  async function handleCopyInviteLink(invite: InviteResult) {
    const url = `${window.location.origin}/accept-invite?token=${invite.token}`;
    try {
      await navigator.clipboard.writeText(url);
      setInviteMsg(`Copied accept-invite link for ${invite.email}.`);
    } catch {
      setInviteMsg(url);
    }
  }

  const pendingInvites = invites.filter(i => !i.accepted && i.token);

  return (
    <div className="admin-users-tab">
      <h3 className="admin-section-h">Planty AI access</h3>
      <div className="admin-planty-settings">
        <label className="switch">
          <input type="checkbox" checked={byokEnabled} onChange={e => handleByokToggle(e.target.checked)} />
          <span>
            <strong>Guest BYOK Planty</strong> — allow any signed-in user to use Planty with their own OpenAI API key.
            The key is stored in their browser only and never on this server.
          </span>
        </label>
      </div>

      <h3 className="admin-section-h">Billing &amp; paid plans</h3>
      <div className="admin-planty-settings">
        <label className={`switch${billingStripeConfigured ? '' : ' disabled'}`}>
          <input
            type="checkbox"
            checked={billingEnabled}
            disabled={!billingStripeConfigured}
            onChange={e => handleBillingToggle(e.target.checked)}
          />
          <span>
            <strong>Enable plan tiers (Stripe)</strong> — when ON, every user is held to
            the limits of <code>users.plan</code> (free / pro / team) and the in-app
            Upgrade flow becomes live. When OFF, all paid functionality is hidden
            and limits never fire, regardless of whether the Stripe keys are set.
            <br />
            <small style={{ color: 'var(--text-2)' }}>
              {billingStripeConfigured
                ? '✓ Stripe keys detected in environment.'
                : '⚠ Stripe keys not set. Configure PLANTPAD_STRIPE_SECRET_KEY + PLANTPAD_STRIPE_PRICE_ID_PRO before enabling.'}
            </small>
          </span>
        </label>
      </div>

      <h3 className="admin-section-h">Invite a new user</h3>
      <form className="admin-invite-form" onSubmit={handleInvite}>
        <div className="invite-mode-toggle">
          <label>
            <input
              type="radio"
              checked={inviteMode === 'email-only'}
              onChange={() => setInviteMode('email-only')}
            />
            <span>Email only — user picks Google or password on accept</span>
          </label>
          <label>
            <input
              type="radio"
              checked={inviteMode === 'with-password'}
              onChange={() => setInviteMode('with-password')}
            />
            <span>I'll set an initial password</span>
          </label>
        </div>
        <div className="invite-row">
          <input
            type="email"
            placeholder="user@example.com"
            value={inviteEmail}
            onChange={e => setInviteEmail(e.target.value)}
            required
          />
          <select value={inviteRole} onChange={e => setInviteRole(e.target.value as 'user' | 'admin')}>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        {inviteMode === 'with-password' && (
          <input
            type="text"
            placeholder="Initial password (user can change later)"
            value={invitePassword}
            onChange={e => setInvitePassword(e.target.value)}
            required
            minLength={8}
          />
        )}
        <button type="submit" className="btn primary sm" disabled={submitting}>
          {submitting ? 'Sending…' : (inviteMode === 'with-password' ? 'Create account & email' : 'Send invite')}
        </button>
        {inviteMsg && <pre className="invite-result">{inviteMsg}</pre>}
      </form>

      <h3 className="admin-section-h">Pending invites ({pendingInvites.length})</h3>
      {pendingInvites.length === 0
        ? <div className="admin-empty-hint">No pending invites.</div>
        : (
          <table className="admin-users-table">
            <thead>
              <tr><th>Email</th><th>Role</th><th>Accept link</th><th></th></tr>
            </thead>
            <tbody>
              {pendingInvites.map(inv => (
                <tr key={inv.id}>
                  <td><strong>{inv.email}</strong></td>
                  <td>{inv.role}</td>
                  <td>
                    <button
                      className="btn sm"
                      onClick={() => handleCopyInviteLink(inv)}
                      title="Copy accept-invite URL to clipboard"
                    >
                      Copy link
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        className="btn sm"
                        disabled={busyInvite === inv.id}
                        onClick={() => handleResendInvite(inv)}
                      >
                        {busyInvite === inv.id ? 'Sending…' : 'Resend email'}
                      </button>
                      <button
                        className="btn sm danger"
                        disabled={busyInvite === inv.id}
                        onClick={() => handleCancelInvite(inv)}
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

      <h3 className="admin-section-h">Users</h3>
      {error && <div className="admin-storage-error">{error}</div>}
      <table className="admin-users-table">
        <thead>
          <tr>
            <th>Email</th>
            <th>Role</th>
            <th>Planty AI</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {users.map(u => (
            <tr key={u.id}>
              <td>
                <div className="user-cell">
                  <Avatar email={u.email} nickname={u.display_name} gravatarUrl={u.avatar_url ?? undefined} size={28} inline className="user-avatar-img" />
                  <div className="user-cell-text">
                    <strong>{u.display_name || u.email}</strong>
                    {u.display_name && <small>{u.email}</small>}
                  </div>
                </div>
              </td>
              <td>{u.role}</td>
              <td>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={!!u.planty_enabled || u.role === 'admin'}
                    disabled={u.role === 'admin'}
                    onChange={() => handleTogglePlanty(u)}
                  />
                  <span>{u.role === 'admin' ? 'always on' : (u.planty_enabled ? 'enabled' : 'disabled')}</span>
                </label>
              </td>
              <td>
                {u.role !== 'admin' && (
                  <button className="btn sm danger" onClick={() => handleDelete(u)}>Delete</button>
                )}
              </td>
            </tr>
          ))}
          {users.length === 0 && (
            <tr><td colSpan={4} style={{ textAlign: 'center' }}>No users.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StorageTab() {
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [userFiles, setUserFiles] = useState<FileNode[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [error, setError] = useState('');
  const loadingForRef = useRef<number | null>(null);

  async function load() {
    try {
      setOverview(await fetchStorageOverview());
      setError('');
    } catch {
      setError('Could not load storage data.');
    }
  }
  useEffect(() => { load(); }, []);

  async function toggleUser(userId: number) {
    if (expanded === userId) {
      setExpanded(null); setUserFiles([]); loadingForRef.current = null; return;
    }
    setExpanded(userId);
    setLoadingFiles(true);
    loadingForRef.current = userId;
    try {
      const files = await fetchAdminUserFiles(userId);
      if (loadingForRef.current === userId) setUserFiles(files);
    } catch {
      if (loadingForRef.current === userId) { setUserFiles([]); setError('Failed to load files.'); }
    } finally {
      if (loadingForRef.current === userId) setLoadingFiles(false);
    }
  }

  async function handleFileDeleted() {
    try {
      if (expanded !== null) setUserFiles(await fetchAdminUserFiles(expanded));
      await load();
    } catch { setError('File deleted, but failed to refresh.'); }
  }

  if (error) return <div className="admin-storage-error">{error}</div>;
  if (!overview) return <div className="admin-storage-loading">Loading…</div>;

  return (
    <div>
      <div className="admin-storage-header">
        <h3 className="admin-section-h">Storage</h3>
        <span className="admin-storage-total">Total: {formatBytes(overview.total_bytes)}</span>
      </div>
      <table className="admin-storage-table">
        <thead>
          <tr><th>User</th><th>Files</th><th>Size</th><th></th></tr>
        </thead>
        <tbody>
          {overview.users.map(u => (
            <React.Fragment key={u.user_id}>
              <tr
                className={`admin-storage-row${expanded === u.user_id ? ' expanded' : ''}`}
                onClick={() => toggleUser(u.user_id)}
                style={{ cursor: 'pointer' }}
              >
                <td>
                  <div className="user-cell">
                    {u.email
                      ? <Avatar email={u.email} nickname={u.display_name} gravatarUrl={undefined} size={28} inline className="user-avatar-img" />
                      : <span className="user-avatar-fallback">?</span>}
                    <div className="user-cell-text">
                      <strong>{u.display_name || u.email || `User ${u.user_id}`}</strong>
                      {u.email && u.display_name && <small>{u.email}</small>}
                    </div>
                  </div>
                </td>
                <td>{u.file_count}</td>
                <td>{formatBytes(u.total_bytes)}</td>
                <td><span className="tree-expand-icon">{expanded === u.user_id ? '▾' : '▸'}</span></td>
              </tr>
              {expanded === u.user_id && (
                <tr className="admin-storage-files-row">
                  <td colSpan={4}>
                    {loadingFiles
                      ? <div className="admin-tree-loading">Loading…</div>
                      : <FileTree nodes={userFiles} userId={u.user_id} onDeleted={handleFileDeleted} />}
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
          {overview.users.length === 0 && (
            <tr><td colSpan={4} style={{ textAlign: 'center' }}>No user data found.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function AdminStoragePanel() {
  const [tab, setTab] = useState<'users' | 'storage'>('users');
  return (
    <div className="admin-storage-panel">
      <div className="admin-tabs">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>Users & invites</button>
        <button className={tab === 'storage' ? 'active' : ''} onClick={() => setTab('storage')}>Storage</button>
      </div>
      {tab === 'users' ? <UsersTab /> : <StorageTab />}
    </div>
  );
}
