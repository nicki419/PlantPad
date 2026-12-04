import { useRef, useState, useCallback, useEffect } from 'react';
import { Icon } from './Icon';
import type { PlantumlVersion, RenderResult } from '../api/client';
import { PlantumlVersionSelect } from './plantuml/PlantumlVersionSelect';
import type { RenderMode } from '../types';

interface PreviewPaneProps {
  result: RenderResult | null;
  rendering: boolean;
  onOpenExport: () => void;
  maximized: boolean;
  onMaximize: () => void;
  renderMode: RenderMode;
  onManualRender: () => void;
  plantumlVersions?: PlantumlVersion[];
  plantumlEffectiveSlug?: string | null;
  plantumlEffectiveSource?: string | null;
  plantumlVersionsLoading?: boolean;
  plantumlVersionsError?: string | null;
  plantumlVersion?: string | null;
  onPlantumlVersionChange?: (slug: string | null) => void;
}

export function PreviewPane({
  result, rendering, onOpenExport, maximized, onMaximize, renderMode, onManualRender,
  plantumlVersions = [], plantumlEffectiveSlug = null, plantumlEffectiveSource = null,
  plantumlVersionsLoading, plantumlVersionsError, plantumlVersion = null, onPlantumlVersionChange,
}: PreviewPaneProps) {
  const hasSvg = !!result?.svg;
  const isError = !!result && !result.ok;
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const panning = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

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
        <span className={`status-pill${hasSvg ? ' live' : ''}`}><span className="dot" /> {rendering ? 'Rendering…' : hasSvg ? 'Live · synced' : 'Preview pending'}</span>
        <span className="preview-meta">{result?.render_ms != null ? `${result.render_ms} ms` : 'PlantUML SVG'}</span>
        {onPlantumlVersionChange && (
          <span className="preview-version-control">
            <PlantumlVersionSelect
              compact
              label="PlantUML version for preview"
              title="PlantUML version used for the preview"
              versions={plantumlVersions}
              effectiveSlug={plantumlEffectiveSlug}
              effectiveSource={plantumlEffectiveSource}
              loading={plantumlVersionsLoading}
              error={plantumlVersionsError}
              value={plantumlVersion}
              onChange={onPlantumlVersionChange}
            />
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
          </div>
        ) : (
          <div className="render-empty">Open a .puml file to see the preview.</div>
        )}
      </div>
    </section>
  );
}
