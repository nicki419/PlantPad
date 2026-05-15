// packages/plantpad/frontend/src/components/visual/ClassCanvas.tsx
import { useEffect, useRef } from 'react';
import type { ClassDiagram, ClassElement } from '../../lib/visualModel';

const CLASS_WIDTH = 160;
const CLASS_HEADER_HEIGHT = 30;
const CLASS_MEMBER_HEIGHT = 20;
const CANVAS_PADDING = 40;

interface Props {
  diagram: ClassDiagram;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (diagram: ClassDiagram) => void;
}

function classHeight(c: ClassElement): number {
  return CLASS_HEADER_HEIGHT + Math.max(1, c.members.length) * CLASS_MEMBER_HEIGHT + 8;
}

function getClassPosition(c: ClassElement, index: number): { x: number; y: number } {
  if (c.x !== undefined && c.y !== undefined) return { x: c.x, y: c.y };
  const cols = 3;
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: CANVAS_PADDING + col * (CLASS_WIDTH + 60),
    y: CANVAS_PADDING + row * 200,
  };
}

const REL_SYMBOLS: Record<string, string> = {
  extends: '◁',
  implements: '◁',
  composition: '◆',
  aggregation: '◇',
  association: '→',
  dependency: '⇢',
  realization: '◁',
};

