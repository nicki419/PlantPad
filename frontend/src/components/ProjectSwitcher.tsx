import { useState } from 'react';
import type { Project } from '../types';
import { projectsApi } from '../api/client';
import { MemberModal } from './MemberModal';
import { Icon } from './Icon';

interface Props {
  activeProject: Project | null;
  projects: Project[];
  onSwitch: (project: Project) => void;
  onProjectsChange: (projects: Project[]) => void;
  onDownloadProject: (project: Project) => void;
  /** Project id whose download is in flight, if any. */
  downloadingProjectId: number | null;
}

export function ProjectSwitcher({ activeProject, projects, onSwitch, onProjectsChange, onDownloadProject, downloadingProjectId }: Props) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [managingProject, setManagingProject] = useState<Project | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');

  async function handleCreate() {
    if (!newName.trim()) return;
    try {
      const created = await projectsApi.create(newName.trim());
      const updated = await projectsApi.list();
      onProjectsChange(updated);
      const p = updated.find(x => x.id === created.id) ?? updated[updated.length - 1];
      onSwitch(p);
      setNewName('');
      setCreating(false);
      setPanelOpen(false);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Create failed');
    }
  }

  async function handleRename(id: number) {
    if (!renameValue.trim()) return;
    try {
      await projectsApi.rename(id, renameValue.trim());
      const updated = await projectsApi.list();
      onProjectsChange(updated);
      setRenamingId(null);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Rename failed');
    }
  }

  async function handleDelete(id: number) {
    if (!confirm('Delete this project and all its files? This cannot be undone.')) return;
    try {
      await projectsApi.remove(id);
      const updated = await projectsApi.list();
      onProjectsChange(updated);
      if (activeProject?.id === id && updated.length > 0) onSwitch(updated[0]);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <>
      <div className="project-switcher">
        <button className="project-chip" onClick={() => setPanelOpen(p => !p)}>
          <span className="project-chip-name">{activeProject?.name ?? 'No project'}</span>
          <span className="project-chip-caret">{panelOpen ? '▴' : '▾'}</span>
        </button>
        {panelOpen && (
          <div className="project-panel">
            <div className="project-panel-hdr">Projects</div>
            <div className="project-list">
              {projects.map(p => (
                <div key={p.id} className={`project-item${p.id === activeProject?.id ? ' active' : ''}`}>
                  {renamingId === p.id ? (
                    <input
                      className="project-rename-input"
                      value={renameValue}
                      onChange={e => setRenameValue(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleRename(p.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      autoFocus
                    />
                  ) : (
                    <button className="project-name-btn" onClick={() => { onSwitch(p); setPanelOpen(false); }}>
                      {p.name}
                    </button>
                  )}
                  <span className={`project-role-badge role-${p.role}`}>{p.role}</span>
                  {renamingId !== p.id && (
                    <span className="project-actions">
                      <button
                        title={`Download project ${p.name}`}
                        aria-label={`Download project ${p.name}`}
                        aria-busy={downloadingProjectId === p.id || undefined}
                        disabled={downloadingProjectId === p.id}
                        onClick={() => onDownloadProject(p)}
                      >
                        {downloadingProjectId === p.id
                          ? <span className="download-spinner" aria-hidden="true" />
                          : <Icon name="download" size={11} />}
                      </button>
                      {p.role === 'owner' && (
                        <>
                          <button className="project-owner-action" title="Rename" onClick={() => { setRenamingId(p.id); setRenameValue(p.name); }}>✎</button>
                          <button className="project-owner-action" title="Manage members" onClick={() => { setManagingProject(p); setPanelOpen(false); }}>👥</button>
                          <button className="project-owner-action danger" title="Delete" onClick={() => handleDelete(p.id)}>✕</button>
                        </>
                      )}
                    </span>
                  )}
                </div>
              ))}
              {projects.length === 0 && <div className="project-empty">No projects yet</div>}
            </div>
            {creating ? (
              <div className="project-new-form">
                <input
                  placeholder="Project name"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setCreating(false); }}
                  autoFocus
                />
                <button className="btn solid sm" onClick={handleCreate}>Create</button>
                <button className="btn sm" onClick={() => setCreating(false)}>Cancel</button>
              </div>
            ) : (
              <button className="btn sm project-new-btn" onClick={() => setCreating(true)}>+ New project</button>
            )}
          </div>
        )}
      </div>
      {managingProject && (
        <MemberModal project={managingProject} onClose={() => setManagingProject(null)} />
      )}
    </>
  );
}
