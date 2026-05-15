// packages/plantpad/frontend/src/components/visual/SequenceCanvas.tsx
import { useRef } from 'react';
import type { SequenceDiagram, SequenceParticipant, SequenceMessage } from '../../lib/visualModel';

const PARTICIPANT_WIDTH = 120;
const PARTICIPANT_HEIGHT = 40;
const COLUMN_GAP = 80;
const ROW_HEIGHT = 50;
const CANVAS_PADDING = 40;

interface Props {
  diagram: SequenceDiagram;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (diagram: SequenceDiagram) => void;
}

export function SequenceCanvas({ diagram, selectedId, onSelect, onChange }: Props) {
  const dragState = useRef<{ participantId: string; startX: number; startIndex: number; snapshot: typeof diagram.participants } | null>(null);

  const totalWidth = diagram.participants.length * (PARTICIPANT_WIDTH + COLUMN_GAP) + CANVAS_PADDING * 2;
  const totalHeight = CANVAS_PADDING * 2 + PARTICIPANT_HEIGHT + diagram.messages.length * ROW_HEIGHT + 40;

  function participantX(index: number): number {
    return CANVAS_PADDING + index * (PARTICIPANT_WIDTH + COLUMN_GAP) + PARTICIPANT_WIDTH / 2;
  }

  function getParticipantIndex(id: string): number {
    return diagram.participants.findIndex(p => p.id === id);
  }

  function handleParticipantMouseDown(e: React.MouseEvent, participantId: string) {
    e.stopPropagation();
    onSelect(participantId);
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
    onSelect(messageId);
  }

  function deleteSelected() {
    if (!selectedId) return;
    if (diagram.participants.some(p => p.id === selectedId)) {
      onChange({ ...diagram, participants: diagram.participants.filter(p => p.id !== selectedId) });
    } else if (diagram.messages.some(m => m.id === selectedId)) {
      onChange({ ...diagram, messages: diagram.messages.filter(m => m.id !== selectedId) });
    }
  }

  return (
    <div className="sequence-canvas-wrap">
      <svg
        width={totalWidth}
        height={totalHeight}
        className="sequence-canvas"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected(); }}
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
          const isSelected = selectedId === p.id;
          return (
            <g key={p.id} onMouseDown={e => handleParticipantMouseDown(e, p.id)} style={{ cursor: 'grab' }}>
              <rect
                x={cx - PARTICIPANT_WIDTH / 2} y={CANVAS_PADDING}
                width={PARTICIPANT_WIDTH} height={PARTICIPANT_HEIGHT}
                rx={4}
                fill={isSelected ? 'var(--accent)' : 'var(--editor-bg)'}
                stroke={isSelected ? 'var(--accent)' : 'var(--border)'}
                strokeWidth={isSelected ? 2 : 1}
              />
              <text
                x={cx} y={CANVAS_PADDING + PARTICIPANT_HEIGHT / 2 + 5}
                textAnchor="middle" fontSize={12}
                fill={isSelected ? 'white' : 'var(--text)'}
                style={{ userSelect: 'none' }}
              >
                {p.name.length > 12 ? p.name.slice(0, 11) + '…' : p.name}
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
          const isSelected = selectedId === msg.id;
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
              {/* invisible hit zone */}
              <line x1={x1} y1={y} x2={x2} y2={y} stroke="transparent" strokeWidth={12} />
            </g>
          );
        })}

      </svg>
    </div>
  );
}
