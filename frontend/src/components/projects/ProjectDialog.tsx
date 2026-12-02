import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  message?: string;
  /** When set, an input is rendered and its value passed to onSubmit. */
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  danger?: boolean;
  onSubmit: (value: string) => Promise<void>;
  onCancel: () => void;
}

/**
 * Project create / rename / delete dialog. Like `Dialog`, but backs async work
 * with a busy state and inline error text instead of window.alert.
 */
export function ProjectDialog({
  title, message, label, defaultValue = '', placeholder = '', confirmLabel = 'OK', danger = false, onSubmit, onCancel,
}: Props) {
  const [value, setValue] = useState(defaultValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const trimmed = value.trim();
  const disabled = busy || (label !== undefined && trimmed.length === 0);

  async function submit() {
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(trimmed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="scrim"
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onCancel(); }}
      onKeyDown={e => {
        if (e.key === 'Escape' && !busy) onCancel();
      }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title">
        <div className="modal-hdr">
          <span className="ttl" id="project-dialog-title">{title}</span>
        </div>
        {message && <div className="dialog-body">{message}</div>}
        {label !== undefined && (
          <div className="dialog-input-area">
            <label className="dialog-label" htmlFor="project-dialog-input">{label}</label>
            <input
              id="project-dialog-input"
              ref={inputRef}
              className="dialog-input"
              value={value}
              placeholder={placeholder}
              onChange={e => setValue(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
            />
          </div>
        )}
        {error && <div className="project-dialog-error" role="alert">{error}</div>}
        <div className="modal-foot">
          <button className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button
            className={`btn primary${danger ? ' danger' : ''}`}
            onClick={submit}
            disabled={disabled}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
