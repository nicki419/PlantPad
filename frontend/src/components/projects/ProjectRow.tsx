import type { Project } from '../../types';
import { projectPath } from '../../lib/router';
import { Icon } from '../Icon';
import { ProjectCardMenu, type ProjectMenuAction } from './ProjectCardMenu';
import { timeAgo } from './format';

interface Props {
  project: Project;
  menuOpen: boolean;
  archiveSupported: boolean;
  onOpen: (id: number) => void;
  onToggleMenu: (id: number | null) => void;
  onMenuAction: (project: Project, action: ProjectMenuAction) => void;
}

/** List-view variant of a project row. The whole row is clickable; the name is the anchor. */
export function ProjectRow({ project, menuOpen, archiveSupported, onOpen, onToggleMenu, onMenuAction }: Props) {
  const hasTimestamps = project.updated_at !== undefined || project.created_at !== undefined;

  return (
    <div className={`project-row${menuOpen ? ' menu-open' : ''}${project.archived_at ? ' archived' : ''}`}>
      <a
        className="project-row-name"
        href={projectPath(project.id)}
        title={project.name}
        onClick={e => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(project.id);
        }}
      >
        {project.name}
      </a>
      <span className="project-row-role">
        {project.role !== 'owner' && <span className="project-role-chip">shared · {project.role}</span>}
      </span>
      <span className="project-row-files">
        {typeof project.file_count === 'number' ? project.file_count : ''}
      </span>
      <span className="project-row-edited">
        {hasTimestamps ? (timeAgo(project.updated_at ?? project.created_at) ?? '') : ''}
      </span>
      <button
        className="project-kebab"
        aria-label={`Actions for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={e => {
          e.preventDefault();
          e.stopPropagation();
          onToggleMenu(menuOpen ? null : project.id);
        }}
      >
        <Icon name="more" size={16} />
      </button>
      {menuOpen && (
        <ProjectCardMenu
          project={project}
          variant="row"
          archiveSupported={archiveSupported}
          onAction={action => onMenuAction(project, action)}
          onClose={() => onToggleMenu(null)}
        />
      )}
      {project.archived_at && <span className="project-row-archived">archived</span>}
    </div>
  );
}
