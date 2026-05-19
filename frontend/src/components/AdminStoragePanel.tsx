import React, { useEffect, useRef, useState } from 'react';
import type { FileNode } from '../types';
import {
  fetchStorageOverview, fetchAdminUserFiles, adminDeleteFile, adminDeleteFolder,
  listAdminUsers, createInvite, setUserPlanty, adminDeleteUser,
  listAdminInvites, deleteInvite, resendInvite,
  fetchAdminSettings, setByokPlanty, setBillingEnabled,
  setUserPlan, setUserRole, redemptionCodesApi,
  privacyApi, errorLogApi,
  type StorageOverview, type AuthUser, type InviteResult, type RedemptionCode, type AuditEntry,
  type ErrorLogGroup, type ErrorLogSample,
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
  const [userFilter, setUserFilter] = useState('');
  const [busyUser, setBusyUser] = useState<number | null>(null);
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

  async function handleSetPlan(u: AuthUser, plan: 'free' | 'pro' | 'team', durationDays: number | null) {
    setBusyUser(u.id);
    try {
      const updated = await setUserPlan(u.id, plan, durationDays);
      setUsers(prev => prev.map(x => x.id === u.id ? updated : x));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Set plan failed');
    } finally {
      setBusyUser(null);
    }
  }

  async function handleSetRole(u: AuthUser, role: 'user' | 'admin') {
    if (!window.confirm(`Set ${u.email}'s role to ${role}?`)) return;
    setBusyUser(u.id);
    try {
      const updated = await setUserRole(u.id, role);
      setUsers(prev => prev.map(x => x.id === u.id ? updated : x));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Set role failed');
    } finally {
      setBusyUser(null);
    }
  }

  const filteredUsers = users.filter(u => {
    if (!userFilter.trim()) return true;
    const q = userFilter.toLowerCase();
    return (u.email || '').toLowerCase().includes(q)
      || (u.display_name || '').toLowerCase().includes(q)
      || (u.plan || '').toLowerCase().includes(q)
      || (u.role || '').toLowerCase().includes(q);
  });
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

      <div className="admin-users-header">
        <h3 className="admin-section-h">Users ({filteredUsers.length}{userFilter ? ` of ${users.length}` : ''})</h3>
        <input
          className="admin-user-search"
          type="search"
          placeholder="Search by email, name, plan, role…"
          value={userFilter}
          onChange={e => setUserFilter(e.target.value)}
        />
      </div>
      {error && <div className="admin-storage-error">{error}</div>}
      <table className="admin-users-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Plan</th>
            <th>Planty AI</th>
            <th>Last login</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {filteredUsers.map(u => (
            <tr key={u.id} className={busyUser === u.id ? 'busy' : ''}>
              <td>
                <div className="user-cell">
                  <Avatar email={u.email} nickname={u.display_name} gravatarUrl={u.avatar_url ?? undefined} size={28} inline className="user-avatar-img" />
                  <div className="user-cell-text">
                    <strong>{u.display_name || u.email}</strong>
                    {u.display_name && <small>{u.email}</small>}
                  </div>
                </div>
              </td>
              <td>
                <select
                  className="admin-role-select"
                  value={u.role}
                  disabled={busyUser === u.id}
                  onChange={e => handleSetRole(u, e.target.value as 'user' | 'admin')}
                >
                  <option value="user">user</option>
                  <option value="admin">admin</option>
                </select>
              </td>
              <td>
                <div className="admin-plan-cell">
                  <span className={`plan-pill ${u.plan ?? 'free'}`}>{(u.plan ?? 'free').toUpperCase()}</span>
                  <select
                    className="admin-plan-select"
                    value={u.plan ?? 'free'}
                    disabled={busyUser === u.id || u.role === 'admin'}
                    title={u.role === 'admin' ? 'Admins are always on the pro plan' : 'Set plan manually (bypasses Stripe)'}
                    onChange={e => {
                      const next = e.target.value as 'free' | 'pro' | 'team';
                      if (next === 'free') return handleSetPlan(u, 'free', null);
                      const days = window.prompt(`Grant ${next.toUpperCase()} for how many days? Leave blank for indefinite.`, '30');
                      if (days === null) return;
                      const n = days.trim() === '' ? null : Number(days);
                      if (n !== null && (!Number.isFinite(n) || n <= 0)) { alert('Invalid duration'); return; }
                      handleSetPlan(u, next, n);
                    }}
                  >
                    <option value="free">free</option>
                    <option value="pro">pro</option>
                    <option value="team">team</option>
                  </select>
                  {u.plan_renews_at && (
                    <small className="admin-plan-renews" title={u.plan_renews_at}>
                      until {new Date(u.plan_renews_at).toLocaleDateString()}
                    </small>
                  )}
                </div>
              </td>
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
                <small title={u.last_login ?? ''}>
                  {u.last_login ? new Date(u.last_login).toLocaleDateString() : '—'}
                </small>
              </td>
              <td>
                {u.role !== 'admin' && (
                  <button className="btn sm danger" onClick={() => handleDelete(u)}>Delete</button>
                )}
              </td>
            </tr>
          ))}
          {filteredUsers.length === 0 && (
            <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-2)' }}>
              {userFilter ? `No users match "${userFilter}".` : 'No users.'}
            </td></tr>
          )}
        </tbody>
      </table>

      <RedemptionCodesSection />
      <ErrorLogSection />
      <AuditLogSection />
    </div>
  );
}

