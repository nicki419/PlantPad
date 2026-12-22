import { useEffect, useState } from 'react';

/**
 * Minimal History-API router for PlantPad.
 *
 * The backend already serves index.html for unknown paths (`spa_fallback` in
 * backend/app/main.py), so client routes survive a hard refresh without adding
 * a router dependency.
 */

export type Route =
  | { kind: 'overview' }
  | { kind: 'workspace'; id: number }
  | { kind: 'docs'; slug: string | null }
  | { kind: 'invite' }
  | { kind: 'reset' }
  | { kind: 'notfound' };

export const NAVIGATE_EVENT = 'plantpad:navigate';

function stripTrailingSlash(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '');
  return pathname;
}

/** Pure, unit-testable path parser. */
export function parseRoute(pathname: string): Route {
  const path = stripTrailingSlash(pathname || '/');
  if (path === '/' || path === '/projects') return { kind: 'overview' };
  const workspace = /^\/projects\/(\d+)$/.exec(path);
  if (workspace) return { kind: 'workspace', id: Number(workspace[1]) };
  if (path === '/docs') return { kind: 'docs', slug: null };
  const docs = /^\/docs\/([a-z0-9][a-z0-9-]*)$/.exec(path);
  if (docs) return { kind: 'docs', slug: docs[1] };
  if (path === '/accept-invite') return { kind: 'invite' };
  if (path === '/reset-password') return { kind: 'reset' };
  return { kind: 'notfound' };
}

export function projectPath(id: number): string {
  return `/projects/${id}`;
}

export function docsPath(slug?: string | null): string {
  return slug ? `${DOCS_PATH}/${encodeURIComponent(slug)}` : DOCS_PATH;
}

export const OVERVIEW_PATH = '/projects';
export const DOCS_PATH = '/docs';

/**
 * Push (or replace) a client route and notify the router hook. No server
 * round-trip: the SPA shell is already loaded.
 */
export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const current = window.location.pathname + window.location.search;
  if (options.replace) {
    if (current === path) return;
    window.history.replaceState({}, '', path);
  } else {
    if (current === path) return;
    window.history.pushState({}, '', path);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** Current route, kept in sync with popstate and in-app navigation. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const sync = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', sync);
    window.addEventListener(NAVIGATE_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(NAVIGATE_EVENT, sync);
    };
  }, []);

  return route;
}
