import { useEffect, useState } from 'react';

interface Props {
  token: string;
}

/**
 * Public embed view: no header, no sidebar, no auth. The token is the only
 * capability — the backend refuses to serve password-protected shares from
 * here because a password the embedder has to ship would be no protection.
 *
 * Layout: full-bleed SVG, with a thin file picker strip at the top when the
 * shared project has more than one diagram. The URL hash (`#file=path.puml`)
 * controls the selection so deep links work and the picker stays in sync
 * with the address bar.
 */
export function EmbedPage({ token }: Props) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => {
    const h = window.location.hash.replace(/^#/, '');
    const m = h.match(/(?:^|&)file=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  });

  useEffect(() => {
    fetch(`/api/projects/embed/${encodeURIComponent(token)}/files`)
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? `HTTP ${r.status}`);
        return r.json();
      })
      .then((d: { files: string[] }) => {
        setFiles(d.files);
        if (!selected && d.files.length > 0) setSelected(d.files[0]);
      })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed to load embed'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    // Keep the hash in sync so the user can copy a deep link.
    if (selected) {
      const next = `#file=${encodeURIComponent(selected)}`;
      if (window.location.hash !== next) window.history.replaceState({}, '', next);
    }
  }, [selected]);

  const svgUrl = selected
    ? `/api/projects/embed/${encodeURIComponent(token)}/render?file=${encodeURIComponent(selected)}`
    : `/api/projects/embed/${encodeURIComponent(token)}/render`;

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui', color: '#900' }}>
        Embed unavailable: {error}
      </div>
    );
  }

  return (
    <div className="embed-page">
      {files && files.length > 1 && (
        <div className="embed-picker">
          <label>
            Diagram&nbsp;
            <select value={selected ?? ''} onChange={e => setSelected(e.target.value)}>
              {files.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="embed-canvas">
        {/* Use <object> so the SVG remains zoomable / accessible. Fall back
            to a plain <img> if the browser can't display it inline. */}
        <object data={svgUrl} type="image/svg+xml" aria-label="Shared PlantPad diagram">
          <img src={svgUrl} alt="Shared PlantPad diagram" />
        </object>
      </div>
    </div>
  );
}
