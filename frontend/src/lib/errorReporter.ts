/**
 * Global error reporter — POSTs uncaught errors and unhandled promise
 * rejections to /api/errors so the admin sees them in the error-log
 * panel along with the user, URL, browser, and a short error code the
 * user can quote when filing a bug.
 *
 * Best-effort. If the network call fails we drop the report — no point
 * having error-reporting loops.
 */

const REPORT_URL = '/api/errors';

interface ReportPayload {
  message: string;
  stack?: string | null;
  severity?: 'error' | 'warning' | 'info';
  url?: string;
  context?: Record<string, unknown>;
}

// Cheap rate-limit to avoid storms when the same code path errors per
// keystroke (eg. a bad render loop). 30 reports per session is plenty.
let _sessionReportCount = 0;
const _seenInSession = new Set<string>();
const _MAX_REPORTS = 30;

function _shouldSkip(p: ReportPayload): boolean {
  if (_sessionReportCount >= _MAX_REPORTS) return true;
  // Coarse de-dup so the SAME error logs once per session.
  const key = `${p.message}|${(p.stack || '').slice(0, 200)}`;
  if (_seenInSession.has(key)) return true;
  _seenInSession.add(key);
  _sessionReportCount += 1;
  return false;
}

export async function reportError(p: ReportPayload): Promise<void> {
  if (_shouldSkip(p)) return;
  const body = {
    message: p.message?.slice(0, 4000) || 'unknown',
    stack: p.stack?.slice(0, 16000),
    severity: p.severity ?? 'error',
    url: p.url ?? window.location.pathname + window.location.search,
    context: p.context,
  };
  try {
    await fetch(REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      // Use keepalive so reports fire even during page unload.
      keepalive: true,
      body: JSON.stringify(body),
    });
  } catch {
    // Swallow — we don't want a failing report to throw and re-enter the
    // reporting loop.
  }
}

/** Install window-level handlers. Idempotent: safe to call twice. */
let _installed = false;
export function installGlobalErrorReporter(): void {
  if (_installed || typeof window === 'undefined') return;
  _installed = true;

  window.addEventListener('error', e => {
    reportError({
      message: e.message || 'window.onerror',
      stack: e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`,
      context: { type: 'window.error', filename: e.filename, line: e.lineno, col: e.colno },
    });
  });

  window.addEventListener('unhandledrejection', e => {
    const reason = e.reason as { message?: string; stack?: string } | string | undefined;
    const msg = typeof reason === 'string' ? reason : reason?.message || 'Unhandled promise rejection';
    const stack = typeof reason === 'string' ? undefined : reason?.stack;
    reportError({
      message: msg,
      stack,
      context: { type: 'unhandledrejection' },
    });
  });
}
