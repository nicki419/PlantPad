import { Icon } from './Icon';
import type { RenderMode } from '../types';

interface HeaderProps {
  renderMode: RenderMode;
  onRenderModeChange: (mode: RenderMode) => void;
  onOpenExport: () => void;
  onOpenStyle: () => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
  sidebarVisible: boolean;
  onToggleSidebar: () => void;
  plantyOpen?: boolean;
  onTogglePlanty?: () => void;
}

export function Header({ renderMode, onRenderModeChange, onOpenExport, onOpenStyle, onOpenTemplates, onOpenSettings, sidebarVisible, onToggleSidebar, plantyOpen, onTogglePlanty }: HeaderProps) {
  return (
    <header className="hdr">
      <div className="hdr-brand">
        <div className="hdr-logo">P</div>
        <div className="hdr-name">PlantPad<small>local · v0.1.0</small></div>
      </div>
      <nav className="menu" aria-label="Main menu">
        <button>File</button>
        <button>Edit</button>
        <button onClick={onOpenTemplates}>Templates</button>
        <button onClick={onOpenStyle}>Style</button>
        <button>Help</button>
      </nav>
      <div className="hdr-spacer" />
      <button
        className={`btn sm icon${sidebarVisible ? '' : ' active'}`}
        title="Toggle sidebar (Ctrl+B)"
        onClick={onToggleSidebar}
      >
        ☰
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
      <button className="btn sm"><Icon name="command" size={12} /> Quick action <span className="kbd">⌘K</span></button>
      <button className="status-pill live" onClick={() => onRenderModeChange(renderMode === 'live' ? 'manual' : 'live')}>
        <span className="dot" /> {renderMode === 'live' ? 'Live render' : 'Manual mode'}
      </button>
      <button className="btn sm icon" title="Dark mode"><Icon name="moon" size={13} /></button>
      <button className="btn sm icon" title="Settings" onClick={onOpenSettings}><Icon name="settings" size={13} /></button>
      <button className="btn primary sm" onClick={onOpenExport}><Icon name="download" size={12} /> Export <span className="kbd">⌘E</span></button>
    </header>
  );
}