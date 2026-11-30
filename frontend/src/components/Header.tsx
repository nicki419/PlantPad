import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import type { RenderMode } from '../types';
import type { ExportFormat } from '../api/client';
import { FORMATS as EXPORT_FORMATS } from './ExportModal';

type MenuItemDef =
  | { sep: true }
  | {
      sep?: false;
      label: string;
      kbd?: string;
      onClick?: () => void;
      disabled?: boolean;
      danger?: boolean;
      /** Nested menu; opens a sub-dropdown instead of running an action. */
      submenu?: MenuItemDef[];
    };

function MenuDropdown({ items, onClose, submenu = false }: { items: MenuItemDef[]; onClose: () => void; submenu?: boolean }) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusSubRef = useRef(false);

  // Keyboard-opened submenus move focus to their first item once rendered.
  useEffect(() => {
    if (openSub === null || !focusSubRef.current) return;
    focusSubRef.current = false;
    rootRef.current?.querySelector<HTMLButtonElement>('.menu-dropdown-sub .menu-item')?.focus();
  }, [openSub]);

  // Close the open submenu when clicking outside this dropdown.
  useEffect(() => {
    if (openSub === null) return;
    function onMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenSub(null);
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [openSub]);

  return (
    <div
      className={`menu-dropdown${submenu ? ' menu-dropdown-sub' : ''}`}
      role="menu"
      ref={rootRef}
      onMouseLeave={() => setOpenSub(null)}
    >
      {items.map((item, i) =>
        item.sep
          ? <div key={i} className="menu-sep" role="separator" />
          : item.submenu
            ? (
              <div
                key={i}
                className="menu-sub-wrap"
                onMouseEnter={() => setOpenSub(i)}
              >
                <button
                  role="menuitem"
                  className={`menu-item menu-item-sub${openSub === i ? ' open' : ''}`}
                  disabled={item.disabled}
                  aria-haspopup="menu"
                  aria-expanded={openSub === i}
                  onClick={e => {
                    if (e.detail === 0) focusSubRef.current = true;
                    setOpenSub(i);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      if (openSub === i) {
                        rootRef.current
                          ?.querySelector<HTMLButtonElement>('.menu-dropdown-sub .menu-item')
                          ?.focus();
                      } else {
                        focusSubRef.current = true;
                        setOpenSub(i);
                      }
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setOpenSub(null);
                    }
                  }}
                >
                  {item.label}
                  {item.kbd && <span className="menu-item-kbd">{item.kbd}</span>}
                  <span className="menu-item-arrow" aria-hidden="true">▸</span>
                </button>
                {openSub === i && <MenuDropdown items={item.submenu} onClose={onClose} submenu />}
              </div>
            )
            : (
              <button
                key={i}
                role="menuitem"
                className={`menu-item${item.danger ? ' danger' : ''}`}
                disabled={item.disabled}
                onMouseEnter={() => setOpenSub(null)}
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
  onExportFormat?: (format: ExportFormat) => void;
  onOpenStyle: () => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
  onOpenProjectSettings?: () => void;
  onOpenAdminStorage?: () => void;
  sidebarVisible: boolean;
  onToggleSidebar: () => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  onSave: () => void;
  onFormat?: () => void;
  onDownloadFile: () => void;
  onDownloadProject: () => void;
  /** True while any download request is in flight. */
  downloadBusy?: boolean;
  hasActiveFile: boolean;
  hasProject?: boolean;
  visualMode: boolean;
  onToggleVisual: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  onQuickAction: () => void;
  onOpenProfile?: () => void;
  currentUser?: { display_name: string | null; email: string; avatar_url?: string | null } | null;
}

export function Header({
  renderMode, onRenderModeChange, onOpenExport, onExportFormat, onOpenStyle, onOpenTemplates, onOpenSettings, onOpenProjectSettings, onOpenAdminStorage,
  sidebarVisible, onToggleSidebar,
  onNewFile, onNewFolder, onSave, onFormat, onDownloadFile, onDownloadProject, downloadBusy, hasActiveFile, hasProject,
  visualMode, onToggleVisual, darkMode, onToggleDark, onQuickAction,
  onOpenProfile, currentUser,
}: HeaderProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenMenu(null);
    }
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  function toggle(name: string) {
    setOpenMenu(m => m === name ? null : name);
  }

  const exportItems: MenuItemDef[] = [
    { label: 'Export Studio…', kbd: '⌘E', onClick: onOpenExport },
    { sep: true },
    ...EXPORT_FORMATS.map(({ format, label }): MenuItemDef => ({
      label,
      disabled: !hasActiveFile,
      onClick: () => (onExportFormat ? onExportFormat(format) : onOpenExport()),
    })),
  ];

  const fileItems: MenuItemDef[] = [
    { label: 'New File', kbd: '⌘N', onClick: onNewFile },
    { label: 'New Folder', onClick: onNewFolder },
    { sep: true },
    { label: 'Save', kbd: '⌘S', onClick: onSave, disabled: !hasActiveFile },
    ...(onFormat ? [
      { label: 'Format / optimize', kbd: '⇧⌘F', onClick: onFormat, disabled: !hasActiveFile } as MenuItemDef,
    ] : []),
    { sep: true },
    { label: 'Export', kbd: '⌘E', submenu: exportItems, disabled: !hasActiveFile },
    { sep: true },
    { label: 'Download file', onClick: onDownloadFile, disabled: !hasActiveFile || !!downloadBusy },
    { label: 'Download project (.zip)', onClick: onDownloadProject, disabled: !hasProject || !!downloadBusy },
  ];

  const editItems: MenuItemDef[] = [
    ...(onOpenProjectSettings
      ? [
        { label: 'Project settings…', onClick: onOpenProjectSettings } as MenuItemDef,
        { sep: true } as MenuItemDef,
      ]
      : []),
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
