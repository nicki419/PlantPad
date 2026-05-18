import type { RenderResult } from '../api/client';

// Mermaid is heavy (~500 kB minified) so we lazy-load it on first use and
// cache the initialised module. The cache survives HMR thanks to module
// identity, but is per-tab — no global mutation outside this file.
let _mermaidPromise: Promise<typeof import('mermaid').default> | null = null;

async function loadMermaid() {
  if (!_mermaidPromise) {
    _mermaidPromise = import('mermaid').then(mod => {
      const m = mod.default;
      m.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'default',
        // Keep fonts in sync with the rest of the app.
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      });
      return m;
    });
  }
  return _mermaidPromise;
}

let _idSeq = 0;

/**
 * Render a Mermaid source to SVG. Returns the same shape as the backend's
 * /api/render/svg so PreviewPane can stay format-agnostic.
 */
export async function renderMermaid(source: string): Promise<RenderResult> {
  const t0 = performance.now();
  try {
    const mermaid = await loadMermaid();
    const id = `mermaid-${++_idSeq}`;
    // Mermaid v11: render() returns { svg, bindFunctions? }.
    const { svg } = await mermaid.render(id, source);
    return {
      ok: true,
      svg,
      render_ms: Math.round(performance.now() - t0),
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Try to pluck a line number out of "Parse error on line N:".
    const lineMatch = message.match(/line\s+(\d+)/i);
    return {
      ok: false,
      error: 'Mermaid render failed',
      line: lineMatch ? Number(lineMatch[1]) : null,
      details: message,
      render_ms: Math.round(performance.now() - t0),
    };
  }
}
