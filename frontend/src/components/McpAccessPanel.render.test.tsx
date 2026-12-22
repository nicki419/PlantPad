import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAuth } from '../contexts/AuthContext';
import { McpAccessPanel, McpTokenResult } from './McpAccessPanel';

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const user = { id: 1, email: 'user@example.test', display_name: null, role: 'user' };
const auth = { user, authEnabled: true, loading: false, refresh: async () => {}, logout: async () => {} };

beforeEach(() => vi.mocked(useAuth).mockReturnValue(auth));

describe('MCP access panel', () => {
  it('is hidden when auth is disabled or no user is signed in', () => {
    vi.mocked(useAuth).mockReturnValueOnce({ ...auth, authEnabled: false });
    expect(renderToStaticMarkup(<McpAccessPanel />)).toBe('');
    vi.mocked(useAuth).mockReturnValueOnce({ ...auth, user: null });
    expect(renderToStaticMarkup(<McpAccessPanel />)).toBe('');
  });

  it('renders the lifetime preset controls and create button before a token has been issued', () => {
    const markup = renderToStaticMarkup(<McpAccessPanel />);
    expect(markup).toContain('Create MCP session token');
    expect(markup).toContain('4 hours');
    expect(markup).toContain('Token lifetime');
    expect(markup).toMatch(/<select[^>]*>/);
    for (const label of ['1 day', '7 days', '30 days', '90 days', '1 year']) {
      expect(markup).toContain(label);
    }
    expect(markup).toContain('<option value="14400" selected="">4 hours</option>');
    expect(markup).not.toContain('Authorization: Bearer');
  });

  it('shows the secret only in a readonly field, not in the authorization template', () => {
    const token = 'fixture-token-once';
    const expiry = '2026-12-04T20:00:00Z';
    const markup = renderToStaticMarkup(<McpTokenResult token={token} expiresAt={expiry} />);
    expect(markup.match(new RegExp(token, 'g'))).toHaveLength(1);
    expect(markup).toMatch(/<input[^>]*readOnly=""[^>]*value="fixture-token-once"/);
    expect(markup).toContain('Authorization: Bearer &lt;token&gt;');
    expect(markup).toContain('shown only once');
    expect(markup).toContain(new Date(expiry).toLocaleString());
  });
});
