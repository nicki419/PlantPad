import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '../Avatar';
import { Icon } from '../Icon';
import { MenuDropdown, type MenuItemDef } from '../Header';

interface Props {
  user: { display_name: string | null; email: string; avatar_url?: string | null } | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenDocs?: () => void;
  onOpenProjects?: () => void;
  subtitle?: string;
  children?: ReactNode;
}

/**
 * Slim header for the overview page: brand, dark mode and the account menu.
 * File / Edit / Templates menus are workspace-scoped and stay out of here.
 * Settings lives inside the account menu, like it does in the workspace header.
 */
export function OverviewHeader({
  user, darkMode, onToggleDark, onOpenProfile, onOpenSettings,
  onOpenDocs, onOpenProjects, subtitle,
}: Props) {
  const [accountOpen, setAccountOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!accountOpen) return;
    function onMouseDown(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setAccountOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setAccountOpen(false);
    }
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  function closeAccountMenu(refocusTrigger = false) {
    if (refocusTrigger) triggerRef.current?.focus();
    setAccountOpen(false);
  }

  const accountItems: MenuItemDef[] = [
    { label: 'Account…', onClick: onOpenProfile },
    { label: 'Settings…', onClick: onOpenSettings },
  ];

  return (
    <header className="hdr projects-hdr">
      <div className="hdr-brand">
        <div className="hdr-logo">P</div>
        <div className="hdr-name">PlantPad<small>{subtitle ?? 'projects'}</small></div>
      </div>
      <div className="hdr-spacer" />
      {onOpenProjects && (
        <button className="btn sm" onClick={onOpenProjects}>Projects</button>
      )}
      {onOpenDocs && (
        <button className="btn sm" onClick={onOpenDocs}>Docs</button>
      )}
      <button
        className={`btn sm icon${darkMode ? ' active' : ''}`}
        title="Toggle dark mode"
        onClick={onToggleDark}
      >
        <Icon name="moon" size={13} />
      </button>
      {user && (
        <div className="menu-wrap user-menu-wrap" ref={userMenuRef}>
          <button
            ref={triggerRef}
            className={`user-menu-btn${accountOpen ? ' active' : ''}`}
            title="Profile & Account"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen(open => !open)}
          >
            <Avatar
              email={user.email}
              nickname={user.display_name}
              gravatarUrl={user.avatar_url ?? undefined}
              size={24}
              inline
            />
            <span className="user-name-tag">{user.display_name || user.email.split('@')[0]}</span>
          </button>
          {accountOpen && (
            <MenuDropdown items={accountItems} onClose={closeAccountMenu} label="Account menu" />
          )}
        </div>
      )}
    </header>
  );
}
