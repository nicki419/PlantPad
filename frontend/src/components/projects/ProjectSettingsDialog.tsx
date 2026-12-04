import { useEffect, useRef, useState } from 'react';
import type { Project } from '../../types';
import { fetchPlantumlVersions, fetchProjectSettings, updateProjectSettings, type PlantumlVersion, type ProjectSettings } from '../../api/client';
import { ProjectPlantumlVersionField } from './ProjectPlantumlVersionField';
import { MemberModal } from '../MemberModal';

interface Props {
  project: Project;
  onClose: () => void;
  onRename: (project: Project, name: string) => Promise<void>;
  onDelete: (project: Project) => Promise<void>;
  archiveSupported?: boolean;
  onArchive?: (project: Project, archived: boolean) => Promise<void>;
  onProjectSettingsChange?: () => void;
}

/**
 * Project settings opened from Edit → Project settings.
 *
 * Per-project management lives here (or on the overview card menu) instead of in the
 * switcher, so the switcher stays a navigation control.
 */
export function ProjectSettingsDialog({
  project, onClose, onRename, onDelete, archiveSupported, onArchive, onProjectSettingsChange,
}: Props) {
  const projectId = project.id;
  const [versions, setVersions] = useState<PlantumlVersion[]>([]);
  const [projectSettings, setProjectSettings] = useState<ProjectSettings | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [savingVersion, setSavingVersion] = useState(false);
  const versionVisitRef = useRef<object | null>(null);
  const [name, setName] = useState(project.name);
  const [error, setError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const isOwner = project.role === 'owner';
  const isArchived = !!project.archived_at;
  const busy = savingName || deleting || archiving;
  const trimmed = name.trim();
  const nameChanged = trimmed !== '' && trimmed !== project.name;

  useEffect(() => {
    setName(project.name);
    setError('');
    setConfirmDelete(false);
  }, [project.id, project.name]);

  useEffect(() => {
    if (!isOwner) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [isOwner]);

  useEffect(() => {
    const visit = {};
    versionVisitRef.current = visit;
    setVersions([]);
    setProjectSettings(null);
    setLoadingVersions(true);
    setSavingVersion(false);
    setVersionError(null);
    Promise.all([fetchPlantumlVersions(projectId), fetchProjectSettings(projectId)])
      .then(([response, settings]) => {
        if (versionVisitRef.current !== visit) return;
        setVersions(response.items);
        setProjectSettings(settings);
      })
      .catch(caught => {
        if (versionVisitRef.current === visit) {
          setVersionError(caught instanceof Error ? caught.message : 'Could not load PlantUML versions');
        }
      })
      .finally(() => { if (versionVisitRef.current === visit) setLoadingVersions(false); });
    return () => { versionVisitRef.current = null; };
  }, [projectId]);

  async function handleVersionChange(slug: string | null) {
    const visit = versionVisitRef.current;
    if (!isOwner || !visit || !projectSettings || loadingVersions || savingVersion) return;
    setSavingVersion(true);
    setVersionError(null);
    try {
      const updated = await updateProjectSettings(projectId, slug);
      if (versionVisitRef.current === visit) setProjectSettings(updated);
      onProjectSettingsChange?.();
    } catch (caught) {
      if (versionVisitRef.current === visit) {
        setVersionError(caught instanceof Error ? caught.message : 'Could not save the PlantUML version');
      }
    } finally {
      if (versionVisitRef.current === visit) setSavingVersion(false);
    }
  }

  async function handleRename() {
    if (!nameChanged || busy) return;
    setSavingName(true);
    setError('');
    try {
      await onRename(project, trimmed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not rename the project');
    } finally {
      setSavingName(false);
    }
  }

  async function handleArchive() {
    if (!isOwner || !archiveSupported || !onArchive || busy) return;
    setArchiving(true);
    setError('');
    try {
      await onArchive(project, !isArchived);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not ${isArchived ? 'restore' : 'archive'} the project`);
    } finally {
      setArchiving(false);
    }
  }

  async function handleDelete() {
    if (busy) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete(project);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the project');
      setDeleting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
        onKeyDown={e => { if (e.key === 'Escape' && !confirmDelete) onClose(); }}
      >
        <div className="modal project-settings" role="dialog" aria-modal="true" aria-labelledby="project-settings-title">
          <div className="modal-hdr">
            <span className="ttl" id="project-settings-title">Project settings</span>
            <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
          </div>

          <div className="project-settings-body">
            <div className="project-settings-field">
              <label className="dialog-label" htmlFor="project-settings-name">Name</label>
              {isOwner ? (
                <div className="project-settings-name-row">
                  <input
                    id="project-settings-name"
                    ref={inputRef}
                    className="dialog-input"
                    value={name}
                    disabled={savingName}
                    onChange={e => setName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleRename(); }}
                  />
                  <button className="btn" onClick={handleRename} disabled={!nameChanged || savingName}>
                    {savingName ? 'Saving…' : 'Save'}
                  </button>
                </div>
              ) : (
                <div className="project-settings-value">{project.name}</div>
              )}
            </div>

            <div className="project-settings-field">
              <span className="dialog-label">Your role</span>
              <div className="project-settings-value">
                {isOwner ? 'Owner' : project.role === 'editor' ? 'Editor (shared with you)' : 'Viewer (shared with you)'}
              </div>
            </div>

            <ProjectPlantumlVersionField
              canEdit={isOwner}
              versions={versions}
              settings={projectSettings}
              loading={loadingVersions}
              error={versionError}
              saving={savingVersion}
              onChange={handleVersionChange}
            />

            {error && <div className="dialog-error" role="alert">{error}</div>}

            {isOwner && (
              <div className="project-settings-actions">
                <button className="btn" onClick={() => setShowMembers(true)} disabled={busy}>Manage members…</button>
                {archiveSupported && onArchive && (
                  <button className="btn" onClick={handleArchive} disabled={busy || confirmDelete}>
                    {archiving ? (isArchived ? 'Restoring…' : 'Archiving…') : (isArchived ? 'Restore project' : 'Archive project')}
                  </button>
                )}
                {!confirmDelete && (
                  <button className="btn sm danger" onClick={() => setConfirmDelete(true)} disabled={busy}>Delete project…</button>
                )}
              </div>
            )}

            {isOwner && confirmDelete && (
              <div className="project-settings-danger" role="alertdialog" aria-label="Confirm project deletion">
                <div className="project-settings-danger-text">
                  Delete <strong>{project.name}</strong> and all of its files? This cannot be undone.
                </div>
                <div className="project-settings-danger-actions">
                  <button className="btn" onClick={() => setConfirmDelete(false)} disabled={deleting}>Cancel</button>
                  <button className="btn danger" onClick={handleDelete} disabled={deleting}>
                    {deleting ? 'Deleting…' : 'Delete project'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showMembers && <MemberModal project={project} onClose={() => setShowMembers(false)} />}
    </>
  );
}
