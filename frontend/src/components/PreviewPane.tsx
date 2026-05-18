import { useRef, useState, useCallback, useEffect } from 'react';
import { Icon } from './Icon';
import type { RenderResult, RenderDiagnostic } from '../api/client';
import type { RenderMode } from '../types';
import { setRenderError, clearRenderError } from '../editor/plantumlLint';

interface PreviewPaneProps {
  result: RenderResult | null;
  rendering: boolean;
  onOpenExport: () => void;
  maximized: boolean;
  onMaximize: () => void;
  renderMode: RenderMode;
  onManualRender: () => void;
  /** Current editor source — used by "Copy as code". */
  source: string;
  /** Apply a backend-recommended fix to the current source. Receives the
   *  diagnostic's `fix` payload; the caller does the actual mutation. */
  onApplyFix?: (fix: NonNullable<RenderDiagnostic['fix']>) => void;
}

export function PreviewPane({ result, rendering, onOpenExport, maximized, onMaximize, renderMode, onManualRender, source, onApplyFix }: PreviewPaneProps) {
  const hasSvg = !!result?.svg;
  const isError = !!result && !result.ok;
  const autoFixes = result?.auto_fixes ?? [];
  const [autoFixesOpen, setAutoFixesOpen] = useState(false);

  // When a render takes longer than ~700ms it's almost always because the
  // stdlib resolver is fetching upstream libraries on a cold cache. Swap
  // the status pill text so the user understands the delay isn't a hang.
  // The threshold is below typical first-fetch time (1–2s) but above the
  // 100–300ms a hot-cache render takes, so cheap renders never flash this.
  const [slowRender, setSlowRender] = useState(false);
  // Detect whether the current source actually references the stdlib, so we
  // only escalate to "Auto-resolving…" when that's the plausible explanation.
  const hasStdlibIncludes = /^[ \t]*!include(?:_many|sub)?[ \t]+<[^>\n]+>/m.test(source);
  useEffect(() => {
    if (!rendering) { setSlowRender(false); return; }
    const t = window.setTimeout(() => setSlowRender(true), 700);
    return () => clearTimeout(t);
  }, [rendering]);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [copyFlash, setCopyFlash] = useState<'image' | 'code' | null>(null);

  // Briefly flash the copy button so the user knows it worked.
  function flashCopy(kind: 'image' | 'code') {
    setCopyFlash(kind);
    setTimeout(() => setCopyFlash(null), 1500);
  }
  async function copyAsCode() {
    if (!source) return;
    try { await navigator.clipboard.writeText(source); flashCopy('code'); }
    catch { /* clipboard denied — fail silently */ }
  }
  async function copyAsImage() {
    // SVG → PNG conversion via OffscreenCanvas so we can put a real image
    // on the clipboard (most apps reject SVG paste).
    const svgText = result?.svg;
    if (!svgText) return;
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        const svgBlob = new Blob([svgText], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 800;
          canvas.height = img.naturalHeight || img.height || 600;
          const ctx = canvas.getContext('2d');
          if (!ctx) { URL.revokeObjectURL(url); reject(new Error('canvas')); return; }
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
          canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/png');
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('svg load')); };
        img.src = url;
      });
      // Modern clipboard API — needs https or localhost.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flashCopy('image');
    } catch { /* clipboard or render failure — silent */ }
  }
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const panning = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

  // Push render errors into the editor's lint provider so the failing line
  // gets a red squiggle + gutter marker. Clears when the render succeeds.
  useEffect(() => {
    if (result && !result.ok) {
      setRenderError(result.line ?? null, result.error ?? 'Render failed');
    } else {
      setRenderError(null, null);
    }
  }, [result?.ok, result?.line, result?.error]);

  // Belt-and-braces: clear lint whenever the source text changes. Without
  // this, switching tabs (or editing the source mid-render) leaves the
  // prior file's render error squiggling on the new content until the next
  // render completes — confusing because the source looks fine.
  useEffect(() => {
    clearRenderError();
  }, [source]);

  // Read SVG natural size and lock it so the inner box doesn't react to the surrounding zoom.
  useEffect(() => {
    const svgEl = svgWrapRef.current?.querySelector('svg');
    if (!svgEl) { setNatural(null); return; }
    const vb = svgEl.viewBox?.baseVal;
    const w = vb?.width || svgEl.clientWidth || 400;
    const h = vb?.height || svgEl.clientHeight || 300;
    setNatural({ w, h });
    svgEl.removeAttribute('width');
    svgEl.removeAttribute('height');
    svgEl.style.width = `${w}px`;
    svgEl.style.height = `${h}px`;
    svgEl.style.display = 'block';
  }, [result?.svg]);

  // Center the diagram inside the canvas whenever the diagram, zoom, or canvas size changes meaningfully.
  const center = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !natural) return;
    setOffset({
      x: (canvas.clientWidth - natural.w * zoom) / 2,
      y: (canvas.clientHeight - natural.h * zoom) / 2,
    });
  }, [natural, zoom]);

  // Center on first render of a new diagram.
  useEffect(() => {
    if (!natural) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setOffset({
      x: (canvas.clientWidth - natural.w) / 2,
      y: (canvas.clientHeight - natural.h) / 2,
    });
    setZoom(1);
  }, [natural?.w, natural?.h]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setZoom(z => {
      const next = Math.min(8, Math.max(0.1, z * factor));
      const k = next / z;
      // Zoom around the cursor: keep the point under the mouse fixed.
      setOffset(o => ({
        x: mx - (mx - o.x) * k,
        y: my - (my - o.y) * k,
      }));
      return next;
    });
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    panning.current = true;
    lastPos.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!panning.current) return;
    const dx = e.clientX - lastPos.current.x;
    const dy = e.clientY - lastPos.current.y;
    lastPos.current = { x: e.clientX, y: e.clientY };
    setOffset(o => ({ x: o.x + dx, y: o.y + dy }));
  }, []);

  const handleMouseUp = useCallback(() => { panning.current = false; }, []);

  const fitToPane = () => {
    const canvas = canvasRef.current;
    if (!canvas || !natural) return;
    const cw = canvas.clientWidth - 80;
    const ch = canvas.clientHeight - 80;
    const z = Math.max(0.1, Math.min(cw / natural.w, ch / natural.h, 4));
    setZoom(z);
    setOffset({
      x: (canvas.clientWidth - natural.w * z) / 2,
      y: (canvas.clientHeight - natural.h * z) / 2,
    });
  };

  const resetOneToOne = () => {
    setZoom(1);
    center();
  };

  return (
    <section className={`preview-pane${maximized ? ' maximized' : ''}`}>
      <div className="preview-toolbar">
        <span className={`status-pill${hasSvg ? ' live' : ''}${rendering && slowRender ? ' slow' : ''}`}>
          <span className="dot" />
          {rendering
            ? (slowRender && hasStdlibIncludes
                ? 'Auto-resolving libraries…'
                : slowRender
                  ? 'Rendering — taking longer than usual…'
                  : 'Rendering…')
            : hasSvg ? 'Live · synced' : 'Preview pending'}
        </span>
        {rendering && slowRender && hasStdlibIncludes && (
          <span
            className="slow-render-hint"
            title="PlantPad is fetching stdlib files from upstream on cache miss. First render is the slow one; subsequent renders are fast."
          >
            fetching from upstream — only the first render is slow
          </span>
        )}
        <span className="preview-meta">{result?.render_ms != null ? `${result.render_ms} ms` : 'PlantUML SVG'}</span>
        {autoFixes.length > 0 && (
          <span className="auto-fixes-wrap">
            <button
              className="auto-fixes-pill"
              title={`PlantPad auto-fixed ${autoFixes.length} issue${autoFixes.length === 1 ? '' : 's'} in your source. Click to see what.`}
              onClick={() => setAutoFixesOpen(o => !o)}
            >
              ✨ Auto-fixed {autoFixes.length}
            </button>
            {autoFixesOpen && (
              <div className="auto-fixes-popover" onMouseLeave={() => setAutoFixesOpen(false)}>
                <div className="auto-fixes-popover-title">PlantPad fixed these so your diagram renders:</div>
                <ul>
                  {autoFixes.map((fix, i) => <li key={i}>{fix}</li>)}
                </ul>
                <div className="auto-fixes-popover-hint">
                  Your source file is unchanged — fixes are applied at render time only.
                </div>
              </div>
            )}
          </span>
        )}
        {renderMode === 'manual' && (
          <button className="btn sm" onClick={onManualRender} title="Render diagram (manual mode)">
            ▶ Render
          </button>
        )}
        <span className="spacer" />
        <button className="btn sm icon" onClick={() => setZoom(z => Math.max(0.1, z / 1.2))} title="Zoom out">−</button>
        <span className="zoom-label">{Math.round(zoom * 100)}%</span>
        <button className="btn sm icon" onClick={() => setZoom(z => Math.min(8, z * 1.2))} title="Zoom in">+</button>
        <button className="btn sm icon" onClick={fitToPane} title="Fit to pane">⊡</button>
        <button className="btn sm icon" onClick={resetOneToOne} title="Reset to 1:1, centered">1:1</button>
        <button className="btn sm icon" title={maximized ? 'Restore split' : 'Maximize preview'} onClick={onMaximize}>⤢</button>
        <button
          className="btn sm icon"
          title="Copy diagram as PNG image to clipboard"
          onClick={copyAsImage}
          disabled={!hasSvg}
        >{copyFlash === 'image' ? '✓' : '🖼'}</button>
        <button
          className="btn sm icon"
          title="Copy PlantUML source to clipboard"
          onClick={copyAsCode}
          disabled={!source}
        >{copyFlash === 'code' ? '✓' : '📋'}</button>
        <button className="btn sm primary" onClick={onOpenExport}><Icon name="download" size={12} /> Export</button>
      </div>
      <div
        ref={canvasRef}
        className="preview-canvas"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {hasSvg ? (
          <>
            {isError && (
              <div className="render-error-banner">
                <strong>{result?.error ?? 'Render failed'}</strong>
                {result?.line != null && <span> · line {result.line}</span>}
                <small>{result?.details}</small>
              </div>
            )}
            <DiagnosticsList diagnostics={result?.diagnostics ?? []} onApplyFix={onApplyFix} />
            <div
              ref={svgWrapRef}
              className={`rendered-svg-stage${isError ? ' is-error' : ''}`}
              style={natural ? {
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                transformOrigin: 'top left',
                width: `${natural.w}px`,
                height: `${natural.h}px`,
              } : undefined}
            >
              <div
                className="rendered-svg"
                dangerouslySetInnerHTML={{ __html: result?.svg ?? '' }}
              />
            </div>
          </>
        ) : isError ? (
          <div className="render-error">
            <strong>{result?.error ?? 'Render failed'}</strong>
            {result?.line != null && <span>Line {result.line}</span>}
            <pre>{result?.details}</pre>
            <DiagnosticsList diagnostics={result?.diagnostics ?? []} onApplyFix={onApplyFix} />
          </div>
        ) : (
          <div className="render-empty">Open a .puml file to see the preview.</div>
        )}
      </div>
    </section>
  );
}

