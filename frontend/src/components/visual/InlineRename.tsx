import { useEffect, useRef } from 'react';

interface Props {
  x: number;
  y: number;
  width: number;
  height: number;
  value: string;
  onCommit: (next: string) => void;
  onCancel: () => void;
  fontSize?: number;
  textAlign?: 'center' | 'left';
}

/**
 * Renders a text input inside an SVG <foreignObject> for inline rename UX.
 * Commits on Enter or blur; cancels on Escape.
 */
export function InlineRename({ x, y, width, height, value, onCommit, onCancel, fontSize = 12, textAlign = 'center' }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  return (
    <foreignObject x={x} y={y} width={width} height={height}>
      <input
        ref={inputRef}
        defaultValue={value}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit((e.currentTarget as HTMLInputElement).value.trim() || value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
          e.stopPropagation();
        }}
        onBlur={e => onCommit(e.currentTarget.value.trim() || value)}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', height: '100%', boxSizing: 'border-box',
          border: '1px solid var(--accent)', borderRadius: 3,
          padding: '2px 4px',
          font: 'inherit',
          fontSize,
          textAlign,
          fontWeight: 600,
          background: 'var(--bg)', color: 'var(--text)',
          outline: 'none',
        }}
      />
    </foreignObject>
  );
}
