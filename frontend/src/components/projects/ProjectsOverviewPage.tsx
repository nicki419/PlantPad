import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../types';
import { Icon } from '../Icon';
import { MemberModal } from '../MemberModal';
import { EmptyState } from './EmptyState';
import { ProjectCard } from './ProjectCard';
import { ProjectRow } from './ProjectRow';
import type { ProjectMenuAction } from './ProjectCardMenu';
import { ProjectDialog } from './ProjectDialog';
import { ProjectsSkeleton } from './ProjectsSkeleton';

export type ProjectsStatus = 'loading' | 'ready' | 'error';

type ViewMode = 'grid' | 'list';
type FilterMode = 'all' | 'mine' | 'shared' | 'archived';
type SortMode = 'edited' | 'name';

type DialogState =
  | { kind: 'create' }
  | { kind: 'rename'; project: Project }
  | { kind: 'delete'; project: Project }
  | { kind: 'members'; project: Project }
  | null;

const VIEW_KEY = 'plantpad_projects_view';
/** Cheap DOM guard: render at most this many at once, offer "Show all" beyond it. */
const RENDER_GUARD = 100;

interface Props {
  projects: Project[];
  status: ProjectsStatus;
  error: string | null;
  /** Page-level notice, e.g. "Project not found or you no longer have access". */
  notice?: string | null;
  onRetry: () => void;
  onOpen: (id: number) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: number, name: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onArchive: (id: number, archived: boolean) => Promise<void>;
}

