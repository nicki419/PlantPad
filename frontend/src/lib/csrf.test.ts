import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiLogin } from '../api/client';
import { CSRF_HEADER, clearCsrfMemo, ensureCsrfToken, installCsrfFetch, readCsrfCookie } from './csrf';

const origin = 'https://plantpad.test';
const future = '2099-01-01T00:00:00Z';
const nativeFetch = vi.fn<typeof fetch>();
const testDocument = { cookie: '', baseURI: `${origin}/projects` };
const testWindow = { location: { origin }, fetch: nativeFetch };

beforeEach(() => {
  nativeFetch.mockReset().mockImplementation(async () => Response.json({ csrf_token: 'fetched', expires_at: future }));
  testDocument.cookie = '';
  testWindow.fetch = nativeFetch;
  vi.stubGlobal('document', testDocument);
  vi.stubGlobal('window', testWindow);
  clearCsrfMemo();
});

afterEach(() => vi.unstubAllGlobals());

describe('CSRF fetch', () => {
  it('finds and decodes the exact cookie name among other cookies', () => {
    testDocument.cookie = 'plantpad_csrf_old=wrong; prefs=one; plantpad_csrf=a%3Db==; theme=dark';
    expect(readCsrfCookie()).toBe('a=b==');
  });

  it('adds a cookie token to POST while preserving plain headers and the FormData body', async () => {
    testDocument.cookie = 'plantpad_csrf=from-cookie';
    installCsrfFetch();
    const body = new FormData();
    body.set('file', 'content');
    const headers = { 'X-Existing': 'keep-me' };
    await window.fetch('/api/files', { method: 'POST', headers, body });
    const [, init] = nativeFetch.mock.calls[0];
    expect(init?.body).toBe(body);
    expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe('from-cookie');
    expect(new Headers(init?.headers).get('X-Existing')).toBe('keep-me');
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
    expect(headers).toEqual({ 'X-Existing': 'keep-me' });
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });

  it('preserves Headers on Request inputs and installs only once', async () => {
    testDocument.cookie = 'plantpad_csrf=from-cookie';
    installCsrfFetch();
    const installed = window.fetch;
    installCsrfFetch();
    expect(window.fetch).toBe(installed);
    const input = new Request(`${origin}/api/files`, {
      method: 'PATCH', headers: new Headers({ 'X-Existing': 'keep-me' }), body: 'content',
    });
    await window.fetch(input);
    const [forwarded, init] = nativeFetch.mock.calls[0];
    expect(forwarded).toBe(input);
    expect(input.bodyUsed).toBe(false);
    expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe('from-cookie');
    expect(new Headers(init?.headers).get('X-Existing')).toBe('keep-me');
  });

  it.each(['GET', 'HEAD', 'OPTIONS'])('does not add a header to %s', async method => {
    installCsrfFetch();
    const init = { method };
    await window.fetch('/api/files', init);
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith('/api/files', init);
  });

  it('skips Authorization headers case-insensitively', async () => {
    installCsrfFetch();
    const init = { method: 'POST', headers: new Headers({ authorization: 'Bearer fixture' }) };
    await window.fetch('/api/files', init);
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith('/api/files', init);
  });

  it.each([
    'https://other.test/api/files', '/api/auth/login', '/api/auth/password-reset/request',
    '/api/auth/password-reset/complete', '/api/auth/accept-invite', '/api/auth/microsoft/callback',
  ])('does not add a header to %s', async url => {
    installCsrfFetch();
    const init = { method: 'POST' };
    await window.fetch(url, init);
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith(url, init);
  });

  it('falls back to a single memoized GET until a cookie is available', async () => {
    installCsrfFetch();
    expect(await Promise.all([ensureCsrfToken(), ensureCsrfToken()])).toEqual(['fetched', 'fetched']);
    expect(await ensureCsrfToken()).toBe('fetched');
    testDocument.cookie = 'plantpad_csrf=rotated';
    expect(await ensureCsrfToken()).toBe('rotated');
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith('/api/auth/csrf', { credentials: 'same-origin' });
  });

  it('clears a failed fallback so a subsequent call can retry', async () => {
    nativeFetch.mockResolvedValueOnce(Response.json({ detail: 'No session' }, { status: 401 }));
    await expect(ensureCsrfToken()).rejects.toThrow('No session');
    await expect(ensureCsrfToken()).resolves.toBe('fetched');
    expect(nativeFetch).toHaveBeenCalledTimes(2);
  });

  it('clears the fallback after a failed login without making login depend on it', async () => {
    installCsrfFetch();
    await ensureCsrfToken();
    nativeFetch.mockResolvedValueOnce(Response.json({ detail: 'Invalid credentials' }, { status: 401 }));
    vi.stubGlobal('fetch', window.fetch);
    await expect(apiLogin('user@example.test', 'wrong')).rejects.toThrow('Invalid credentials');
    await ensureCsrfToken();
    expect(nativeFetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/csrf', '/api/auth/login', '/api/auth/csrf',
    ]);
  });

  it('can be imported and installed without a window or document', () => {
    vi.unstubAllGlobals();
    expect(installCsrfFetch).not.toThrow();
    expect(readCsrfCookie()).toBeNull();
  });
});
