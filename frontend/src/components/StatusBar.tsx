import type { RenderMode } from '../types';

export function StatusBar({ line, col, renderMode, message }: { line: number; col: number; renderMode: RenderMode; message: string }) {
  return (
    <footer className="statusbar">
      <span>PlantUML</span>
      <span>Ln {line}, Col {col}</span>
      <span>{message}</span>
      <span className="status-live"><span className="dot" /> {renderMode === 'live' ? 'Live render' : 'Manual render'}</span>
      <span className="spacer" />
      <span>UTF-8</span>
      <span>PlantUML</span>
      <span>⌘K Command palette</span>
    </footer>
  );
}
