import { useEffect, useRef, useState } from 'react';

export interface Command {
  id: string;
  label: string;
  kbd?: string;
  onRun: () => void;
}

interface CommandPaletteProps {
  commands: Command[];
  onClose: () => void;
}

export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = commands.filter(c => !query || c.label.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setFocused(0); }, [query]);

  function run(cmd: Command) {
    cmd.onRun();
    onClose();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setFocused(f => Math.min(f + 1, filtered.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setFocused(f => Math.max(f - 1, 0)); return; }
    if (e.key === 'Enter' && filtered[focused]) { run(filtered[focused]); return; }
  }

  return (
    <div className="cmd-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="cmd-palette" onKeyDown={handleKeyDown}>
        <div className="cmd-input-wrap">
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder="Search commands…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <span className="cmd-hint">ESC to close</span>
        </div>
        <div className="cmd-list">
          {filtered.length === 0
            ? <div className="cmd-empty">No commands found.</div>
            : filtered.map((cmd, i) => (
              <div
                key={cmd.id}
                className={`cmd-item${i === focused ? ' focused' : ''}`}
                onMouseDown={() => run(cmd)}
                onMouseEnter={() => setFocused(i)}
              >
                <span className="cmd-item-label">{cmd.label}</span>
                {cmd.kbd && <span className="cmd-item-kbd">{cmd.kbd}</span>}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
