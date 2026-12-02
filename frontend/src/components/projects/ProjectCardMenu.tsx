import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Project } from '../../types';
import { isOwner } from './format';

export type ProjectMenuAction = 'open' | 'rename' | 'members' | 'archive' | 'unarchive' | 'delete';

interface Props {
  project: Project;
  archiveSupported: boolean;
  onAction: (action: ProjectMenuAction) => void;
  onClose: () => void;
  /** Positioning variant: inside a card (default) or inside a list row. */
  variant?: 'card' | 'row';
}

/**
 * The only place a project mutates from the overview page. Owner-only items are
 * hidden for shared projects; Archive only appears when the backend supports it.
 */
export function ProjectCardMenu({ project, archiveSupported, onAction, onClose, variant = 'card' }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [opensUp, setOpensUp] = useState(false);
  const owner = isOwner(project);

  useLayoutEffect(() => {
    const el = menuRef.current;
    const trigger = el?.parentElement?.querySelector('.project-kebab');
    if (!el || !trigger) return;

    const { top, bottom } = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - bottom;
    setOpensUp(spaceBelow < el.offsetHeight + 12 && top > spaceBelow);
  }, []);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      // The trigger button toggles the menu itself; don't close on its own mousedown.
      if (target?.closest('.project-kebab')) return;
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);

  const items: { action: ProjectMenuAction; label: string; danger?: boolean }[] = [
    { action: 'open', label: 'Open' },
    ...(owner ? [
      { action: 'rename' as const, label: 'Rename…' },
      { action: 'members' as const, label: 'Manage members…' },
    ] : []),
    ...(owner && archiveSupported ? [
      project.archived_at
        ? { action: 'unarchive' as const, label: 'Restore to projects' }
        : { action: 'archive' as const, label: 'Archive' },
    ] : []),
    ...(owner ? [{ action: 'delete' as const, label: 'Delete…', danger: true }] : []),
  ];

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown'
      ? (index + 1) % buttons.length
      : (index - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return (
    <div
      ref={menuRef}
      className={`project-menu project-menu-${variant}${opensUp ? ' up' : ''}`}
      role="menu"
      aria-label={`Actions for ${project.name}`}
      onKeyDown={handleKeyDown}
    >
      {items.map(item => (
        <button
          key={item.action}
          role="menuitem"
          className={`project-menu-item${item.danger ? ' danger' : ''}`}
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            onAction(item.action);
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
