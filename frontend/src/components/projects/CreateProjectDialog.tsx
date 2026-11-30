import { useEffect, useRef, useState } from 'react';

interface Props {
  onClose: () => void;
  /** Rejects with a message that is shown inline; resolves after the project exists. */
  onCreate: (name: string) => Promise<void>;
}

/** Single-input dialog used by the switcher footer and the projects overview. */
export function CreateProjectDialog({ onClose, onCreate }: Props) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const trimmed = name.trim();

  async function submit() {
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      await onCreate(trimmed);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the project');
      setBusy(false);
    }
  }

  return (
    <div
      className="scrim"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="create-project-title">
        <div className="modal-hdr">
          <span className="ttl" id="create-project-title">New project</span>
        </div>
        <div className="dialog-input-area">
          <label className="dialog-label" htmlFor="create-project-name">Project name</label>
          <input
            id="create-project-name"
            ref={inputRef}
            className="dialog-input"
            value={name}
            placeholder="Project name"
            disabled={busy}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          />
          {error && <div className="dialog-error" role="alert">{error}</div>}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={submit} disabled={!trimmed || busy}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
}
