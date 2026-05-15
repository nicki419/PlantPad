import { useEffect, useState } from 'react';
import { renderSvg } from '../api/client';
import { PREVIEW_TEMPLATES } from '../lib/styleProperties';

interface Props {
  styleSource: string;
  selectedTemplate: string;
  onSelectTemplate: (key: string) => void;
}

export function StylePreviewPane({ styleSource, selectedTemplate, onSelectTemplate }: Props) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [rendering, setRendering] = useState(false);
  const [autoRender, setAutoRender] = useState(true);
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    const template = PREVIEW_TEMPLATES[selectedTemplate];
    if (!template) return;
    if (!autoRender && renderTick === 0) return;
    const fullSource = styleSource
      ? template.source.replace('@startuml', `@startuml\n${styleSource}`)
      : template.source;
    let cancelled = false;
    setRendering(true);
    setError('');
    const timer = setTimeout(() => {
      renderSvg(fullSource, 'preview.puml')
        .then(result => {
          if (cancelled) return;
          if (result.ok && result.svg) { setSvg(result.svg); setError(''); }
          else { setSvg(''); setError(result.error ?? 'Render failed'); }
        })
        .catch(() => { if (!cancelled) { setSvg(''); setError('Render unavailable'); } })
        .finally(() => { if (!cancelled) setRendering(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleSource, selectedTemplate, autoRender, renderTick]);

  return (
    <div className="sc-preview-pane">
      <div className="sc-preview-toolbar">
        <div className="sc-preview-tabs">
          {Object.entries(PREVIEW_TEMPLATES).map(([key, t]) => (
            <button
              key={key}
              className={`sc-preview-tab${selectedTemplate === key ? ' active' : ''}`}
              onClick={() => onSelectTemplate(key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="sc-preview-controls">
          <label className="planty-toggle" style={{ fontSize: 11 }}>
            <input type="checkbox" checked={autoRender} onChange={e => setAutoRender(e.target.checked)} />
            Auto-render
          </label>
          {!autoRender && (
            <button className="btn sm" onClick={() => setRenderTick(t => t + 1)} disabled={rendering}>
              {rendering ? 'Rendering…' : '▶ Render now'}
            </button>
          )}
        </div>
      </div>
      <div className="sc-preview-canvas">
        {rendering && <div className="sc-preview-loading">Rendering…</div>}
        {!rendering && error && <div className="sc-preview-error">{error}</div>}
        {!rendering && !error && svg && (
          <div className="sc-preview-svg" dangerouslySetInnerHTML={{ __html: svg }} />
        )}
        {!rendering && !error && !svg && (
          <div className="sc-preview-empty">
            {autoRender ? 'Adjust settings to see the preview.' : 'Click "Render now" to preview.'}
          </div>
        )}
      </div>
    </div>
  );
}
