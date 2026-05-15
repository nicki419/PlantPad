import { useState } from 'react';
import { completePasswordReset } from '../api/client';
import { useAuth } from '../contexts/AuthContext';

export function ResetPasswordPage({ token }: { token: string }) {
  const { refresh } = useAuth();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (pw !== confirm) { setError("Passwords don't match"); return; }
    if (pw.length < 8) { setError('Password must be at least 8 characters'); return; }
    setLoading(true);
    try {
      await completePasswordReset(token, pw);
      await refresh();
      window.history.replaceState({}, '', '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="hdr-logo">P</div>
          <h1>Set a new password</h1>
        </div>
        <form className="login-form" onSubmit={handleSubmit}>
          <label className="field-label">
            New password
            <input
              type="password"
              value={pw}
              onChange={e => setPw(e.target.value)}
              minLength={8}
              required
              autoFocus
            />
          </label>
          <label className="field-label">
            Confirm
            <input
              type="password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              minLength={8}
              required
            />
          </label>
          {error && <div className="login-error">{error}</div>}
          <button type="submit" className="btn primary" disabled={loading}>
            {loading ? 'Saving…' : 'Set password & sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
