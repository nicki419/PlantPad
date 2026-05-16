import { useState, useRef, useCallback } from 'react';
import type { GanttDiagram, GanttTask } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';

interface Props {
  diagram: GanttDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onChange: (diagram: GanttDiagram) => void;
  beginTransaction?: () => void;
  endTransaction?: () => void;
}

const ROW_HEIGHT = 36;
const LABEL_WIDTH = 180;
const DAY_WIDTH = 28;
const HEADER_HEIGHT = 36;

// Convert a YYYY-MM-DD string to days since project start.
function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00Z').getTime();
  const db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

// Compute task layout in days-from-project-start space.
function layout(diagram: GanttDiagram): { taskRanges: Map<string, { start: number; length: number }>; totalDays: number; projectStart: string } {
  const projectStart = diagram.projectStart || diagram.tasks[0]?.start || todayISO();
  const ranges = new Map<string, { start: number; length: number }>();
  // Simple sequential resolution: walk tasks in declared order, derive start from dependencies if any.
  for (const task of diagram.tasks) {
    let start = 0;
    if (task.start) start = daysBetween(projectStart, task.start);
    else if (task.after && task.after.length) {
      const depEnds = task.after.map(depId => {
        const r = ranges.get(depId);
        return r ? r.start + r.length : 0;
      });
      start = Math.max(...depEnds, 0);
    }
    const length = task.end ? daysBetween(task.start ?? projectStart, task.end) : (task.durationDays ?? 5);
    ranges.set(task.id, { start, length: Math.max(1, length) });
  }
  const totalDays = Math.max(14, ...Array.from(ranges.values()).map(r => r.start + r.length + 2));
  return { taskRanges: ranges, totalDays, projectStart };
}