function loadView(): ViewMode {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

/**
 * Projects overview: the PlantPad landing page. Lists every project with a
 * per-project menu (open / rename / members / archive / delete), client-side
 * search + filter + sort, and explicit loading / empty / no-results / error states.
 */
export function ProjectsOverviewPage({
  projects, status, error, notice, onRetry, onOpen, onCreate, onRename, onDelete, onArchive,
}: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sort, setSort] = useState<SortMode>('edited');
  const [view, setView] = useState<ViewMode>(loadView);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    try { window.localStorage.setItem(VIEW_KEY, view); } catch { /* private mode */ }
  }, [view]);

  useEffect(() => {
    setShowAll(false);
  }, [filter, query, sort]);

  // Capability detection: newer backends expose these fields, older ones don't.
  const archiveSupported = useMemo(
    () => projects.some(p => 'archived_at' in p),
    [projects],
  );
  const timestampsSupported = useMemo(
    () => projects.some(p => 'updated_at' in p || 'created_at' in p),
    [projects],
  );

  const scoped = useMemo(() => {
    return projects.filter(p => {
      if (filter === 'archived') return !!p.archived_at;
      if (p.archived_at) return false;
      if (filter === 'mine') return p.role === 'owner';
      if (filter === 'shared') return p.role !== 'owner';
      return true;
    });
  }, [projects, filter]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return scoped;
    return scoped.filter(p => p.name.toLowerCase().includes(needle));
  }, [scoped, query]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    if (sort === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      return list;
    }
    list.sort((a, b) => {
      const aKey = a.updated_at ?? a.created_at ?? '';
      const bKey = b.updated_at ?? b.created_at ?? '';
      if (aKey !== bKey) return String(bKey).localeCompare(String(aKey));
      return b.id - a.id;
    });
    return list;
  }, [filtered, sort]);

  const visible = showAll ? sorted : sorted.slice(0, RENDER_GUARD);
  const trimmedQuery = query.trim();
  const plural = (n: number) => `${n} project${n === 1 ? '' : 's'}`;
  const countLabel = filter === 'archived'
    ? `${sorted.length} archived`
    : trimmedQuery ? `${sorted.length} of ${plural(scoped.length)}` : plural(sorted.length);

  function clearFilters() {
    setQuery('');
    setFilter('all');
  }

  function openCreateDialog() {
    setDialog({ kind: 'create' });
  }

  function renderFilteredEmptyState() {
    const showAllAction = { label: 'Show all projects', onClick: clearFilters };
    if (!trimmedQuery && filter === 'shared') {
      return (
        <EmptyState
          icon="users"
          title="No projects shared with you"
          description="Projects other people share with you will appear here."
          action={showAllAction}
        />
      );
    }
    if (!trimmedQuery && filter === 'mine') {
      return (
        <EmptyState
          icon="folder"
          title="You have no projects yet"
          description="Create one to get started."
          action={{ label: '+ Create a project', onClick: openCreateDialog }}
        />
      );
    }
    if (!trimmedQuery && filter === 'archived') {
      return (
        <EmptyState
          icon="archive"
          title="No archived projects"
          description="Projects you archive appear here and can be restored."
          action={showAllAction}
        />
      );
    }
    return (
      <EmptyState
        icon="search"
        title={trimmedQuery ? `No projects match “${trimmedQuery}”` : 'No projects match'}
        description="Try a different search, or show all projects."
        action={showAllAction}
      />
    );
  }

  function handleMenuAction(project: Project, action: ProjectMenuAction) {
    setMenuFor(null);
    setActionError(null);
    switch (action) {
      case 'open':
        onOpen(project.id);
        break;
      case 'rename':
        setDialog({ kind: 'rename', project });
        break;
      case 'members':
        setDialog({ kind: 'members', project });
        break;
      case 'delete':
        setDialog({ kind: 'delete', project });
        break;
      case 'archive':
      case 'unarchive':
        onArchive(project.id, action === 'archive').catch(e => {
          setActionError(e instanceof Error ? e.message : 'Could not update the project.');
        });
        break;
    }
  }

  const loading = status === 'loading' && projects.length === 0;
  const blocked = status === 'error' && projects.length === 0;

  return (
    <div className="projects-page">
      <div className="projects-page-inner">
        {notice && <div className="projects-banner notice" role="status">{notice}</div>}
        {status === 'error' && projects.length > 0 && (
          <div className="projects-banner error" role="alert">
            <span>Couldn&apos;t refresh your projects{error ? ` — ${error}` : ''}.</span>
            <button className="btn sm" onClick={onRetry}>Retry</button>
          </div>
        )}
        {actionError && (
          <div className="projects-banner error" role="alert">
            <span>{actionError}</span>
            <button className="btn sm" onClick={() => setActionError(null)}>Dismiss</button>
          </div>
        )}

        <div className="projects-head">
          <div className="projects-head-text">
            <h1>Projects</h1>
            <span className="projects-count">{loading ? 'Loading…' : countLabel}</span>
          </div>
          <button className="btn primary" onClick={openCreateDialog}>
            <Icon name="plus" size={13} /> New project
          </button>
        </div>

        <div className="projects-toolbar">
          <label className="projects-search">
            <Icon name="search" size={13} />
            <input
              value={query}
              placeholder="Search projects…"
              aria-label="Search projects"
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}
            />
            {query && (
              <button className="projects-search-clear" title="Clear search" onClick={() => setQuery('')}>
                <Icon name="x" size={11} />
              </button>
            )}
          </label>
          <select
            className="projects-select"
            value={filter}
            aria-label="Filter projects"
            onChange={e => setFilter(e.target.value as FilterMode)}
          >
            <option value="all">All</option>
            <option value="mine">Yours</option>
            <option value="shared">Shared with you</option>
            {archiveSupported && <option value="archived">Archived</option>}
          </select>
          <select
            className="projects-select"
            value={sort}
            aria-label="Sort projects"
            onChange={e => setSort(e.target.value as SortMode)}
          >
            <option value="edited">{status === 'ready' && !timestampsSupported ? 'Newest first' : 'Last edited'}</option>
            <option value="name">Name (A–Z)</option>
          </select>
          <div className="projects-view-toggle" role="group" aria-label="Layout">
            <button
              className={view === 'grid' ? 'active' : ''}
              aria-pressed={view === 'grid'}
              title="Grid view"
              onClick={() => setView('grid')}
            >
              <Icon name="grid" size={13} />
            </button>
            <button
              className={view === 'list' ? 'active' : ''}
              aria-pressed={view === 'list'}
              title="List view"
              onClick={() => setView('list')}
            >
              <Icon name="list" size={13} />
            </button>
          </div>
        </div>

        <div className="projects-results">
          {loading && <ProjectsSkeleton view={view} />}

          {!loading && blocked && (
            <EmptyState
              tone="error"
              icon="fileText"
              title="Couldn't load your projects"
              description={error ?? 'The server did not answer. Check that PlantPad is running, then retry.'}
              action={{ label: 'Retry', onClick: onRetry }}
            />
          )}

          {!loading && !blocked && projects.length === 0 && (
            <EmptyState
              icon="folder"
              title="No projects yet"
              description="A project holds your diagrams. Create one to get started."
              action={{ label: '+ Create a project', onClick: openCreateDialog }}
            />
          )}

          {!loading && !blocked && projects.length > 0 && visible.length === 0 && renderFilteredEmptyState()}

          {!loading && !blocked && visible.length > 0 && view === 'grid' && (
            <div className="projects-grid">
              {visible.map(project => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  menuOpen={menuFor === project.id}
                  archiveSupported={archiveSupported}
                  onOpen={onOpen}
                  onToggleMenu={setMenuFor}
                  onMenuAction={handleMenuAction}
                />
              ))}
            </div>
          )}

          {!loading && !blocked && visible.length > 0 && view === 'list' && (
            <div className="projects-list">
              <div className="project-row project-row-header" aria-hidden="true">
                <span className="project-row-name">Name</span>
                <span className="project-row-role">Role</span>
                <span className="project-row-files">Files</span>
                <span className="project-row-edited">Last edited</span>
                <span className="project-kebab-spacer" />
              </div>
              {visible.map(project => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  menuOpen={menuFor === project.id}
                  archiveSupported={archiveSupported}
                  onOpen={onOpen}
                  onToggleMenu={setMenuFor}
                  onMenuAction={handleMenuAction}
                />
              ))}
            </div>
          )}

          {!loading && sorted.length > RENDER_GUARD && !showAll && (
            <div className="projects-showall">
              <button className="btn" onClick={() => setShowAll(true)}>
                Show all {sorted.length} projects
              </button>
            </div>
          )}
        </div>
      </div>

      {dialog?.kind === 'create' && (
        <ProjectDialog
          title="New project"
          label="Project name"
          placeholder="e.g. Architecture diagrams"
          confirmLabel="Create"
          onSubmit={async name => {
            await onCreate(name);
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'rename' && (
        <ProjectDialog
          title="Rename project"
          label="Project name"
          defaultValue={dialog.project.name}
          confirmLabel="Save"
          onSubmit={async name => {
            await onRename(dialog.project.id, name);
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'delete' && (
        <ProjectDialog
          title="Delete project"
          message={`Delete “${dialog.project.name}” and all of its files? This cannot be undone.`}
          confirmLabel="Delete project"
          danger
          onSubmit={async () => {
            await onDelete(dialog.project.id);
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'members' && (
        <MemberModal project={dialog.project} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
