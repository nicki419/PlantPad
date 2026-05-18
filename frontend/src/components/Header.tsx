import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import type { RenderMode } from '../types';

type MenuItemDef =
  | { sep: true }
  | { sep?: false; label: string; kbd?: string; onClick?: () => void; disabled?: boolean; danger?: boolean; };

function MenuDropdown({ items, onClose }: { items: MenuItemDef[]; onClose: () => void }) {
  return (
    <div className="menu-dropdown">
      {items.map((item, i) =>
        item.sep
          ? <div key={i} className="menu-sep" />
          : (
            <button
              key={i}
              className={`menu-item${item.danger ? ' danger' : ''}`}
              disabled={item.disabled}
              onClick={() => { item.onClick?.(); onClose(); }}
            >
              {item.label}
              {item.kbd && <span className="menu-item-kbd">{item.kbd}</span>}
            </button>
          )
      )}
    </div>
  );
}

interface HeaderProps {
  renderMode: RenderMode;
  onRenderModeChange: (mode: RenderMode) => void;
  onOpenExport: () => void;
  onOpenStyle: () => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
  onOpenAdminStorage?: () => void;
  sidebarVisible: boolean;
  onToggleSidebar: () => void;
  plantyOpen?: boolean;
  onTogglePlanty?: () => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  onSave: () => void;
  onFormat?: () => void;
  recentFiles?: string[];
  onOpenRecent?: (path: string) => void;
  hasActiveFile: boolean;
  visualMode: boolean;
  onToggleVisual: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  onQuickAction: () => void;
  onOpenProfile?: () => void;
  currentUser?: { display_name: string | null; email: string; avatar_url?: string | null } | null;
  cheatsheetOpen?: boolean;
  onToggleCheatsheet?: () => void;
}

