import { Icon } from '../Icon';

interface Props {
  icon?: string;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
  tone?: 'default' | 'error';
}

/** Shared centred block for the empty, no-results and blocking-error states. */
export function EmptyState({ icon = 'folder', title, description, action, secondaryAction, tone = 'default' }: Props) {
  return (
    <div className={`projects-empty${tone === 'error' ? ' error' : ''}`}>
      <div className="projects-empty-icon"><Icon name={icon} size={22} /></div>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {(action || secondaryAction) && (
        <div className="projects-empty-actions">
          {action && <button className="btn primary" onClick={action.onClick}>{action.label}</button>}
          {secondaryAction && <button className="btn" onClick={secondaryAction.onClick}>{secondaryAction.label}</button>}
        </div>
      )}
    </div>
  );
}
