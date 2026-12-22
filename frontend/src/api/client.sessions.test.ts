import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMcpSessionToken, fetchSessionInfo, listSessions, revokeSession } from './client';
import { CSRF_HEADER, installCsrfFetch } from '../lib/csrf';

const nativeFetch = vi.fn<typeof fetch>();
const expiresAt = '2026-12-04T20:00:00Z';
const mcpToken = {
  token: 'fixture-mcp-token', token_type: 'Bearer', audience: 'plantpad-mcp', expires_at: expiresAt,
  ttl_seconds: 14400, usage: 'Authorization: Bearer <token>',
};

beforeEach(() => {
  nativeFetch.mockReset();
  vi.stubGlobal('document', { cookie: 'plantpad_csrf=fixture-csrf', baseURI: 'https://plantpad.test/' });
  vi.stubGlobal('window', { fetch: nativeFetch, location: { origin: 'https://plantpad.test' } });
  installCsrfFetch();
  vi.stubGlobal('fetch', window.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('session API', () => {
  it('creates an MCP token with a CSRF-authenticated POST', async () => {
    nativeFetch.mockResolvedValueOnce(Response.json(mcpToken));
    await expect(createMcpSessionToken()).resolves.toEqual(mcpToken);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
    const [url, init] = nativeFetch.mock.calls[0];
    expect(url).toBe('/api/auth/session/mcp-token');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe('fixture-csrf');
  });

  it('sends the chosen lifetime as a JSON body when provided', async () => {
    const longToken = { ...mcpToken, ttl_seconds: 31536000 };
    nativeFetch.mockResolvedValueOnce(Response.json(longToken));
    await expect(createMcpSessionToken(31536000)).resolves.toEqual(longToken);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
    const [url, init] = nativeFetch.mock.calls[0];
    expect(url).toBe('/api/auth/session/mcp-token');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe('fixture-csrf');
    expect(JSON.parse(String(init?.body))).toEqual({ ttl_seconds: 31536000 });
  });

  it('fetches session information and lists sessions without a CSRF header', async () => {
    const current = { id: 'one', kind: 'browser', created_at: expiresAt, expires_at: expiresAt, current: true };
    const info = {
      authenticated: true,
      user: { id: 1, email: 'user@example.test', display_name: null, role: 'user' },
      session: {
        id: 'one', kind: 'browser', auth_via: 'cookie', issued_at: expiresAt, expires_at: expiresAt,
        ttl_seconds: 14400, remaining_seconds: 3600,
      },
    };
    nativeFetch.mockResolvedValueOnce(Response.json(info)).mockResolvedValueOnce(Response.json([current]));
    await expect(fetchSessionInfo()).resolves.toEqual(info);
    await expect(listSessions()).resolves.toEqual([current]);
    expect(nativeFetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session', '/api/auth/sessions']);
    for (const [, init] of nativeFetch.mock.calls) expect(new Headers(init?.headers).has(CSRF_HEADER)).toBe(false);
  });

  it('revokes an encoded session ID with DELETE and accepts an empty success response', async () => {
    nativeFetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(revokeSession('one/two')).resolves.toBeUndefined();
    const [url, init] = nativeFetch.mock.calls[0];
    expect(url).toBe('/api/auth/sessions/one%2Ftwo');
    expect(init?.method).toBe('DELETE');
    expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe('fixture-csrf');
  });

  it.each([createMcpSessionToken, fetchSessionInfo, listSessions, () => revokeSession('one')])(
    'reports the server detail on rejection (%#)', async call => {
      nativeFetch.mockResolvedValueOnce(Response.json({ detail: 'Session expired' }, { status: 401 }));
      await expect(call()).rejects.toThrow('Session expired');
    },
  );
});