export function GanttCanvas({ diagram, selectedIds, onSelect, onChange, beginTransaction, endTransaction }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const { taskRanges, totalDays, projectStart } = layout(diagram);
  const totalWidth = LABEL_WIDTH + totalDays * DAY_WIDTH + 40;
  const totalHeight = HEADER_HEIGHT + diagram.tasks.length * ROW_HEIGHT + 80;

  function addTask() {
    const newTask: GanttTask = {
      id: makeId(),
      label: `Task ${diagram.tasks.length + 1}`,
      durationDays: 5,
    };
    onChange({
      ...diagram,
      projectStart: diagram.projectStart ?? projectStart,
      tasks: [...diagram.tasks, newTask],
    });
  }

  function deleteTask(id: string) {
    onChange({
      ...diagram,
      tasks: diagram.tasks.filter(t => t.id !== id).map(t => ({
        ...t, after: t.after?.filter(d => d !== id),
      })),
    });
  }

  function updateTask(id: string, patch: Partial<GanttTask>) {
    onChange({ ...diagram, tasks: diagram.tasks.map(t => t.id === id ? { ...t, ...patch } : t) });
  }

  // Drag a bar to move start; drag its right edge to resize.
  const dragRef = useRef<{ id: string; mode: 'move' | 'resize'; startX: number; origStart: number; origLength: number } | null>(null);

  const onBarMouseDown = useCallback((e: React.MouseEvent, task: GanttTask, mode: 'move' | 'resize') => {
    e.stopPropagation();
    beginTransaction?.();
    e.preventDefault();
    onSelect(task.id);
    const range = taskRanges.get(task.id);
    if (!range) return;
    dragRef.current = { id: task.id, mode, startX: e.clientX, origStart: range.start, origLength: range.length };
    function onMove(ev: MouseEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      const dxDays = Math.round((ev.clientX - drag.startX) / DAY_WIDTH);
      if (drag.mode === 'move') {
        const newStart = Math.max(0, drag.origStart + dxDays);
        const newStartDate = addDays(projectStart, newStart);
        const newEndDate = addDays(newStartDate, drag.origLength);
        updateTask(drag.id, { start: newStartDate, end: newEndDate, after: undefined });
      } else {
        const newLen = Math.max(1, drag.origLength + dxDays);
        const t = diagram.tasks.find(t => t.id === drag.id);
        if (t?.start) {
          updateTask(drag.id, { end: addDays(t.start, newLen), durationDays: newLen });
        } else {
          updateTask(drag.id, { durationDays: newLen });
        }
      }
    }
    function onUp() {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      endTransaction?.();
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskRanges, diagram.tasks, projectStart]);

  return (
    <div className="graph-canvas-wrap gantt-canvas-wrap">
      <div className="gantt-toolbar">
        <label className="gantt-project-start">
          Project starts:
          <input
            type="date"
            value={projectStart}
            onChange={e => onChange({ ...diagram, projectStart: e.target.value })}
          />
        </label>
        <button className="btn primary sm" onClick={addTask}>+ Add task</button>
      </div>

      <svg ref={svgRef} width={totalWidth} height={totalHeight} className="graph-canvas">
        {/* Header: day grid + date labels every 7 days */}
        <line x1={LABEL_WIDTH} y1={HEADER_HEIGHT} x2={LABEL_WIDTH + totalDays * DAY_WIDTH} y2={HEADER_HEIGHT} stroke="var(--border)" />
        {Array.from({ length: totalDays + 1 }, (_, i) => i).map(i => {
          const x = LABEL_WIDTH + i * DAY_WIDTH;
          const showLabel = i % 7 === 0;
          return (
            <g key={i}>
              <line x1={x} y1={HEADER_HEIGHT} x2={x} y2={totalHeight - 40}
                stroke={showLabel ? 'var(--border)' : 'var(--accent-soft)'} strokeWidth={showLabel ? 1 : 0.5} />
              {showLabel && (
                <text x={x + 2} y={HEADER_HEIGHT - 8} fontSize={10} fill="var(--text-3)">
                  {addDays(projectStart, i).slice(5)}
                </text>
              )}
            </g>
          );
        })}

        {/* Task rows */}
        {diagram.tasks.map((task, i) => {
          const range = taskRanges.get(task.id);
          if (!range) return null;
          const y = HEADER_HEIGHT + i * ROW_HEIGHT;
          const barX = LABEL_WIDTH + range.start * DAY_WIDTH;
          const barW = range.length * DAY_WIDTH;
          const selected = selectedIds.has(task.id);
          return (
            <g key={task.id}>
              {/* Row background */}
              <rect x={0} y={y} width={totalWidth} height={ROW_HEIGHT}
                fill={selected ? 'var(--accent-soft)' : (i % 2 ? 'var(--bg)' : 'transparent')} />

              {/* Label */}
              {editingId === task.id ? (
                <foreignObject x={8} y={y + 6} width={LABEL_WIDTH - 32} height={ROW_HEIGHT - 12}>
                  <input
                    autoFocus
                    defaultValue={task.label}
                    onBlur={e => { updateTask(task.id, { label: e.currentTarget.value.trim() || task.label }); setEditingId(null); }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') { updateTask(task.id, { label: (e.currentTarget as HTMLInputElement).value.trim() || task.label }); setEditingId(null); }
                      else if (e.key === 'Escape') setEditingId(null);
                      e.stopPropagation();
                    }}
                    style={{ width: '100%', height: '100%', boxSizing: 'border-box', border: '1px solid var(--accent)', borderRadius: 3, padding: '2px 4px', font: 'inherit', fontSize: 12, background: 'var(--bg)', color: 'var(--text)', outline: 'none' }}
                  />
                </foreignObject>
              ) : (
                <text
                  x={12} y={y + ROW_HEIGHT / 2 + 4}
                  fontSize={12} fontWeight={selected ? 700 : 500}
                  fill="var(--text)"
                  style={{ cursor: 'pointer' }}
                  onMouseDown={e => { e.stopPropagation(); onSelect(task.id, { additive: e.shiftKey }); }}
                  onDoubleClick={() => setEditingId(task.id)}
                >
                  {task.label.length > 22 ? task.label.slice(0, 21) + '…' : task.label}
                </text>
              )}

              {/* Delete X on selected */}
              {selected && (
                <g onMouseDown={e => { e.stopPropagation(); deleteTask(task.id); }} style={{ cursor: 'pointer' }}>
                  <circle cx={LABEL_WIDTH - 14} cy={y + ROW_HEIGHT / 2} r={8} fill="#dc2626" stroke="white" />
                  <text x={LABEL_WIDTH - 14} y={y + ROW_HEIGHT / 2 + 3} textAnchor="middle" fontSize={11} fill="white" fontWeight="700" style={{ pointerEvents: 'none' }}>×</text>
                </g>
              )}

              {/* Bar */}
              <rect
                x={barX} y={y + 6}
                width={barW} height={ROW_HEIGHT - 12}
                rx={4}
                fill={selected ? 'var(--accent)' : '#0B8EA0'}
                stroke={selected ? 'var(--accent)' : '#06485A'} strokeWidth={selected ? 2 : 1}
                style={{ cursor: 'grab' }}
                onMouseDown={e => onBarMouseDown(e, task, 'move')}
              />
              <text x={barX + 6} y={y + ROW_HEIGHT / 2 + 4}
                fontSize={11} fontWeight="600" fill="white" style={{ pointerEvents: 'none' }}>
                {range.length}d
              </text>
              {/* Right-edge resize handle */}
              <rect x={barX + barW - 5} y={y + 6} width={6} height={ROW_HEIGHT - 12}
                fill={selected ? 'var(--accent)' : '#06485A'}
                style={{ cursor: 'ew-resize' }}
                onMouseDown={e => onBarMouseDown(e, task, 'resize')}
              />
            </g>
          );
        })}

        {diagram.tasks.length === 0 && (
          <text x={totalWidth / 2} y={totalHeight / 2} textAnchor="middle" fontSize={14} fill="var(--text-3)">
            No tasks yet. Click "+ Add task" above.
          </text>
        )}
      </svg>
    </div>
  );
}
