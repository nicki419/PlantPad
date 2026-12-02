import { useEffect, useMemo, useState } from 'react';
import { renderSvg, type StyleClass } from '../api/client';
import { buildClassPreviewSource } from '../lib/styleClassPreview';
import { PREVIEW_TEMPLATES } from '../lib/styleProperties';

interface PreviewRequest {
  source?: string;
  styleSource: string;
  classes?: StyleClass[];
}

interface Props {
  styleSource: string;
  classes?: StyleClass[];
  selectedTemplate: string;
  onSelectTemplate: (key: string) => void;
}

export function StylePreviewPane({ styleSource, classes, selectedTemplate, onSelectTemplate }: Props) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [rendering, setRendering] = useState(false);
  const [autoRender, setAutoRender] = useState(true);
  const [showClassSample, setShowClassSample] = useState(false);
  const [manualRequest, setManualRequest] = useState<PreviewRequest | null>(null);

  // Keep the normal tab selected even if classes are later added again.
  if (showClassSample && !classes?.length) setShowClassSample(false);
  const showingClasses = showClassSample && !!classes?.length;
  const source = showingClasses ? buildClassPreviewSource(classes) : PREVIEW_TEMPLATES[selectedTemplate]?.source;
  const currentRequest = useMemo(() => ({ source, styleSource, classes }), [source, styleSource, classes]);
  const request = autoRender ? currentRequest : manualRequest;

  useEffect(() => {
    if (!request?.source) return;
    const { source, styleSource, classes } = request;
    let cancelled = false;
    setRendering(true);
    setError('');
    setWarnings([]);
    const timer = setTimeout(() => {
      renderSvg(source, 'preview.puml', styleSource || undefined, undefined, classes?.length ? classes : undefined)
        .then(result => {
          if (cancelled) return;
          setWarnings(result.warnings ?? []);
          if (result.ok && result.svg) setSvg(result.svg);
          else { setSvg(''); setError(result.error ?? 'Render failed'); }
        })
        .catch(() => { if (!cancelled) { setSvg(''); setError('Render unavailable'); } })
        .finally(() => { if (!cancelled) setRendering(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [request]);

  return (
    <div className="sc-preview-pane">
      <div className="sc-preview-toolbar">
        <div className="sc-preview-tabs">
          {Object.entries(PREVIEW_TEMPLATES).map(([key, t]) => (
            <button
              key={key}
              className={`sc-preview-tab${!showingClasses && selectedTemplate === key ? ' active' : ''}`}
              onClick={() => { setShowClassSample(false); onSelectTemplate(key); }}
            >
              {t.label}
            </button>
          ))}
          {!!classes?.length && (
            <button className={`sc-preview-tab${showingClasses ? ' active' : ''}`} onClick={() => setShowClassSample(true)}>
              Classes
            </button>
          )}
        </div>
        <div className="sc-preview-controls">
          <label className="inline-check" style={{ fontSize: 11 }}>
            <input type="checkbox" checked={autoRender} onChange={e => {
              setAutoRender(e.target.checked);
              setManualRequest(null);
              setRendering(false);
            }} />
            Auto-render
          </label>
          {!autoRender && (
            <button className="btn sm" onClick={() => setManualRequest({ ...currentRequest })} disabled={rendering}>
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
      {!!warnings.length && <ul className="sc-class-warnings">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
    </div>
  );
}
