import { useEffect, useState } from 'react';
import { apiLogin, fetchAuthConfig, startGoogleSignIn, startMicrosoftSignIn, requestPasswordReset } from '../api/client';
import { useAuth } from '../contexts/AuthContext';

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  not_invited: "That account isn't on this PlantPad. Ask an admin to invite you first.",
  account_conflict: 'That account is already linked to a different sign-in. Ask an admin.',
  invalid_state: 'Sign-in link expired. Please try again.',
  not_configured: 'Google sign-in is not configured on this server.',
  google_unreachable: "Couldn't reach Google. Please try again.",
  unverified_email: 'Your Google account email is not verified.',
  no_access_token: 'Google did not return an access token.',
  microsoft_cancelled: 'Microsoft sign-in was cancelled.',
  microsoft_not_configured: 'Microsoft sign-in is not configured on this server.',
  microsoft_unreachable: "Couldn't reach Microsoft. Please try again.",
  microsoft_token_exchange_failed: 'Sign-in failed. Please try again.',
  microsoft_sign_in_failed: 'Sign-in failed. Please try again.',
  microsoft_unavailable: 'Sign-in is temporarily unavailable. The team has been notified.',
  microsoft_invalid_id_token: 'Sign-in failed. Please try again.',
  tenant_mismatch: 'That Microsoft account is not allowed to sign in here.',
  microsoft_no_email: 'Microsoft did not return an email address for that account.',
};

export function LoginPage() {
  const { refresh } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [microsoftEnabled, setMicrosoftEnabled] = useState(false);

  useEffect(() => {
    fetchAuthConfig().then(c => {
      setGoogleEnabled(c.google_enabled);
      setMicrosoftEnabled(c.microsoft_enabled);
    }).catch(() => {});
    // Surface any auth_error returned from an OAuth callback redirect.
    const params = new URLSearchParams(window.location.search);
    const code = params.get('auth_error');
    if (code) {
      setError(AUTH_ERROR_MESSAGES[code] ?? `Sign-in failed: ${code}`);
      params.delete('auth_error');
      const next = window.location.pathname + (params.toString() ? `?${params}` : '');
      window.history.replaceState({}, '', next);
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiLogin(email, password);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError('');
    try {
      await startGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    }
  }

  async function handleMicrosoft() {
    setError('');
    try {
      await startMicrosoftSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microsoft sign-in failed');
    }
  }

  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    if (!forgotEmail.trim()) return;
    await requestPasswordReset(forgotEmail.trim());
    setForgotMsg('If that email is registered, a reset link is on the way.');
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="hdr-logo">P</div>
          <h1>PlantPad</h1>
        </div>
        <form onSubmit={handleSubmit} className="login-form">
          <label className="field-label">
            Email
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              autoFocus
            />
          </label>
          <label className="field-label">
            Password
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
          {error && <div className="login-error">{error}</div>}
          <button type="submit" className="btn primary" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
          <button type="button" className="link-btn" onClick={() => setShowForgot(s => !s)}>
            {showForgot ? 'Hide' : 'Forgot password?'}
          </button>
        </form>
        {showForgot && (
          <form className="login-form" onSubmit={handleForgot} style={{ marginTop: 12 }}>
            <label className="field-label">
              Email
              <input
                type="email"
                value={forgotEmail}
                onChange={e => setForgotEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <button type="submit" className="btn sm">Send reset link</button>
            {forgotMsg && <small className="profile-message">{forgotMsg}</small>}
          </form>
        )}
        {(googleEnabled || microsoftEnabled) && <div className="login-divider"><span>or</span></div>}
        {googleEnabled && (
            <button type="button" className="btn google-btn" onClick={handleGoogle}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
                <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
                <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" />
                <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.58 9 3.58z" />
              </svg>
              Sign in with Google
            </button>
        )}
        {microsoftEnabled && (
          <button type="button" className="btn microsoft-btn" onClick={handleMicrosoft}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <rect x="0" y="0" width="8" height="8" fill="#f25022" />
              <rect x="10" y="0" width="8" height="8" fill="#7fba00" />
              <rect x="0" y="10" width="8" height="8" fill="#00a4ef" />
              <rect x="10" y="10" width="8" height="8" fill="#ffb900" />
            </svg>
            Sign in with Microsoft
          </button>
        )}
        <p className="login-hint">Don't have an account? Contact your admin for an invite.</p>
      </div>
    </div>
  );
}
