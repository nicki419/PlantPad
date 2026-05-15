import { useEffect, useRef } from 'react';
import type { DialogProps } from '../types';

export function Dialog({ title, message, input, confirmLabel = 'OK', confirmDanger = false, onConfirm, onCancel }: DialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !input) { onConfirm(); return; }
    if (e.key === 'Escape') { onCancel(); }
  };

  return (
    <div className="scrim" onKeyDown={handleKeyDown} tabIndex={-1}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="modal-hdr">
          <span className="ttl" id="dialog-title">{title}</span>
        </div>
        {message && <div className="dialog-body">{message}</div>}
        {input && (
          <div className="dialog-input-area">
            <label className="dialog-label">{input.label}</label>
            <input
              ref={inputRef}
              className="dialog-input"
              defaultValue={input.defaultValue ?? ''}
              placeholder={input.placeholder ?? ''}
              onKeyDown={e => { if (e.key === 'Enter') onConfirm(inputRef.current?.value); }}
            />
          </div>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button
            className={`btn primary${confirmDanger ? ' danger' : ''}`}
            onClick={() => onConfirm(inputRef.current?.value)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
