import type { Project } from '../../types';
import { projectPath } from '../../lib/router';
import { Icon } from '../Icon';
import { ProjectCardMenu, type ProjectMenuAction } from './ProjectCardMenu';
import { projectMeta } from './format';

interface Props {
  project: Project;
  menuOpen: boolean;
  archiveSupported: boolean;
  onOpen: (id: number) => void;
  onToggleMenu: (id: number | null) => void;
  onMenuAction: (project: Project, action: ProjectMenuAction) => void;
}

export function ProjectCard({ project, menuOpen, archiveSupported, onOpen, onToggleMenu, onMenuAction }: Props) {
  const meta = projectMeta(project);

  function handleKeyDown(e: React.KeyboardEvent<HTMLAnchorElement>) {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      onToggleMenu(menuOpen ? null : project.id);
    }
  }

  return (
    <div className={`project-card${menuOpen ? ' menu-open' : ''}${project.archived_at ? ' archived' : ''}`}>
      <a
        className="project-card-link"
        href={projectPath(project.id)}
        title={project.name}
        onKeyDown={handleKeyDown}
        onClick={e => {
          // Let the browser handle modifier/middle clicks (open in new tab).
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(project.id);
        }}
      >
        <span className="project-card-name">{project.name}</span>
        <span className="project-card-foot">
          {meta && <span className="project-card-meta">{meta}</span>}
          {project.role !== 'owner' && <span className="project-card-role">shared · {project.role}</span>}
        </span>
      </a>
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
          archiveSupported={archiveSupported}
          onAction={action => onMenuAction(project, action)}
          onClose={() => onToggleMenu(null)}
        />
      )}
    </div>
  );
}
