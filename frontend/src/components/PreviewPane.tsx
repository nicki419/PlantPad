import { useRef, useState, useCallback } from 'react';
import { Icon } from './Icon';
import type { RenderResult } from '../api/client';
import type { RenderMode } from '../types';

interface PreviewPaneProps {
  result: RenderResult | null;
  rendering: boolean;
  onOpenExport: () => void;
  maximized: boolean;
  onMaximize: () => void;
  renderMode: RenderMode;
  onManualRender: () => void;
}

export function PreviewPane({ result, rendering, onOpenExport, maximized, onMaximize, renderMode, onManualRender }: PreviewPaneProps) {
  const hasSvg = result?.ok && result.svg;
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLDivElement>(null);
  const panning = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setZoom(z => Math.min(4, Math.max(0.25, z * (e.deltaY < 0 ? 1.1 : 0.9))));
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    panning.current = true;
    lastPos.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!panning.current || !canvasRef.current) return;
    canvasRef.current.scrollLeft -= e.clientX - lastPos.current.x;
    canvasRef.current.scrollTop -= e.clientY - lastPos.current.y;
    lastPos.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseUp = useCallback(() => { panning.current = false; }, []);

  const fitToPane = () => {
    const canvas = canvasRef.current;
    const svgEl = canvas?.querySelector('svg');
    if (!canvas || !svgEl) return;
    const cw = canvas.clientWidth - 48;
    const ch = canvas.clientHeight - 48;
    const sw = svgEl.viewBox.baseVal.width || svgEl.clientWidth;
    const sh = svgEl.viewBox.baseVal.height || svgEl.clientHeight;
    if (sw && sh) setZoom(Math.min(cw / sw, ch / sh, 1));
  };

  return (
    <section className={`preview-pane${maximized ? ' maximized' : ''}`}>
      <div className="preview-toolbar">
        <span className={`status-pill${hasSvg ? ' live' : ''}`}><span className="dot" /> {rendering ? 'Rendering…' : hasSvg ? 'Live · synced' : 'Preview pending'}</span>
        <span className="preview-meta">{result?.render_ms != null ? `${result.render_ms} ms` : 'PlantUML SVG'}</span>
        {renderMode === 'manual' && (
          <button className="btn sm" onClick={onManualRender} title="Render diagram (manual mode)">
            ▶ Render
          </button>
        )}
        <span className="spacer" />
        <button className="btn sm icon" onClick={() => setZoom(z => Math.max(0.25, z / 1.2))} title="Zoom out">−</button>
        <span className="zoom-label">{Math.round(zoom * 100)}%</span>
        <button className="btn sm icon" onClick={() => setZoom(z => Math.min(4, z * 1.2))} title="Zoom in">+</button>
        <button className="btn sm icon" onClick={fitToPane} title="Fit to pane">⊡</button>
        <button className="btn sm icon" onClick={() => setZoom(1)} title="1:1">1:1</button>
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
        style={{ overflow: 'auto' }}
      >
        {hasSvg ? (
          <div
            className="rendered-svg"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', display: 'inline-block' }}
            dangerouslySetInnerHTML={{ __html: result.svg ?? '' }}
          />
        ) : result && !result.ok ? (
          <div className="render-error">
            <strong>{result.error ?? 'Render failed'}</strong>
            {result.line != null && <span>Line {result.line}</span>}
            <pre>{result.details}</pre>
          </div>
        ) : (
          <div className="render-empty">Open a .puml file to see the preview.</div>
        )}
      </div>
    </section>
  );
}
