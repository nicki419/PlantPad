import { useState } from 'react';
import { updateProfile, requestPasswordReset, privacyApi } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { Avatar } from './Avatar';

type PwMode = 'none' | 'create' | 'change';

interface ProfileProps {
  onClose: () => void;
  onOpenBilling?: () => void;
}

export function ProfileModal({ onClose, onOpenBilling }: ProfileProps) {
  const { user, refresh, logout } = useAuth();
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url ?? '');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMode, setPwMode] = useState<PwMode>('none');
  const [message, setMessage] = useState('');
  const [sendingReset, setSendingReset] = useState(false);

  if (!user) return null;

  const hasPassword = !!user.has_password;
  const hasGoogle = !!user.has_google;

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    try {
      const payload: Parameters<typeof updateProfile>[0] = {
        display_name: displayName || undefined,
        avatar_url: avatarUrl !== (user!.avatar_url ?? '') ? avatarUrl : undefined,
      };
      if (pwMode !== 'none' && newPw) {
        payload.new_password = newPw;
        if (pwMode === 'change') payload.current_password = currentPw;
      }
      await updateProfile(payload);
      await refresh();
      setCurrentPw('');
      setNewPw('');
      setPwMode('none');
      setMessage('Profile updated.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function handleSendReset() {
    if (!user) return;
    setSendingReset(true);
    setMessage('');
    try {
      await requestPasswordReset(user.email);
      setMessage(`A reset link has been emailed to ${user.email}. Check your inbox.`);
    } catch {
      setMessage('Could not send reset email.');
    } finally {
      setSendingReset(false);
    }
  }

  async function handleLogout() {
    await logout();
    onClose();
  }

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal profile-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Account</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <form className="profile-form" onSubmit={handleSaveProfile}>
          <Avatar
            email={user.email}
            nickname={user.display_name}
            gravatarUrl={user.avatar_url ?? undefined}
            size={64}
            className="profile-avatar-img"
            inline
          />
          <small className="profile-email">{user.email} · {user.role}</small>

          <div className="profile-sign-in-methods">
            <span className={`sign-in-chip${hasGoogle ? ' active' : ''}`}>
              {hasGoogle ? '✓' : '○'} Google
            </span>
            <span className={`sign-in-chip${hasPassword ? ' active' : ''}`}>
              {hasPassword ? '✓' : '○'} Password
            </span>
          </div>

          {onOpenBilling && (
            <button
              type="button"
              className="btn sm profile-billing-link"
              onClick={onOpenBilling}
            >
              Plan &amp; billing →
            </button>
          )}

          <label className="field-label">
            Display name
            <input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Your name" />
          </label>

          <label className="field-label">
            Avatar URL <small className="profile-hint">(blank uses Gravatar from your email)</small>
            <input
              type="url"
              value={avatarUrl}
              onChange={e => setAvatarUrl(e.target.value)}
              placeholder="https://example.com/me.png"
            />
          </label>

          {/* Password section: shape depends on whether one exists */}
          {pwMode === 'none' && (
            <div className="profile-password-block">
              {hasPassword ? (
                <>
                  <button type="button" className="btn sm" onClick={() => setPwMode('change')}>
                    Change password
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={handleSendReset}
                    disabled={sendingReset}
                  >
                    {sendingReset ? 'Sending…' : "I don't remember it — email me a reset link"}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn sm" onClick={() => setPwMode('create')}>
                    Create a password
                  </button>
                  <small className="profile-hint">
                    You currently sign in with Google. Adding a password gives you a second way in.
                  </small>
                </>
              )}
            </div>
          )}

          {pwMode === 'change' && (
            <>
              <label className="field-label">
                Current password
                <input
                  type="password"
                  value={currentPw}
                  onChange={e => setCurrentPw(e.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <label className="field-label">
                New password
                <input
                  type="password"
                  value={newPw}
                  onChange={e => setNewPw(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                />
              </label>
              <button type="button" className="link-btn" onClick={() => { setPwMode('none'); setCurrentPw(''); setNewPw(''); }}>
                Cancel password change
              </button>
            </>
          )}

          {pwMode === 'create' && (
            <>
              <label className="field-label">
                New password
                <input
                  type="password"
                  value={newPw}
                  onChange={e => setNewPw(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="At least 8 characters"
                />
              </label>
              <button type="button" className="link-btn" onClick={() => { setPwMode('none'); setNewPw(''); }}>
                Cancel
              </button>
            </>
          )}

          {message && <small className="profile-message">{message}</small>}

          <div className="profile-actions">
            <button type="submit" className="btn primary sm">Save changes</button>
            <button type="button" className="btn sm danger" onClick={handleLogout}>Sign out</button>
          </div>
        </form>

        <PrivacySection />
      </div>
    </div>
  );
}

/**
 * GDPR-aligned privacy controls — data export + account delete. Lives at
 * the bottom of the Profile modal because both actions need authentication
 * and naturally cluster with "your account" concerns.
 */
function PrivacySection() {
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string>('');

  async function handleExport() {
    setBusy('export');
    setErr(null);
    try {
      await privacyApi.exportData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') {
      setErr('Type DELETE to confirm');
      return;
    }
    setBusy('delete');
    setErr(null);
    try {
      const r = await privacyApi.deleteAccount();
      // Hard reload to drop the session cookie & state, then user lands on login.
      alert(`Account deleted. ${r.projects_deleted} project(s) removed.${r.stripe_warning ? '\n' + r.stripe_warning : ''}`);
      window.location.assign('/');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Delete failed');
      setBusy(null);
    }
  }

  return (
    <details className="privacy-section">
      <summary>Privacy &amp; your data</summary>
      <div className="privacy-body">
        {err && <div className="privacy-error">⚠ {err}</div>}

        <div className="privacy-action">
          <div>
            <strong>Export everything</strong>
            <p>Download a single .zip with every diagram you own, your styles, and a JSON snapshot of your account row. No passwords or sessions are included.</p>
          </div>
          <button className="btn sm" disabled={busy !== null} onClick={handleExport}>
            {busy === 'export' ? 'Building zip…' : 'Download export'}
          </button>
        </div>

        <div className="privacy-action danger">
          <div>
            <strong>Delete account</strong>
            <p>
              Permanent. Removes your account row, every project you own, all
              your saved styles, and cancels any active subscription. Projects
              shared with you stay with their other members.
            </p>
            <label className="field-label">
              Type <code>DELETE</code> to confirm
              <input
                type="text"
                value={deleteConfirm}
                onChange={e => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
              />
            </label>
          </div>
          <button
            className="btn sm danger"
            disabled={busy !== null || deleteConfirm.trim().toUpperCase() !== 'DELETE'}
            onClick={handleDelete}
          >
            {busy === 'delete' ? 'Deleting…' : 'Delete my account'}
          </button>
        </div>
      </div>
    </details>
  );
}
