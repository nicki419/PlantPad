import type { ReactNode } from 'react';
import { Avatar } from '../Avatar';
import { Icon } from '../Icon';

interface Props {
  user: { display_name: string | null; email: string; avatar_url?: string | null } | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  children?: ReactNode;
}

/**
 * Slim header for the overview page: brand, dark mode, account and settings.
 * File / Edit / Templates menus are workspace-scoped and stay out of here.
 */
export function OverviewHeader({ user, darkMode, onToggleDark, onOpenProfile, onOpenSettings }: Props) {
  return (
    <header className="hdr projects-hdr">
      <div className="hdr-brand">
        <div className="hdr-logo">P</div>
        <div className="hdr-name">PlantPad<small>projects</small></div>
      </div>
      <div className="hdr-spacer" />
      <button
        className={`btn sm icon${darkMode ? ' active' : ''}`}
        title="Toggle dark mode"
        onClick={onToggleDark}
      >
        <Icon name="moon" size={13} />
      </button>
      {user && (
        <button className="user-menu-btn" title="Profile & Account" onClick={onOpenProfile}>
          <Avatar
            email={user.email}
            nickname={user.display_name}
            gravatarUrl={user.avatar_url ?? undefined}
            size={24}
            inline
          />
          <span className="user-name-tag">{user.display_name || user.email.split('@')[0]}</span>
        </button>
      )}
      <button className="btn sm icon" title="Settings" onClick={onOpenSettings}>
        <Icon name="settings" size={13} />
      </button>
    </header>
  );
}
