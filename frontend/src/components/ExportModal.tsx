import { useState } from 'react';
import type { ExportFormat, ExportOptions } from '../api/client';

const FORMATS: Array<{ format: ExportFormat; badge: string; label: string; detail: string }> = [
  { format: 'svg', badge: 'SVG', label: 'SVG image', detail: 'Scalable vector diagram' },
  { format: 'png', badge: 'PNG', label: 'PNG image', detail: 'Raster image with 1x, 2x, or 4x scale' },
  { format: 'pdf', badge: 'PDF', label: 'PDF document', detail: 'Print-ready vector export' },
  { format: 'tex', badge: 'TEX', label: 'TikZ/LaTeX (.tex)', detail: 'LaTeX/TikZ workflow output' },
];

interface ExportModalProps {
  onClose: () => void;
  onExport: (format: ExportFormat, options?: ExportOptions) => Promise<void>;
  /** Render every diagram in the active project and download as one .zip. */
  onExportAll?: (format: ExportFormat) => Promise<void>;
  exporting: ExportFormat | null;
}

export function ExportModal({ onClose, onExport, onExportAll, exporting }: ExportModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('svg');
  const [pngScale, setPngScale] = useState<1 | 2 | 4>(2);
  const [transparent, setTransparent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = FORMATS.find(item => item.format === selectedFormat) ?? FORMATS[0];
  const isExporting = exporting !== null;
  // .tex is plain text — transparency has no meaning there.
  const supportsTransparent = selectedFormat !== 'tex';

  const handleExport = async () => {
    setError(null);
    const options: ExportOptions = {
      ...(selectedFormat === 'png' ? { scale: pngScale } : {}),
      ...(supportsTransparent && transparent ? { transparent: true } : {}),
    };
    try {
      await onExport(selectedFormat, options);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Export failed');
    }
  };

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal export-studio" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Export Studio <span className="sub">download real PlantUML output</span></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="export-studio-grid">
          <div className="export-grid format-grid" role="listbox" aria-label="Export format">
            {FORMATS.map(item => (
              <button
                key={item.format}
                className={`export-fmt ${selectedFormat === item.format ? 'active' : ''}`}
                onClick={() => { setSelectedFormat(item.format); setError(null); }}
                disabled={isExporting}
              >
                <span className="badge">{item.badge}</span>
                <span><strong>{item.label}</strong><small>{item.detail}</small></span>
              </button>
            ))}
          </div>
          <aside className="export-options" aria-label="Export options">
            <div>
              <strong>{selected.label}</strong>
              <small>{selected.detail}</small>
            </div>
            {selectedFormat === 'png' && (
              <label className="field-label">PNG scale
                <select value={pngScale} onChange={event => setPngScale(Number(event.target.value) as 1 | 2 | 4)} disabled={isExporting}>
                  <option value={1}>1x — compact</option>
                  <option value={2}>2x — recommended</option>
                  <option value={4}>4x — high resolution</option>
                </select>
              </label>
            )}
            {supportsTransparent && (
              <label className="field-toggle" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={transparent}
                  onChange={e => setTransparent(e.target.checked)}
                  disabled={isExporting}
                />
                Transparent background
                <small style={{ marginLeft: 6, color: 'var(--text-3)' }}>
                  (useful for slide decks / dark documents)
                </small>
              </label>
            )}
            {selectedFormat === 'tex' && (
              <p className="export-note">No additional options for this format yet.</p>
            )}
            <div className="export-note">
              SVG and PDF remain vector output. PNG is rasterized from SVG through the backend so scale changes the exported pixels.
            </div>
            {error && <div className="export-error" role="alert">{error}</div>}
          </aside>
        </div>
        <div className="modal-foot">
          <button className="btn solid" onClick={onClose} disabled={isExporting}>Close</button>
          {onExportAll && (
            <button
              className="btn"
              onClick={async () => {
                setError(null);
                try { await onExportAll(selectedFormat); }
                catch (e) { setError(e instanceof Error ? e.message : 'Batch export failed'); }
              }}
              disabled={isExporting}
              title="Render every diagram in this project and download them as one .zip"
            >
              Export all as {selected.badge} (.zip)
            </button>
          )}
          <button className="btn primary" onClick={handleExport} disabled={isExporting}>
            {isExporting ? `Exporting ${exporting?.toUpperCase()}…` : `Export ${selected.badge}`}
          </button>
        </div>
      </div>
    </div>
  );
}
