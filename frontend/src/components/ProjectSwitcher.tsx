import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../types';
import { Icon } from './Icon';
import { CreateProjectDialog } from './projects/CreateProjectDialog';

/** Show the filter input as soon as the list stops being scannable at a glance. */
const FILTER_THRESHOLD = 8;

interface Props {
  activeProject: Project | null;
  projects: Project[];
  /** Select a different project (navigation only — no project mutation happens here). */
  onSwitch: (project: Project) => void;
  /** Opens the create dialog; the promise rejects with a message to show inline. */
  onCreateProject?: (name: string) => Promise<void>;
  /** Navigates to the projects overview; hidden until the overview route exists. */
  onOpenProjects?: () => void;
}

/**
 * Navigation-only project switcher.
 *
 * Rows show a project name and nothing else (plus a muted role suffix for shared
 * projects). Rename / members / archive / delete live in project settings and on the
 * overview page — never here, so names always have the whole panel width.
 */
export function ProjectSwitcher({ activeProject, projects, onSwitch, onCreateProject, onOpenProjects }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const hasFilter = projects.length > FILTER_THRESHOLD;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? projects.filter(p => p.name.toLowerCase().includes(q)) : projects;
  }, [projects, query]);

  function close() {
    setOpen(false);
    setQuery('');
    chipRef.current?.focus();
  }

  function openPanel() {
    setOpen(true);
  }

  // Reset the filter whenever the panel closes.
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  // Click outside closes the panel.
  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  // Focus the filter (long lists) or the active row (short lists) after opening.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (hasFilter) searchRef.current?.focus();
      else listRef.current?.querySelector<HTMLElement>('.project-switcher-item.active')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, hasFilter]);

  function handlePanelKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.project-switcher-item') ?? []);
    if (items.length === 0) return;
    e.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown'
      ? (current + 1) % items.length
      : (current <= 0 ? items.length - 1 : current - 1);
    items[next]?.focus();
  }

  function selectProject(e: React.MouseEvent<HTMLAnchorElement>, project: Project) {
    // Let modifier / middle clicks open the project in a new tab.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (project.id === activeProject?.id) {
      close();
      return;
    }
    setOpen(false);
    setQuery('');
    onSwitch(project);
    chipRef.current?.focus();
  }

  return (
    <>
      <div className="project-switcher" ref={rootRef}>
        {onOpenProjects && (
          <a
            className="project-all-link"
            href="/projects"
            onClick={e => { e.preventDefault(); setOpen(false); onOpenProjects(); }}
          >
            ← All projects
          </a>
        )}
        <button
          ref={chipRef}
          type="button"
          className="project-chip"
          aria-haspopup="dialog"
          aria-expanded={open}
          title={activeProject?.name ?? 'Select a project'}
          onClick={() => (open ? close() : openPanel())}
        >
          <span className="project-chip-name">
            {activeProject?.name ?? (projects.length > 0 ? 'Select a project' : 'No project')}
          </span>
          <span className="project-chip-caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>

        {open && (
          <div
            className="project-switcher-panel"
            role="dialog"
            aria-label="Switch project"
            onKeyDown={handlePanelKeyDown}
          >
            {hasFilter ? (
              <label className="project-switcher-search">
                <Icon name="search" size={12} />
                <input
                  ref={searchRef}
                  value={query}
                  placeholder="Filter projects…"
                  aria-label="Filter projects"
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key !== 'Escape') return;
                    if (query) { e.stopPropagation(); setQuery(''); }
                    else close();
                  }}
                />
              </label>
            ) : (
              <div className="project-switcher-hdr">Projects</div>
            )}

            <div className="project-switcher-list" ref={listRef} role="listbox" aria-label="Projects">
              {filtered.map(p => {
                const isActive = p.id === activeProject?.id;
                return (
                  <a
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className={`project-switcher-item${isActive ? ' active' : ''}`}
                    title={p.name}
                    role="option"
                    aria-selected={isActive}
                    onClick={e => selectProject(e, p)}
                  >
                    <span className="project-switcher-check" aria-hidden="true">{isActive ? '✓' : ''}</span>
                    <span className="project-switcher-name">{p.name}</span>
                    {p.role !== 'owner' && <span className="project-switcher-role">{p.role}</span>}
                  </a>
                );
              })}

              {filtered.length === 0 && projects.length > 0 && (
                <div className="project-switcher-empty">No projects match “{query.trim()}”.</div>
              )}

              {projects.length === 0 && (
                <div className="project-switcher-empty">
                  <span>No projects yet</span>
                  {onCreateProject && (
                    <button
                      type="button"
                      className="project-switcher-empty-action"
                      onClick={() => { setOpen(false); setShowCreate(true); }}
                    >
                      Create a project
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="project-switcher-footer">
              {onCreateProject && (
                <button
                  type="button"
                  className="project-switcher-action"
                  onClick={() => { setOpen(false); setShowCreate(true); }}
                >
                  <Icon name="plus" size={12} /> New project
                </button>
              )}
              {onOpenProjects && (
                <button
                  type="button"
                  className="project-switcher-action"
                  onClick={() => { setOpen(false); onOpenProjects(); }}
                >
                  All projects <span className="project-switcher-arrow" aria-hidden="true">→</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {showCreate && onCreateProject && (
        <CreateProjectDialog
          onClose={() => setShowCreate(false)}
          onCreate={onCreateProject}
        />
      )}
    </>
  );
}
