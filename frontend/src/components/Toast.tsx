import { useEffect } from 'react';
import { Icon } from './Icon';

export interface Notice {
  id: number;
  message: string;
}

const DISMISS_MS = 6000;

/** Transient notice anchored above the status bar; used to surface download failures. */
export function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice.id, onDismiss]);

  return (
    <div className="toast" role="alert" aria-live="assertive">
      <Icon name="x" size={13} />
      <span className="toast-message">{notice.message}</span>
      <button className="toast-close" title="Dismiss" aria-label="Dismiss notification" onClick={onDismiss}>
        <Icon name="x" size={11} />
      </button>
    </div>
  );
}
