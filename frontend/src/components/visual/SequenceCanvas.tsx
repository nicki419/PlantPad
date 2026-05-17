// packages/plantpad/frontend/src/components/visual/SequenceCanvas.tsx
import { useRef, useState, useCallback } from 'react';
import type { SequenceDiagram, SequenceParticipant, ParticipantKind } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { InlineRename } from './InlineRename';

const PARTICIPANT_WIDTH = 120;
const PARTICIPANT_HEIGHT = 40;
const COLUMN_GAP = 80;
const ROW_HEIGHT = 50;
const CANVAS_PADDING = 40;

interface Props {
  diagram: SequenceDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: SequenceDiagram) => void;
}

interface DragLinkState {
  fromId: string;
  cursorX: number;
  cursorY: number;
}

export function SequenceCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragState = useRef<{ participantId: string; startX: number; startIndex: number; snapshot: typeof diagram.participants } | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [linking, setLinking] = useState<DragLinkState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const diagramRef = useRef(diagram);
  diagramRef.current = diagram;

  const NOTE_ROW_HEIGHT = 44;
  const notes = diagram.notes ?? [];
  const totalWidth = Math.max(800, diagram.participants.length * (PARTICIPANT_WIDTH + COLUMN_GAP) + CANVAS_PADDING * 2);
  const totalHeight = Math.max(400, CANVAS_PADDING * 2 + PARTICIPANT_HEIGHT + diagram.messages.length * ROW_HEIGHT + notes.length * NOTE_ROW_HEIGHT + 60);

  function participantX(index: number): number {
    return CANVAS_PADDING + index * (PARTICIPANT_WIDTH + COLUMN_GAP) + PARTICIPANT_WIDTH / 2;
  }

  function getParticipantIndex(id: string): number {
    return diagram.participants.findIndex(p => p.id === id);
  }

  const clientToSvg = useCallback((cx: number, cy: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    return { x: cx - r.left + svg.scrollLeft, y: cy - r.top + svg.scrollTop };
  }, []);

  function findParticipantColAt(x: number): number {
    // Map a canvas-x to the nearest participant column (or -1 if none).
    if (diagram.participants.length === 0) return -1;
    for (let i = 0; i < diagram.participants.length; i++) {
      const px = participantX(i);
      if (Math.abs(x - px) < PARTICIPANT_WIDTH / 2 + COLUMN_GAP / 2) return i;
    }
    return -1;
  }

  function handleParticipantMouseDown(e: React.MouseEvent, participantId: string) {
    e.stopPropagation();
    onSelect(participantId, { additive: e.shiftKey });
    dragState.current = {
      participantId,
      startX: e.clientX,
      startIndex: getParticipantIndex(participantId),
      snapshot: [...diagram.participants],
    };
    function onMouseMove(e2: MouseEvent) {
      if (!dragState.current) return;
      const { snapshot, startIndex, startX, participantId } = dragState.current;
      const dx = e2.clientX - startX;
      const currentIndex = snapshot.findIndex(p => p.id === participantId);
      const newIndex = Math.max(0, Math.min(
        snapshot.length - 1,
        Math.round(startIndex + dx / (PARTICIPANT_WIDTH + COLUMN_GAP))
      ));
      if (newIndex !== currentIndex) {
        const next = [...snapshot];
        const [moved] = next.splice(currentIndex, 1);
        next.splice(newIndex, 0, moved);
        dragState.current.snapshot = next;
        dragState.current.startIndex = newIndex;
        onChange({ ...diagram, participants: next });
      }
    }
    function onMouseUp() {
      dragState.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function handleMessageMouseDown(e: React.MouseEvent, messageId: string) {
    e.stopPropagation();
    onSelect(messageId, { additive: e.shiftKey });

    // Vertical drag to reorder the message in `messages[]`. We compare the
    // initial mouse Y against subsequent positions and reshuffle the array
    // by index every time the threshold of ROW_HEIGHT/2 is crossed.
    const startY = e.clientY;
    const startIndex = diagramRef.current.messages.findIndex(m => m.id === messageId);
    if (startIndex < 0) return;
    let dragged = false;
    let snapshot = [...diagramRef.current.messages];
    let lastIndex = startIndex;

    function onMove(ev: MouseEvent) {
      const dy = ev.clientY - startY;
      const indexDelta = Math.round(dy / ROW_HEIGHT);
      const newIndex = Math.max(0, Math.min(snapshot.length - 1, startIndex + indexDelta));
      if (newIndex === lastIndex) return;
      dragged = true;
      const next = [...snapshot];
      const [moved] = next.splice(lastIndex, 1);
      next.splice(newIndex, 0, moved);
      lastIndex = newIndex;
      snapshot = next;
      onChange({ ...diagramRef.current, messages: next });
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      // Without this hint the click-to-select would feel sticky on drag.
      void dragged;
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // --- Hover-handle linking: drag from a participant to another to create a message ---
  function startLinkDrag(e: React.MouseEvent, fromId: string) {
    e.stopPropagation();
    e.preventDefault();
    const { x, y } = clientToSvg(e.clientX, e.clientY);
    setLinking({ fromId, cursorX: x, cursorY: y });

    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      setLinking(prev => prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null);
    }
    function onUp(ev: MouseEvent) {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
      const pt = clientToSvg(ev.clientX, ev.clientY);
      const targetCol = findParticipantColAt(pt.x);
      setLinking(null);
      if (targetCol >= 0) {
        const target = diagramRef.current.participants[targetCol];
        if (target && target.id !== fromId) {
          onChange({
            ...diagramRef.current,
            messages: [
              ...diagramRef.current.messages,
              { id: makeId(), from: fromId, to: target.id, label: 'message', style: '->' },
            ],
          });
        }
      }
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('keydown', onKey);
        setLinking(null);
      }
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
  }

  // --- Drag-from-palette: drop a participant ---
  function handleDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('application/x-plantpad-participant')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }
  function handleDrop(e: React.DragEvent) {
    const kind = e.dataTransfer.getData('application/x-plantpad-participant') as ParticipantKind;
    if (!kind) return;
    e.preventDefault();
    // Drop position → insert column index (left-to-right).
    const { x } = clientToSvg(e.clientX, e.clientY);
    let insertAt = diagramRef.current.participants.length;
    for (let i = 0; i < diagramRef.current.participants.length; i++) {
      if (x < participantX(i)) { insertAt = i; break; }
    }
    const newParticipant: SequenceParticipant = {
      id: makeId(),
      kind,
      name: `${kind}${diagramRef.current.participants.length + 1}`,
    };
    const next = [...diagramRef.current.participants];
    next.splice(insertAt, 0, newParticipant);
    onChange({ ...diagramRef.current, participants: next });
  }

  function deleteSelected() {
    if (selectedIds.size === 0) return;
    onChange({
      ...diagram,
      participants: diagram.participants.filter(p => !selectedIds.has(p.id)),
      messages: diagram.messages.filter(m =>
        !selectedIds.has(m.id) && !selectedIds.has(m.from) && !selectedIds.has(m.to),
      ),
    });
    onSelectMany(new Set());
  }

  return (
    <div className="sequence-canvas-wrap" onDragOver={handleDragOver} onDrop={handleDrop}>
      <svg
        ref={svgRef}
        width={totalWidth}
        height={totalHeight}
        className="sequence-canvas"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected(); }}
        onMouseLeave={() => setHoverId(null)}
      >
        <defs>
          <marker id="arrow-default" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L9,3 z" fill="var(--text)" />
          </marker>
          <marker id="arrow-accent" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L9,3 z" fill="var(--accent)" />
          </marker>
        </defs>

        {/* Lifelines */}
        {diagram.participants.map((p, i) => (
          <line
            key={`lifeline-${p.id}`}
            x1={participantX(i)} y1={CANVAS_PADDING + PARTICIPANT_HEIGHT}
            x2={participantX(i)} y2={totalHeight - CANVAS_PADDING}
            stroke="var(--border)" strokeWidth={1} strokeDasharray="4,4"
          />
        ))}

        {/* Participants */}
        {diagram.participants.map((p, i) => {
          const cx = participantX(i);
          const isSelected = selectedIds.has(p.id);
          const isHover = hoverId === p.id;
          return (
            <g
              key={p.id}
              onMouseEnter={() => setHoverId(p.id)}
              onMouseLeave={() => setHoverId(null)}
              style={{ cursor: 'grab' }}
            >
              <rect
                x={cx - PARTICIPANT_WIDTH / 2} y={CANVAS_PADDING}
                width={PARTICIPANT_WIDTH} height={PARTICIPANT_HEIGHT}
                rx={4}
                fill={isSelected ? 'var(--accent)' : 'var(--editor-bg)'}
                stroke={isSelected ? 'var(--accent)' : 'var(--border)'}
                strokeWidth={isSelected ? 2 : 1}
                onMouseDown={e => handleParticipantMouseDown(e, p.id)}
                onDoubleClick={() => setEditingId(p.id)}
              />
              {editingId === p.id ? (
                <InlineRename
                  x={cx - PARTICIPANT_WIDTH / 2 + 4}
                  y={CANVAS_PADDING + PARTICIPANT_HEIGHT / 2 - 11}
                  width={PARTICIPANT_WIDTH - 8}
                  height={22}
                  value={p.name}
                  fontSize={12}
                  onCommit={name => {
                    setEditingId(null);
                    if (name && name !== p.name) {
                      onChange({
                        ...diagramRef.current,
                        participants: diagramRef.current.participants.map(x => x.id === p.id ? { ...x, name } : x),
                      });
                    }
                  }}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <text
                  x={cx} y={CANVAS_PADDING + PARTICIPANT_HEIGHT / 2 + 5}
                  textAnchor="middle" fontSize={12}
                  fill={isSelected ? 'white' : 'var(--text)'}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {p.name.length > 12 ? p.name.slice(0, 11) + '…' : p.name}
                </text>
              )}

              {/* Hover handle: drag to another participant to create a message */}
              {(isHover || isSelected) && !linking && (
                <circle
                  cx={cx}
                  cy={CANVAS_PADDING + PARTICIPANT_HEIGHT + 12}
                  r={5}
                  className="link-handle"
                  fill="var(--accent)"
                  stroke="white"
                  strokeWidth={1.5}
                  style={{ cursor: 'crosshair' }}
                  onMouseDown={e => startLinkDrag(e, p.id)}
                />
              )}
            </g>
          );
        })}

        {/* In-progress link drag */}
        {linking && (() => {
          const fromIdx = getParticipantIndex(linking.fromId);
          if (fromIdx < 0) return null;
          const x1 = participantX(fromIdx);
          const y1 = CANVAS_PADDING + PARTICIPANT_HEIGHT + 12;
          return (
            <line
              x1={x1} y1={y1}
              x2={linking.cursorX} y2={linking.cursorY}
              stroke="var(--accent)" strokeWidth={2} strokeDasharray="4,3"
              pointerEvents="none"
            />
          );
        })()}

        {/* Groups — bordered rectangles around the message rows they contain.
            Each group is drawn behind the messages with a label tab on top-left. */}
        {(diagram.groups ?? []).map(g => {
          const memberIdxs = g.messageIds
            .map(id => diagram.messages.findIndex(m => m.id === id))
            .filter(i => i >= 0);
          if (memberIdxs.length === 0) return null;
          const minIdx = Math.min(...memberIdxs);
          const maxIdx = Math.max(...memberIdxs);
          const yTop = CANVAS_PADDING + PARTICIPANT_HEIGHT + (minIdx + 1) * ROW_HEIGHT - 28;
          const yBot = CANVAS_PADDING + PARTICIPANT_HEIGHT + (maxIdx + 1) * ROW_HEIGHT + 14;
          const isSelected = selectedIds.has(g.id);
          const groupColor =
            g.type === 'alt' ? '#9333ea' :
            g.type === 'opt' ? '#0891b2' :
            g.type === 'loop' ? '#16a34a' :
            g.type === 'critical' ? '#dc2626' :
            '#6b7280';
          const x = CANVAS_PADDING - 12;
          const w = totalWidth - CANVAS_PADDING * 2 + 24;
          const labelText = `${g.type}${g.label ? ` [${g.label}]` : ''}`;
          return (
            <g
              key={g.id}
              onMouseDown={e => { e.stopPropagation(); onSelect(g.id, { additive: e.shiftKey }); }}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={x} y={yTop} width={w} height={yBot - yTop} rx={4}
                fill={isSelected ? `${groupColor}10` : 'transparent'}
                stroke={groupColor}
                strokeWidth={isSelected ? 2 : 1.2}
                strokeDasharray={isSelected ? undefined : '4,3'}
                pointerEvents="visible"
                fillOpacity={isSelected ? 1 : 0.7}
              />
              <rect
                x={x} y={yTop} width={labelText.length * 7 + 12} height={18}
                fill={groupColor}
              />
              <text
                x={x + 6} y={yTop + 13}
                fill="#fff"
                fontSize={10} fontWeight={600}
                style={{ pointerEvents: 'none', userSelect: 'none' }}
              >
                {labelText}
              </text>
            </g>
          );
        })}

        {/* Messages */}
        {diagram.messages.map((msg, idx) => {
          const fromIdx = getParticipantIndex(msg.from);
          const toIdx = getParticipantIndex(msg.to);
          if (fromIdx < 0 || toIdx < 0) return null;
          const x1 = participantX(fromIdx);
          const x2 = participantX(toIdx);
          const y = CANVAS_PADDING + PARTICIPANT_HEIGHT + (idx + 1) * ROW_HEIGHT;
          const isSelected = selectedIds.has(msg.id);
          const isDashed = msg.style.includes('--');
          return (
            <g key={msg.id} onMouseDown={e => handleMessageMouseDown(e, msg.id)} style={{ cursor: 'pointer' }}>
              <line
                x1={x1} y1={y} x2={x2} y2={y}
                stroke={isSelected ? 'var(--accent)' : 'var(--text)'}
                strokeWidth={isSelected ? 2 : 1.5}
                strokeDasharray={isDashed ? '5,3' : undefined}
                markerEnd={`url(#${isSelected ? 'arrow-accent' : 'arrow-default'})`}
              />
              <text
                x={(x1 + x2) / 2} y={y - 8}
                textAnchor="middle" fontSize={11}
                fill={isSelected ? 'var(--accent)' : 'var(--text)'}
                style={{ userSelect: 'none' }}
              >
                {msg.label}
              </text>
              <line x1={x1} y1={y} x2={x2} y2={y} stroke="transparent" strokeWidth={12} />
            </g>
          );
        })}

        {/* Notes — rendered as yellow rectangles beneath the message timeline.
            Each note is anchored to its participant column with a small leader. */}
        {notes.map((note, ni) => {
          const idx = getParticipantIndex(note.participantId);
          if (idx < 0) return null;
          const y = CANVAS_PADDING + PARTICIPANT_HEIGHT + (diagram.messages.length + 1) * ROW_HEIGHT + ni * NOTE_ROW_HEIGHT + 12;
          let x: number, w: number;
          if (note.side === 'over') {
            const others = (note.overParticipantIds ?? []).map(id => getParticipantIndex(id)).filter(i => i >= 0);
            const all = [idx, ...others];
            const minI = Math.min(...all);
            const maxI = Math.max(...all);
            x = participantX(minI) - 70;
            w = (participantX(maxI) + 70) - x;
          } else if (note.side === 'left') {
            x = participantX(idx) - 150;
            w = 130;
          } else { // right
            x = participantX(idx) + 20;
            w = 130;
          }
          const isSelected = selectedIds.has(note.id);
          const fill = note.color || '#FEF3C7';
          const stroke = isSelected ? 'var(--accent)' : '#CA8A04';
          const text = note.text || '(empty note)';
          const truncated = text.length > 40 ? text.slice(0, 39) + '…' : text;
          return (
            <g
              key={note.id}
              onMouseDown={e => { e.stopPropagation(); onSelect(note.id, { additive: e.shiftKey }); }}
              style={{ cursor: 'pointer' }}
            >
              <path
                d={`M ${x} ${y} L ${x + w - 8} ${y} L ${x + w} ${y + 8} L ${x + w} ${y + 32} L ${x} ${y + 32} Z`}
                fill={fill}
                stroke={stroke}
                strokeWidth={isSelected ? 2 : 1}
              />
              <text
                x={x + 8} y={y + 20}
                fontSize={11}
                fill="var(--text)"
                style={{ pointerEvents: 'none', userSelect: 'none' }}
              >
                {truncated}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
