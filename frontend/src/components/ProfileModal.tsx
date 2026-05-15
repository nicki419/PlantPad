import { useState } from 'react';
import { updateProfile, createInvite, searchUsers, type AuthUser } from '../api/client';
import { useAuth } from '../contexts/AuthContext';

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { user, refresh, logout } = useAuth();
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState<'profile' | 'invite'>('profile');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'user' | 'admin'>('user');
  const [inviteResult, setInviteResult] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<AuthUser[]>([]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    try {
      await updateProfile({
        display_name: displayName || undefined,
        current_password: currentPw || undefined,
        new_password: newPw || undefined,
      });
      await refresh();
      setCurrentPw('');
      setNewPw('');
      setMessage('Profile updated.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteResult('');
    try {
      const result = await createInvite(inviteEmail, inviteRole);
      setInviteResult(
        `Invite created. Share this link:\n${window.location.origin}/accept-invite?token=${result.token}`
      );
      setInviteEmail('');
    } catch (err) {
      setInviteResult(err instanceof Error ? err.message : 'Invite failed');
    }
  }

  async function handleSearch(q: string) {
    setSearchQ(q);
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const results = await searchUsers(q);
    setSearchResults(results);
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
        <div className="profile-tabs">
          <button
            className={tab === 'profile' ? 'active' : ''}
            onClick={() => setTab('profile')}
          >
            Profile
          </button>
          {user?.role === 'admin' && (
            <button
              className={tab === 'invite' ? 'active' : ''}
              onClick={() => setTab('invite')}
            >
              Invite &amp; Users
            </button>
          )}
        </div>

        {tab === 'profile' && (
          <form className="profile-form" onSubmit={handleSaveProfile}>
            <div className="profile-avatar">
              {(user?.display_name || user?.email || '?')[0].toUpperCase()}
            </div>
            <small className="profile-email">{user?.email} · {user?.role}</small>
            <label className="field-label">
              Display name
              <input
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                placeholder="Your name"
              />
            </label>
            <label className="field-label">
              Current password
              <input
                type="password"
                value={currentPw}
                onChange={e => setCurrentPw(e.target.value)}
                placeholder="Required to change password"
              />
            </label>
            <label className="field-label">
              New password
              <input
                type="password"
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                placeholder="Leave blank to keep current"
              />
            </label>
            {message && <small className="profile-message">{message}</small>}
            <div className="profile-actions">
              <button type="submit" className="btn primary sm">Save changes</button>
              <button type="button" className="btn sm danger" onClick={handleLogout}>Sign out</button>
            </div>
          </form>
        )}

        {tab === 'invite' && (
          <div className="invite-panel">
            <p className="ttl small">Search existing users</p>
            <label className="field-label">
              <input
                value={searchQ}
                onChange={e => handleSearch(e.target.value)}
                placeholder="Name or email…"
              />
            </label>
            {searchResults.length > 0 && (
              <div className="user-search-results">
                {searchResults.map(u => (
                  <div key={u.id} className="user-card">
                    <div className="user-avatar">
                      {(u.display_name || u.email)[0].toUpperCase()}
                    </div>
                    <div>
                      <strong>{u.display_name ?? u.email}</strong>
                      <small> {u.email} · {u.role}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="ttl small">Invite someone</p>
            <form onSubmit={handleInvite} className="invite-form">
              <label className="field-label">
                Email address
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={e => setInviteEmail(e.target.value)}
                  placeholder="colleague@example.com"
                  required
                />
              </label>
              <label className="field-label">
                Role
                <select
                  value={inviteRole}
                  onChange={e => setInviteRole(e.target.value as 'user' | 'admin')}
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              {inviteResult && <pre className="invite-result">{inviteResult}</pre>}
              <button type="submit" className="btn primary sm">Send invite</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
