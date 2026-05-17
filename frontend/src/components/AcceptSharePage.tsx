import { useEffect, useState } from 'react';
import { projectsApi, type SharedProjectPreview } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { LoginPage } from './LoginPage';

interface Props {
  token: string;
}

function formatExpiry(iso: string | null): string {
  if (!iso) return 'never';
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
}

export function AcceptSharePage({ token }: Props) {
  const { user, loading: authLoading, authEnabled } = useAuth();
  const [preview, setPreview] = useState<SharedProjectPreview | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [acceptErr, setAcceptErr] = useState<string | null>(null);

  useEffect(() => {
    projectsApi.previewShare(token)
      .then(setPreview)
      .catch(e => setLoadErr(e instanceof Error ? e.message : 'Failed to load share'));
  }, [token]);

  async function handleAccept() {
    setAccepting(true);
    setAcceptErr(null);
    try {
      const project = await projectsApi.acceptShare(token, password || undefined);
      // Drop the share path from history so a refresh doesn't try to re-accept,
      // then bounce to the app root. The app will list projects on next mount and
      // the newly-accepted one will be there.
      window.history.replaceState({}, '', '/');
      window.location.assign(`/?project=${project.id}`);
    } catch (e) {
      setAcceptErr(e instanceof Error ? e.message : 'Failed to accept share');
    } finally {
      setAccepting(false);
    }
  }

  // Auth gate: shared projects always require a real user account so the
  // member row has somewhere to point. LoginPage signs the user in without
  // navigating, so after success this component re-renders past the gate.
  if (authEnabled && authLoading) return <div className="app-loading">Loading…</div>;
  if (authEnabled && !user) return <LoginPage />;

  return (
    <div className="login-page">
      <div className="login-card accept-share-card">
        <div className="login-brand">
          <div className="hdr-logo">P</div>
          <h1>Shared project</h1>
        </div>

        {loadErr && <div className="login-error">{loadErr}</div>}

        {preview && (
          <>
            <div className="share-preview">
              <div className="share-preview-row">
                <span className="share-preview-label">Project</span>
                <span className="share-preview-value"><code>{preview.project_name}</code></span>
              </div>
              <div className="share-preview-row">
                <span className="share-preview-label">Shared by</span>
                <span className="share-preview-value">{preview.owner_email}</span>
              </div>
              <div className="share-preview-row">
                <span className="share-preview-label">Access</span>
                <span className={`share-badge ${preview.access}`}>{preview.access}</span>
              </div>
              <div className="share-preview-row">
                <span className="share-preview-label">Diagrams</span>
                <span className="share-preview-value">{preview.file_count}</span>
              </div>
              <div className="share-preview-row">
                <span className="share-preview-label">Expires</span>
                <span className="share-preview-value">{formatExpiry(preview.expires_at)}</span>
              </div>
            </div>

            {preview.requires_password && (
              <label className="field-label" style={{ marginTop: 12 }}>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Required to accept this share"
                  autoFocus
                />
              </label>
            )}

            {acceptErr && <div className="login-error">{acceptErr}</div>}

            <button
              className="btn primary"
              onClick={handleAccept}
              disabled={accepting || (preview.requires_password && !password)}
              style={{ marginTop: 12 }}
            >
              {accepting ? 'Joining…' : `Accept as ${preview.access}`}
            </button>
            <p className="login-hint" style={{ marginTop: 12 }}>
              You'll be added to the project's members list. The owner can revoke access at any time.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
