export const CSRF_COOKIE = 'plantpad_csrf';
export const CSRF_HEADER = 'X-CSRF-Token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const PRE_AUTH_PATH = /^\/api\/auth\/(?:login|password-reset\/(?:request|complete)|accept-invite|(?:google|microsoft)\/callback)\/?$/;
const CSRF_FETCH_INSTALLED = Symbol.for('plantpad.csrf-fetch-installed');

let csrfMemo: { token: Promise<string>; expiresAt: number } | undefined;

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${CSRF_COOKIE}=`;
  const cookie = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  const value = cookie?.slice(prefix.length);
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function clearCsrfMemo(): void {
  csrfMemo = undefined;
}

export async function ensureCsrfToken(): Promise<string> {
  const cookie = readCsrfCookie();
  if (cookie) {
    clearCsrfMemo();
    return cookie;
  }
  if (csrfMemo && csrfMemo.expiresAt > Date.now()) return csrfMemo.token;

  const memo = {
    expiresAt: Infinity,
    token: window.fetch('/api/auth/csrf', { credentials: 'same-origin' }).then(async response => {
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.detail ?? 'Could not get a CSRF token');
      }
      const { csrf_token, expires_at } = await response.json() as { csrf_token: string; expires_at: string };
      if (!csrf_token) throw new Error('Could not get a CSRF token');
      memo.expiresAt = Date.parse(expires_at);
      return csrf_token;
    }).catch(error => {
      if (csrfMemo === memo) clearCsrfMemo();
      throw error;
    }),
  };
  csrfMemo = memo;
  return memo.token;
}

// The caller checks the request method and destination before adding the token.
function withCsrfHeader(init: RequestInit, token: string): RequestInit {
  const headers = new Headers(init.headers);
  headers.set(CSRF_HEADER, token);
  return { ...init, headers };
}

export function installCsrfFetch(): void {
  if (typeof window === 'undefined') return;
  const originalFetch = window.fetch as typeof fetch & { [CSRF_FETCH_INSTALLED]?: boolean };
  if (originalFetch[CSRF_FETCH_INSTALLED]) return;
  const send = originalFetch.bind(window);

  const wrapped: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (SAFE_METHODS.has(method) || window.__PLANTPAD_AUTH_ENABLED__ === false) return send(input, init);

    const url = new URL(request?.url ?? String(input), document.baseURI);
    if (url.origin !== window.location.origin || PRE_AUTH_PATH.test(url.pathname)) return send(input, init);

    const headers = new Headers(init?.headers ?? request?.headers);
    if (headers.has('Authorization')) return send(input, init);

    return send(input, withCsrfHeader({ ...init, headers }, await ensureCsrfToken()));
  };
  window.fetch = Object.assign(wrapped, { [CSRF_FETCH_INSTALLED]: true });
}
