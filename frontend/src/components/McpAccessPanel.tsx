import { useState } from 'react';
import { createMcpSessionToken, type McpSessionToken } from '../api/client';
import { useAuth } from '../contexts/AuthContext';

const TOKEN_LIFETIMES = [
  { label: '4 hours', seconds: 14400 },
  { label: '1 day', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
  { label: '30 days', seconds: 2592000 },
  { label: '90 days', seconds: 7776000 },
  { label: '1 year', seconds: 31536000 },
];

export function McpAccessPanel() {
  const { authEnabled, user } = useAuth();
  if (!authEnabled || !user) return null;
  return <McpAccessForm key={user.id} />;
}

function McpAccessForm() {
  const [result, setResult] = useState<McpSessionToken | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [ttlSeconds, setTtlSeconds] = useState(14400);

  async function createToken() {
    setCreating(true);
    setError('');
    setResult(null);
    try {
      setResult(await createMcpSessionToken(ttlSeconds));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create an MCP session token.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="setting-row mcp-access-panel" aria-label="MCP access">
      <h2>MCP access</h2>
      <p>PlantPad web sessions last 4 hours. Choose how long an MCP token stays valid.</p>
      <label className="field-label">
        Token lifetime
        <select
          value={ttlSeconds}
          onChange={event => setTtlSeconds(Number(event.target.value))}
          disabled={creating}
        >
          {TOKEN_LIFETIMES.map(option => (
            <option key={option.seconds} value={option.seconds}>{option.label}</option>
          ))}
        </select>
      </label>
      <button type="button" className="btn" onClick={createToken} disabled={creating}>
        {creating ? 'Creating token…' : 'Create MCP session token'}
      </button>
      {error && <div className="profile-message" role="alert">{error}</div>}
      {result && <McpTokenResult key={result.token} token={result.token} expiresAt={result.expires_at} />}
    </section>
  );
}

export function McpTokenResult({ token, expiresAt }: { token: string; expiresAt: string }) {
  const [copyStatus, setCopyStatus] = useState('');

  async function copyToken() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(token);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Could not copy to the clipboard. Select the token and copy it manually.');
    }
  }

  return (
    <>
      <label className="field-label">
        MCP session token
        <input value={token} readOnly autoComplete="off" spellCheck={false} />
      </label>
      <div className="mcp-copy-row">
        <button type="button" className="btn sm" onClick={copyToken}>Copy</button>
        <span className="profile-message" role="status">{copyStatus}</span>
      </div>
      <p>Expires <time dateTime={expiresAt}>{new Date(expiresAt).toLocaleString()}</time>.</p>
      <p>This token is shown only once and grants access until it expires or is revoked.</p>
      <code>{'Authorization: Bearer <token>'}</code>
    </>
  );
}