/**
 * Actionable diagnostic cards shown beneath the error banner (or above the
 * SVG when render succeeded with educational hints). Each card is colour-
 * coded by severity and may offer a one-click fix button.
 */
function DiagnosticsList({ diagnostics, onApplyFix }: {
  diagnostics: RenderDiagnostic[];
  onApplyFix?: (fix: NonNullable<RenderDiagnostic['fix']>) => void;
}) {
  if (!diagnostics.length) return null;
  // Show the most actionable cards first: errors → warnings → hints.
  const order: Record<RenderDiagnostic['severity'], number> = { error: 0, warning: 1, hint: 2 };
  const sorted = [...diagnostics].sort((a, b) => order[a.severity] - order[b.severity]);
  return (
    <div className="render-diagnostics">
      {sorted.map((d, i) => (
        <div key={i} className={`diagnostic diagnostic-${d.severity}`}>
          <div className="diagnostic-head">
            <span className="diagnostic-icon" aria-hidden>
              {d.severity === 'error' ? '⚠' : d.severity === 'warning' ? '⚠' : '💡'}
            </span>
            <strong>{d.title}</strong>
            {d.line != null && <span className="diagnostic-line">line {d.line}</span>}
          </div>
          <div className="diagnostic-body">{d.body}</div>
          {d.fix && onApplyFix && (d.fix.inject_after_startuml || d.fix.replacement) && (
            <button
              className="btn sm primary diagnostic-fix"
              onClick={() => onApplyFix(d.fix!)}
            >
              {d.fix.description ?? 'Apply suggested fix'}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
