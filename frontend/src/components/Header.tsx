import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import type { RenderMode } from '../types';
import type { ExportFormat } from '../api/client';
import { FORMATS as EXPORT_FORMATS } from './ExportModal';

export type MenuItemDef =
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

export function MenuDropdown({
  items,
  onClose,
  label,
  autoFocus = true,
  submenu = false,
}: {
  items: MenuItemDef[];
  onClose: (refocusTrigger?: boolean) => void;
  label: string;
  /** Move focus to the first enabled item when the dropdown mounts. */
  autoFocus?: boolean;
  submenu?: boolean;
}) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Set right before a keyboard-triggered submenu open, so the sub can take focus.
  const focusSubRef = useRef(false);

  // Land keyboard focus on the first action when the menu opens.
  useEffect(() => {
    if (!autoFocus) return;
    rootRef.current?.querySelector<HTMLButtonElement>('.menu-item:not(:disabled)')?.focus();
  }, [autoFocus]);

  // Close the open submenu when clicking outside this dropdown.
  useEffect(() => {
    if (openSub === null) return;
    function onMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenSub(null);
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [openSub]);

  /** Enabled items at this dropdown's own level (submenu children excluded). */
  function focusableItems(): HTMLButtonElement[] {
    const nodes = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)') ?? []);
    return nodes.filter(node => node.closest('.menu-dropdown') === rootRef.current);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const nodes = focusableItems();
    if (nodes.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const current = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (current + 1) % nodes.length
      : event.key === 'ArrowUp' ? (current <= 0 ? nodes.length - 1 : current - 1)
      : event.key === 'End' ? nodes.length - 1
      : 0;
    nodes[next].focus();
  }

  return (
    <div
      className={`menu-dropdown${submenu ? ' menu-dropdown-sub' : ''}`}
      role="menu"
      aria-label={label}
      ref={rootRef}
      onKeyDown={handleKeyDown}
      onMouseLeave={() => { if (!submenu) setOpenSub(null); }}
    >
      {items.map((item, i) =>
        item.sep
          ? <div key={i} className="menu-sep" role="separator" />
          : item.submenu
            ? (
              <div
                key={i}
                className="menu-sub-wrap"
                onMouseEnter={() => { focusSubRef.current = false; setOpenSub(i); }}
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
                      e.stopPropagation();
                      if (openSub === i) {
                        rootRef.current
                          ?.querySelector<HTMLButtonElement>('.menu-dropdown-sub .menu-item')
                          ?.focus();
                      } else {
                        focusSubRef.current = true;
                        setOpenSub(i);
                      }
                    } else if (e.key === 'ArrowLeft' && openSub === i) {
                      e.preventDefault();
                      e.stopPropagation();
                      setOpenSub(null);
                    }
                  }}
                >
                  {item.label}
                  {item.kbd && <span className="menu-item-kbd">{item.kbd}</span>}
                  <span className="menu-item-arrow" aria-hidden="true">▸</span>
                </button>
                {openSub === i && (
                  <MenuDropdown
                    items={item.submenu}
                    onClose={onClose}
                    label={`${item.label} submenu`}
                    autoFocus={focusSubRef.current}
                    submenu
                  />
                )}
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
  const userMenuRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (navRef.current?.contains(target) || userMenuRef.current?.contains(target)) return;
      setOpenMenu(null);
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

  function closeMenu(refocusTrigger = false) {
    if (refocusTrigger && openMenu) triggerRefs.current[openMenu]?.focus();
    setOpenMenu(null);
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

  const userItems: MenuItemDef[] = [
    ...(onOpenProfile ? [{ label: 'Account…', onClick: onOpenProfile } as MenuItemDef] : []),
    { label: 'Settings…', onClick: onOpenSettings },
    ...(onOpenAdminStorage ? [{ sep: true } as MenuItemDef, { label: 'Admin…', onClick: onOpenAdminStorage } as MenuItemDef] : []),
  ];

  return (
    <header className="hdr">
      <div className="hdr-brand">
        <div className="hdr-logo">P</div>
        <div className="hdr-name">PlantPad<small>local · v0.2.0</small></div>
      </div>
      <div className="menu" role="navigation" aria-label="Main menu" ref={navRef}>
        <div className="menu-wrap">
          <button
            ref={el => { triggerRefs.current.file = el; }}
            className={openMenu === 'file' ? 'active' : ''}
            aria-haspopup="menu"
            aria-expanded={openMenu === 'file'}
            onClick={() => toggle('file')}
          >File</button>
          {openMenu === 'file' && <MenuDropdown items={fileItems} onClose={closeMenu} label="File menu" />}
        </div>
        <div className="menu-wrap">
          <button
            ref={el => { triggerRefs.current.edit = el; }}
            className={openMenu === 'edit' ? 'active' : ''}
            aria-haspopup="menu"
            aria-expanded={openMenu === 'edit'}
            onClick={() => toggle('edit')}
          >Edit</button>
          {openMenu === 'edit' && <MenuDropdown items={editItems} onClose={closeMenu} label="Edit menu" />}
        </div>
        <button onClick={onOpenTemplates}>Templates</button>
        <button onClick={onOpenStyle}>Style</button>
        <div className="menu-wrap">
          <button
            ref={el => { triggerRefs.current.help = el; }}
            className={openMenu === 'help' ? 'active' : ''}
            aria-haspopup="menu"
            aria-expanded={openMenu === 'help'}
            onClick={() => toggle('help')}
          >Help</button>
          {openMenu === 'help' && <MenuDropdown items={helpItems} onClose={closeMenu} label="Help menu" />}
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
        <div className="menu-wrap user-menu-wrap" ref={userMenuRef}>
          <button
            ref={el => { triggerRefs.current.user = el; }}
            className={`user-menu-btn${openMenu === 'user' ? ' active' : ''}`}
            title="Profile & Account"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'user'}
            onClick={() => toggle('user')}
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
          {openMenu === 'user' && <MenuDropdown items={userItems} onClose={closeMenu} label="Account menu" />}
        </div>
      )}
    </header>
  );
}
