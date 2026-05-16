import type { StateDiagram, StateNode, StateTransition, StateNodeKind } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { GraphCanvas, type NodeSpec } from './GraphCanvas';

interface Props {
  diagram: StateDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: StateDiagram) => void;
  snapToGrid?: boolean;
  beginTransaction?: () => void;
  endTransaction?: () => void;
}

const STATE_KINDS: Array<{ kind: string; label: string; icon?: string }> = [
  { kind: 'state', label: 'State', icon: '▭' },
  { kind: 'choice', label: 'Choice', icon: '◆' },
  { kind: 'fork', label: 'Fork', icon: '━' },
  { kind: 'join', label: 'Join', icon: '━' },
  { kind: 'start', label: 'Start', icon: '●' },
  { kind: 'stop', label: 'Stop', icon: '⊙' },
];

const STATE_W = 150;
const STATE_H = 50;
const TERM = 32;
const CHOICE = 50;
const BAR = 100;

export const STATE_PALETTE_MIME = 'application/x-plantpad-state';

function stateSpec(kind: string): NodeSpec {
  if (kind === 'start' || kind === 'stop') return {
    width: TERM, height: TERM,
    render: ({ x, y, selected }) => (
      <>
        <circle cx={x + TERM / 2} cy={y + TERM / 2} r={TERM / 2 - 2}
          fill="var(--text)"
          stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 3 : 1} />
        {kind === 'stop' && (
          <circle cx={x + TERM / 2} cy={y + TERM / 2} r={TERM / 2 - 6}
            fill="var(--bg)" stroke="var(--text)" strokeWidth={1} />
        )}
      </>
    ),
  };
  if (kind === 'choice') return {
    width: CHOICE, height: CHOICE,
    render: ({ x, y, selected }) => (
      <polygon
        points={`${x + CHOICE / 2},${y} ${x + CHOICE},${y + CHOICE / 2} ${x + CHOICE / 2},${y + CHOICE} ${x},${y + CHOICE / 2}`}
        fill="var(--editor-bg, #fff)"
        stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 2 : 1.5} />
    ),
  };
  if (kind === 'fork' || kind === 'join') return {
    width: BAR, height: 10,
    render: ({ x, y, selected }) => (
      <rect x={x} y={y} width={BAR} height={10} rx={2}
        fill={selected ? 'var(--accent)' : 'var(--text)'}
        stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={1} />
    ),
  };
  // state
  return {
    width: STATE_W, height: STATE_H,
    render: ({ node, x, y, selected }) => (
      <>
        <rect x={x} y={y} width={STATE_W} height={STATE_H} rx={10}
          fill={selected ? 'var(--accent)' : 'var(--editor-bg, #fff)'}
          stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 2 : 1} />
        <text x={x + STATE_W / 2} y={y + STATE_H / 2 + 4}
          textAnchor="middle" fontSize={12} fontWeight="600"
          fill={selected ? 'white' : 'var(--text)'} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label.length > 18 ? node.label.slice(0, 17) + '…' : node.label || 'State'}
        </text>
      </>
    ),
  };
}

export function StateCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange, snapToGrid, beginTransaction, endTransaction }: Props) {
  return (
    <GraphCanvas
      nodes={diagram.nodes}
      edges={diagram.transitions}
      selectedIds={selectedIds}
      onSelect={onSelect}
      onSelectMany={onSelectMany}
      onNodesChange={(nodes) => onChange({ ...diagram, nodes: nodes as StateNode[] })}
      onEdgesChange={(edges) => onChange({ ...diagram, transitions: edges as StateTransition[] })}
      specOf={stateSpec}
      paletteMime={STATE_PALETTE_MIME}
      onCreateEdge={(from, to) => ({ id: makeId(), from, to })}
      onCreateNodeFromKind={(kind, x, y): StateNode => {
        const k = kind as StateNodeKind;
        const label = k === 'state' ? `State${diagram.nodes.length + 1}` : '';
        return { id: makeId(), kind: k, label, x, y };
      }}
      snapToGrid={snapToGrid}
      beginTransaction={beginTransaction}
      endTransaction={endTransaction}
      availableKinds={STATE_KINDS}
      className="state-canvas-wrap"
    />
  );
}
