import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

export function AcceptInvitePage({ token }: { token: string }) {
  const { refresh } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const r = await fetch('/api/auth/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, display_name: displayName || undefined }),
      });
      if (!r.ok) throw new Error((await r.json()).detail ?? 'Failed');
      await refresh();
      window.history.replaceState({}, '', '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invite');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="hdr-logo">P</div>
          <h1>Create your account</h1>
        </div>
        <form onSubmit={handleSubmit} className="login-form">
          <label className="field-label">
            Your name (optional)
            <input
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="Display name"
              autoFocus
            />
          </label>
          <label className="field-label">
            Set a password
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Choose a password"
              required
            />
          </label>
          {error && <div className="login-error">{error}</div>}
          <button type="submit" className="btn primary" disabled={loading}>
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
