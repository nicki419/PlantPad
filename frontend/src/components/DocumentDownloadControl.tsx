import { useEffect, useId, useRef, useState } from 'react';
import { EXPORT_FORMATS, exportDocument, saveBlob, type ExportFormatId } from '../lib/documentExport';
import { Icon } from './Icon';

interface DocumentDownloadControlProps {
  source: string;
  title?: string | null;
  filename?: string | null;
  className?: string;
}

export function DocumentDownloadControl({ source, title, filename, className }: DocumentDownloadControlProps) {
  const id = useId();
  const [format, setFormat] = useState<ExportFormatId>('pdf');
  const [pending, setPending] = useState<ExportFormatId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function download() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(format);
    setError(null);
    try {
      const result = await exportDocument({ source, title, filename }, format);
      saveBlob(result.content, result.filename);
    } catch (failure) {
      if (alive.current) setError(`Export failed: ${failure instanceof Error ? failure.message : 'unknown error'}`);
    } finally {
      inFlight.current = false;
      if (alive.current) setPending(null);
    }
  }

  const pendingFormat = EXPORT_FORMATS.find(({ id }) => id === pending);
  return (
    <div className={className ? `doc-download ${className}` : 'doc-download'} role="group" aria-label="Download document">
      <label htmlFor={id}>Format</label>
      <select id={id} value={format} disabled={pending !== null} onChange={(event) => setFormat(event.target.value as ExportFormatId)}>
        {EXPORT_FORMATS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
      <button type="button" className="btn sm doc-download-btn" onClick={download} disabled={pending !== null} aria-busy={pending !== null || undefined}>
        {pendingFormat ? <>
          <span className="download-spinner" aria-hidden="true" />
          Exporting {pendingFormat.label}…
        </> : <>
          <Icon name="download" size={12} />
          Download
        </>}
      </button>
      {error && <span className="doc-download-error" role="alert">{error}</span>}
    </div>
  );
}