export function Header({
  renderMode, onRenderModeChange, onOpenExport, onOpenStyle, onOpenTemplates, onOpenSettings, onOpenAdminStorage,
  sidebarVisible, onToggleSidebar, plantyOpen, onTogglePlanty,
  onNewFile, onNewFolder, onSave, onFormat, recentFiles, onOpenRecent, hasActiveFile, visualMode, onToggleVisual, darkMode, onToggleDark, onQuickAction,
  onOpenProfile, currentUser, cheatsheetOpen, onToggleCheatsheet,
}: HeaderProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  function toggle(name: string) {
    setOpenMenu(m => m === name ? null : name);
  }

  const recents = recentFiles ?? [];
  const fileItems: MenuItemDef[] = [
    { label: 'New File', kbd: '⌘N', onClick: onNewFile },
    { label: 'New Folder', onClick: onNewFolder },
    ...(recents.length > 0 ? [
      { sep: true } as MenuItemDef,
      // Header-only "Recent" row; we use disabled+label as a section marker
      // since MenuItemDef doesn't have a dedicated heading shape.
      { label: 'Recent files', disabled: true } as MenuItemDef,
      ...recents.slice(0, 10).map((path): MenuItemDef => ({
        label: path.length > 36 ? '…' + path.slice(-35) : path,
        onClick: () => onOpenRecent?.(path),
      })),
    ] : []),
    { sep: true },
    { label: 'Save', kbd: '⌘S', onClick: onSave, disabled: !hasActiveFile },
    ...(onFormat ? [
      { label: 'Format / optimize', kbd: '⇧⌘F', onClick: onFormat, disabled: !hasActiveFile } as MenuItemDef,
    ] : []),
    { label: 'Export…', kbd: '⌘E', onClick: onOpenExport, disabled: !hasActiveFile },
  ];

  const editItems: MenuItemDef[] = [
    { label: 'Preferences…', onClick: onOpenSettings },
    ...(onOpenAdminStorage ? [{ sep: true } as MenuItemDef, { label: 'Admin…', onClick: onOpenAdminStorage } as MenuItemDef] : []),
  ];

  const helpItems: MenuItemDef[] = [
    { label: 'PlantUML Language Guide', onClick: () => window.open('https://plantuml.com/guide', '_blank') },
    { label: 'PlantUML Cheat Sheet', onClick: () => window.open('https://plantuml.com/sitemap-language-specification', '_blank') },
  ];

  return (
    <header className="hdr">
      <div className="hdr-brand">
        <div className="hdr-logo">P</div>
        <div className="hdr-name">PlantPad<small>local · v0.2.0</small></div>
      </div>
      <div className="menu" role="navigation" aria-label="Main menu" ref={navRef}>
        <div className="menu-wrap">
          <button className={openMenu === 'file' ? 'active' : ''} onClick={() => toggle('file')}>File</button>
          {openMenu === 'file' && <MenuDropdown items={fileItems} onClose={() => setOpenMenu(null)} />}
        </div>
        <div className="menu-wrap">
          <button className={openMenu === 'edit' ? 'active' : ''} onClick={() => toggle('edit')}>Edit</button>
          {openMenu === 'edit' && <MenuDropdown items={editItems} onClose={() => setOpenMenu(null)} />}
        </div>
        <button onClick={onOpenTemplates}>Templates</button>
        <button onClick={onOpenStyle}>Style</button>
        <button
          className={cheatsheetOpen ? 'active' : ''}
          onClick={onToggleCheatsheet}
          title="Toggle the floating cheatsheet — drag snippets onto the editor"
        >Cheatsheet</button>
        <div className="menu-wrap">
          <button className={openMenu === 'help' ? 'active' : ''} onClick={() => toggle('help')}>Help</button>
          {openMenu === 'help' && <MenuDropdown items={helpItems} onClose={() => setOpenMenu(null)} />}
        </div>
      </div>
      <div className="hdr-spacer" />
      <button
        className={`btn sm icon${sidebarVisible ? '' : ' active'}`}
        title="Toggle sidebar (Ctrl+B)"
        onClick={onToggleSidebar}
      >
        ☰
      </button>
      <button
        className={`btn sm${visualMode ? ' active' : ''}`}
        title="Switch to visual editor"
        onClick={onToggleVisual}
        disabled={!hasActiveFile}
      >
        Visual
      </button>
      {onTogglePlanty && (
        <button
          className={`btn sm${plantyOpen ? ' planty-active' : ''}`}
          title="Toggle Planty AI assistant"
          onClick={onTogglePlanty}
        >
          🌱 Planty
        </button>
      )}
      <button className="btn sm" onClick={onQuickAction}>
        <Icon name="command" size={12} /> Quick action <span className="kbd">⌘K</span>
      </button>
      <button
        className="status-pill live"
        onClick={() => onRenderModeChange(renderMode === 'live' ? 'manual' : 'live')}
      >
        <span className="dot" /> {renderMode === 'live' ? 'Live render' : 'Manual mode'}
      </button>
      <button
        className={`btn sm icon${darkMode ? ' active' : ''}`}
        title="Toggle dark mode"
        onClick={onToggleDark}
      >
        <Icon name="moon" size={13} />
      </button>
      {currentUser && (
        <button
          className="user-menu-btn"
          title="Profile & Account"
          onClick={onOpenProfile}
        >
          <Avatar
            email={currentUser.email}
            nickname={currentUser.display_name}
            gravatarUrl={currentUser.avatar_url ?? undefined}
            size={24}
            inline
          />
          <span className="user-name-tag">{currentUser.display_name || currentUser.email.split('@')[0]}</span>
        </button>
      )}
      <button className="btn sm icon" title="Settings" onClick={onOpenSettings}>
        <Icon name="settings" size={13} />
      </button>
      <button className="btn primary sm" onClick={onOpenExport}>
        <Icon name="download" size={12} /> Export <span className="kbd">⌘E</span>
      </button>
    </header>
  );
}