export function ClassCanvas({ diagram, selectedId, onSelect, onChange }: Props) {
  const diagramRef = useRef(diagram);
  diagramRef.current = diagram;

  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => { dragCleanupRef.current?.(); };
  }, []);

  const totalWidth = Math.max(800, diagram.classes.length > 0
    ? Math.max(...diagram.classes.map((c, i) => getClassPosition(c, i).x + CLASS_WIDTH + CANVAS_PADDING))
    : 800);
  const totalHeight = Math.max(600, diagram.classes.length > 0
    ? Math.max(...diagram.classes.map((c, i) => getClassPosition(c, i).y + classHeight(c) + CANVAS_PADDING))
    : 600);

  function handleClassMouseDown(e: React.MouseEvent, classId: string) {
    e.stopPropagation();
    onSelect(classId);
    const classIndex = diagram.classes.findIndex(c => c.id === classId);
    const c = diagram.classes[classIndex];
    const pos = getClassPosition(c, classIndex);
    const startX = e.clientX - pos.x;
    const startY = e.clientY - pos.y;

    function onMouseMove(e2: MouseEvent) {
      const newX = Math.max(0, e2.clientX - startX);
      const newY = Math.max(0, e2.clientY - startY);
      const next = diagramRef.current.classes.map(cl =>
        cl.id === classId ? { ...cl, x: newX, y: newY } : cl
      );
      onChange({ ...diagramRef.current, classes: next });
    }
    function onMouseUp() {
      dragCleanupRef.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }

  function deleteSelected() {
    if (!selectedId) return;
    if (diagram.classes.some(c => c.id === selectedId)) {
      onChange({
        ...diagram,
        classes: diagram.classes.filter(c => c.id !== selectedId),
        relationships: diagram.relationships.filter(r => r.from !== selectedId && r.to !== selectedId),
      });
    } else if (diagram.relationships.some(r => r.id === selectedId)) {
      onChange({ ...diagram, relationships: diagram.relationships.filter(r => r.id !== selectedId) });
    }
  }

  return (
    <div className="class-canvas-wrap">
      <svg
        width={totalWidth}
        height={totalHeight}
        className="class-canvas"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected(); }}
      >
        {/* Relationships */}
        {diagram.relationships.map(rel => {
          const fromIdx = diagram.classes.findIndex(c => c.id === rel.from);
          const toIdx = diagram.classes.findIndex(c => c.id === rel.to);
          if (fromIdx < 0 || toIdx < 0) return null;
          const from = diagram.classes[fromIdx];
          const to = diagram.classes[toIdx];
          const fp = getClassPosition(from, fromIdx);
          const tp = getClassPosition(to, toIdx);
          const x1 = fp.x + CLASS_WIDTH / 2;
          const y1 = fp.y + CLASS_HEADER_HEIGHT / 2;
          const x2 = tp.x + CLASS_WIDTH / 2;
          const y2 = tp.y + CLASS_HEADER_HEIGHT / 2;
          const isSelected = selectedId === rel.id;
          return (
            <g key={rel.id} onClick={() => onSelect(rel.id)} style={{ cursor: 'pointer' }}>
              <line
                x1={x1} y1={y1} x2={x2} y2={y2}
                stroke={isSelected ? 'var(--accent)' : 'var(--text)'}
                strokeWidth={isSelected ? 2 : 1.5}
                strokeDasharray={rel.type === 'implements' || rel.type === 'dependency' || rel.type === 'realization' ? '6,3' : undefined}
              />
              <text x={(x1+x2)/2} y={(y1+y2)/2 - 6} textAnchor="middle" fontSize={10} fill="var(--text)" style={{ userSelect: 'none' }}>
                {REL_SYMBOLS[rel.type]} {rel.centerLabel ?? rel.type}
              </text>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={10} />
            </g>
          );
        })}

        {/* Classes */}
        {diagram.classes.map((c, i) => {
          const pos = getClassPosition(c, i);
          const height = classHeight(c);
          const isSelected = selectedId === c.id;
          const kindLabel = c.kind === 'abstract class' ? '«abstract»' : c.kind !== 'class' ? `«${c.kind}»` : '';
          return (
            <g
              key={c.id}
              onMouseDown={e => handleClassMouseDown(e, c.id)}
              style={{ cursor: 'grab' }}
            >
              <rect
                x={pos.x} y={pos.y}
                width={CLASS_WIDTH} height={height}
                rx={2}
                fill="var(--editor-bg)"
                stroke={isSelected ? 'var(--accent)' : 'var(--border)'}
                strokeWidth={isSelected ? 2 : 1}
              />
              {/* Header */}
              <rect
                x={pos.x} y={pos.y}
                width={CLASS_WIDTH} height={CLASS_HEADER_HEIGHT}
                rx={2} fill={isSelected ? 'var(--accent)' : 'var(--bg)'}
              />
              {kindLabel && (
                <text x={pos.x + CLASS_WIDTH/2} y={pos.y + 11} textAnchor="middle" fontSize={9} fill={isSelected ? 'white' : 'var(--text-muted)'} style={{ userSelect: 'none' }}>
                  {kindLabel}
                </text>
              )}
              <text
                x={pos.x + CLASS_WIDTH / 2} y={pos.y + (kindLabel ? 22 : CLASS_HEADER_HEIGHT/2 + 5)}
                textAnchor="middle" fontSize={12} fontWeight="600"
                fill={isSelected ? 'white' : 'var(--text)'}
                style={{ userSelect: 'none' }}
              >
                {c.name.length > 16 ? c.name.slice(0, 15) + '…' : c.name}
              </text>
              {/* Divider */}
              <line x1={pos.x} y1={pos.y + CLASS_HEADER_HEIGHT} x2={pos.x + CLASS_WIDTH} y2={pos.y + CLASS_HEADER_HEIGHT} stroke="var(--border)" />
              {/* Members */}
              {c.members.map((m, mi) => (
                <text
                  key={m.id}
                  x={pos.x + 8}
                  y={pos.y + CLASS_HEADER_HEIGHT + (mi + 1) * CLASS_MEMBER_HEIGHT - 4}
                  fontSize={11}
                  fill="var(--text)"
                  style={{ userSelect: 'none' }}
                >
                  {m.visibility}{m.name}{m.isMethod ? '()' : ''}{m.type ? `: ${m.type}` : ''}
                </text>
              ))}
              {c.members.length === 0 && (
                <text x={pos.x + 8} y={pos.y + CLASS_HEADER_HEIGHT + 16} fontSize={10} fill="var(--text-muted)" fontStyle="italic" style={{ userSelect: 'none' }}>no members</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
