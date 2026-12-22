import { useState } from 'react';
import type { Project } from '../../types';
import type { PlantPadSettings } from '../../settings';
import { useAuth } from '../../contexts/AuthContext';
import { SettingsModal } from '../SettingsModal';
import { ProfileModal } from '../ProfileModal';
import { OverviewHeader } from './OverviewHeader';
import { ProjectsOverviewPage, type ProjectsStatus } from './ProjectsOverviewPage';

interface Props {
  projects: Project[];
  status: ProjectsStatus;
  error: string | null;
  notice?: string | null;
  settings: PlantPadSettings;
  darkMode: boolean;
  onToggleDark: () => void;
  onSettingsChange: (settings: PlantPadSettings) => void;
  onRetry: () => void;
  onOpen: (id: number) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: number, name: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onArchive: (id: number, archived: boolean) => Promise<void>;
  onOpenDocs?: () => void;
}

/** Full-page landing view: slim header + projects overview + account/settings modals. */
export function ProjectsLanding({
  projects, status, error, notice, settings, darkMode, onToggleDark, onSettingsChange,
  onRetry, onOpen, onCreate, onRename, onDelete, onArchive, onOpenDocs,
}: Props) {
  const { user } = useAuth();
  const [showSettings, setShowSettings] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  return (
    <div className="projects-shell">
      <OverviewHeader
        user={user}
        darkMode={darkMode}
        onToggleDark={onToggleDark}
        onOpenProfile={() => setShowProfile(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenDocs={onOpenDocs}
      />
      <ProjectsOverviewPage
        projects={projects}
        status={status}
        error={error}
        notice={notice}
        onRetry={onRetry}
        onOpen={onOpen}
        onCreate={onCreate}
        onRename={onRename}
        onDelete={onDelete}
        onArchive={onArchive}
      />
      {showSettings && (
        <SettingsModal settings={settings} onClose={() => setShowSettings(false)} onChange={onSettingsChange} />
      )}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
    </div>
  );
}