function ErrorLogSection() {
  const [groups, setGroups] = useState<ErrorLogGroup[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [severity, setSeverity] = useState<string>('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, ErrorLogSample[]>>({});

  async function load() {
    setErr(null);
    try { setGroups(await errorLogApi.list(severity || undefined)); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load error log'); }
  }
  useEffect(() => { if (open) load(); /* eslint-disable-next-line */ }, [open, severity]);

  async function loadDetail(code: string) {
    if (detail[code]) { setExpanded(expanded === code ? null : code); return; }
    try {
      const rows = await errorLogApi.detail(code);
      setDetail(d => ({ ...d, [code]: rows }));
      setExpanded(code);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load detail');
    }
  }

  async function copy(g: ErrorLogGroup) {
    const sample = g.sample;
    const text = `[${g.error_code}] ${g.severity.toUpperCase()} · ${g.origin}
Message:    ${g.message}
Occurrences: ${g.occurrences} (across ${g.distinct_users} distinct users)
First seen: ${g.first_seen}
Last seen:  ${g.last_seen}
Sample user: ${sample.user_email ?? '(anonymous)'}  id=${sample.user_id ?? '-'}
URL:        ${sample.url ?? '-'}
IP:         ${sample.ip ?? '-'}
User-Agent: ${sample.user_agent ?? '-'}
Context:    ${typeof sample.context === 'string' ? sample.context : JSON.stringify(sample.context, null, 2)}

Stack:
${sample.stack ?? '(no stack)'}
`;
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
  }

  async function resolve(code: string) {
    if (!window.confirm(`Mark all occurrences of ${code} as resolved? New occurrences after this will still appear.`)) return;
    try { await errorLogApi.resolve(code); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed to resolve'); }
  }

  return (
    <>
      <h3 className="admin-section-h">Error log</h3>
      <p className="admin-section-hint">
        Every uncaught backend exception and every frontend JS error / promise rejection lands here.
        Identical errors cluster by short error_code so the user can quote one (eg. &quot;hit error AB1-2CD&quot;) when reporting.
      </p>
      {!open ? (
        <button className="btn sm" onClick={() => setOpen(true)}>Load latest 50 error groups</button>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <select value={severity} onChange={e => setSeverity(e.target.value)} className="admin-role-select">
              <option value="">all severities</option>
              <option value="error">errors only</option>
              <option value="warning">warnings only</option>
              <option value="info">info only</option>
            </select>
            <button className="btn sm" onClick={load}>Refresh</button>
          </div>
          {err && <div className="admin-storage-error">{err}</div>}
          {!groups ? <div className="admin-tree-empty">Loading…</div>
          : groups.length === 0 ? <div className="admin-tree-empty">No errors yet. 🎉</div>
          : (
            <table className="admin-users-table audit-log-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Origin</th>
                  <th>Severity</th>
                  <th>Message</th>
                  <th>Occurrences</th>
                  <th>Last seen</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {groups.map(g => (
                  <>
                    <tr key={g.error_code}>
                      <td><code className="code-token">{g.error_code}</code></td>
                      <td><small>{g.origin}</small></td>
                      <td><span className={`plan-pill ${g.severity === 'error' ? 'free' : 'pro'}`}>{g.severity}</span></td>
                      <td><small style={{ display: 'block', maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.message}</small></td>
                      <td>{g.occurrences} <small style={{ color: 'var(--text-2)' }}>({g.distinct_users} users)</small></td>
                      <td><small title={g.last_seen}>{new Date(g.last_seen).toLocaleString()}</small></td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="btn sm" onClick={() => loadDetail(g.error_code)}>{expanded === g.error_code ? 'Hide' : 'Details'}</button>
                          <button className="btn sm" onClick={() => copy(g)} title="Copy a paste-ready summary to clipboard">Copy</button>
                          <button className="btn sm danger" onClick={() => resolve(g.error_code)} title="Mark all current occurrences resolved">✓</button>
                        </div>
                      </td>
                    </tr>
                    {expanded === g.error_code && (
                      <tr key={`${g.error_code}-detail`}>
                        <td colSpan={7}>
                          <div className="error-detail">
                            <pre>{(detail[g.error_code] ?? []).slice(0, 5).map(d => (
`#${d.id} · ${d.created_at} · user=${d.user_email ?? '(anon)'} (id=${d.user_id ?? '-'})
URL: ${d.url ?? '-'}    IP: ${d.ip ?? '-'}
${d.stack ?? '(no stack)'}
${typeof d.context === 'string' ? d.context : d.context ? JSON.stringify(d.context, null, 2) : ''}
---`
)).join('\n')}</pre>
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}

function AuditLogSection() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function load() {
    setErr(null);
    try { setRows(await privacyApi.listAudit(200)); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load audit log'); }
  }

  function fmtDetails(d: string | null): string {
    if (!d) return '';
    try {
      const parsed = JSON.parse(d);
      return Object.entries(parsed).map(([k, v]) => `${k}=${v}`).join(', ');
    } catch { return d; }
  }

  return (
    <>
      <h3 className="admin-section-h">Audit log</h3>
      <p className="admin-section-hint">
        Tracks privileged actions (user deletes, plan grants, code creation, account self-deletes,
        data exports). Useful for answering data-access requests.
      </p>
      {!open ? (
        <button className="btn sm" onClick={() => { setOpen(true); load(); }}>Load latest 200 entries</button>
      ) : (
        <>
          {err && <div className="admin-storage-error">{err}</div>}
          {!rows ? <div className="admin-tree-empty">Loading…</div>
          : rows.length === 0 ? <div className="admin-tree-empty">No audit entries yet.</div>
          : (
            <table className="admin-users-table audit-log-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(e => (
                  <tr key={e.id}>
                    <td><small title={e.created_at}>{new Date(e.created_at).toLocaleString()}</small></td>
                    <td><small>{e.actor_email ?? '—'}</small></td>
                    <td><code className="code-token">{e.action}</code></td>
                    <td><small>{e.target_type ? `${e.target_type}:${e.target_id ?? ''}` : '—'}</small></td>
                    <td><small>{fmtDetails(e.details)}</small></td>
                    <td><small>{e.ip ?? '—'}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button className="btn sm" onClick={load} style={{ marginTop: 8 }}>Refresh</button>
        </>
      )}
    </>
  );
}

function RedemptionCodesSection() {
  const [codes, setCodes] = useState<RedemptionCode[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [newPlan, setNewPlan] = useState<'pro' | 'team'>('pro');
  const [newDuration, setNewDuration] = useState<string>('30');
  const [newMaxUses, setNewMaxUses] = useState<string>('1');
  const [newCustom, setNewCustom] = useState('');
  const [newNote, setNewNote] = useState('');
  const [creating, setCreating] = useState(false);

  async function load() {
    try { setCodes(await redemptionCodesApi.list()); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load codes'); }
  }
  useEffect(() => { load(); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setCreating(true);
    try {
      await redemptionCodesApi.create({
        plan: newPlan,
        duration_days: newDuration.trim() === '' ? null : Number(newDuration),
        max_uses: Math.max(1, Number(newMaxUses) || 1),
        custom_code: newCustom.trim() || null,
        note: newNote.trim() || null,
      });
      setNewCustom(''); setNewNote('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(code: string) {
    if (!window.confirm(`Revoke code "${code}"? Existing redemptions remain valid; new users won't be able to use it.`)) return;
    try { await redemptionCodesApi.revoke(code); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Revoke failed'); }
  }

  async function copyCode(code: string) {
    try { await navigator.clipboard.writeText(code); } catch { /* silent */ }
  }

  return (
    <>
      <h3 className="admin-section-h">Redemption codes</h3>
      <p className="admin-section-hint">
        Generate a code, share it with a friend, they paste it under Plan &amp; billing
        and skip Stripe. Useful for friends-and-family Pro grants and promo runs.
      </p>
      {err && <div className="admin-storage-error">{err}</div>}

      <form className="admin-code-create" onSubmit={handleCreate}>
        <label className="field-label">
          Plan
          <select value={newPlan} onChange={e => setNewPlan(e.target.value as 'pro' | 'team')}>
            <option value="pro">pro</option>
            <option value="team">team</option>
          </select>
        </label>
        <label className="field-label">
          Duration (days)
          <input type="number" min={1} value={newDuration} onChange={e => setNewDuration(e.target.value)} placeholder="blank = lifetime" />
        </label>
        <label className="field-label">
          Max uses
          <input type="number" min={1} value={newMaxUses} onChange={e => setNewMaxUses(e.target.value)} />
        </label>
        <label className="field-label">
          Custom code <small>(optional)</small>
          <input type="text" value={newCustom} onChange={e => setNewCustom(e.target.value)} placeholder="leave blank to auto-generate" />
        </label>
        <label className="field-label admin-code-note">
          Note <small>(for your own records)</small>
          <input type="text" value={newNote} onChange={e => setNewNote(e.target.value)} placeholder="e.g. Birthday gift for Alex" />
        </label>
        <button className="btn primary" disabled={creating}>{creating ? 'Generating…' : 'Generate code'}</button>
      </form>

      {!codes ? (
        <div className="admin-tree-empty">Loading…</div>
      ) : codes.length === 0 ? (
        <div className="admin-tree-empty">No codes yet.</div>
      ) : (
        <table className="admin-users-table admin-codes-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Plan</th>
              <th>Uses</th>
              <th>Duration</th>
              <th>Note</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {codes.map(c => (
              <tr key={c.code} className={c.revoked ? 'revoked' : ''}>
                <td>
                  <code className="code-token">{c.code}</code>
                  <button className="btn sm icon" onClick={() => copyCode(c.code)} title="Copy code">📋</button>
                </td>
                <td><span className={`plan-pill ${c.plan}`}>{c.plan}</span></td>
                <td>{c.used_count} / {c.max_uses}</td>
                <td>{c.duration_days ? `${c.duration_days}d` : 'lifetime'}</td>
                <td><small style={{ color: 'var(--text-2)' }}>{c.note || '—'}</small></td>
                <td>
                  {!c.revoked && c.used_count < c.max_uses ? (
                    <button className="btn sm danger" onClick={() => handleRevoke(c.code)}>Revoke</button>
                  ) : <small style={{ color: 'var(--text-2)' }}>
                    {c.revoked ? 'revoked' : 'used up'}
                  </small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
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
