import type { ActivityDiagram, ActivityNode, ActivityEdge, ActivityNodeKind } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { GraphCanvas, type NodeSpec } from './GraphCanvas';

interface Props {
  diagram: ActivityDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: ActivityDiagram) => void;
  snapToGrid?: boolean;
  beginTransaction?: () => void;
  endTransaction?: () => void;
}

const ACTION_W = 160;
const ACTION_H = 50;
const DECISION = 80;
const TERM = 36;
const BAR_W = 120;
const BAR_H = 10;

export const ACTIVITY_PALETTE_MIME = 'application/x-plantpad-activity';

function activitySpec(kind: string): NodeSpec {
  if (kind === 'start' || kind === 'stop') return {
    width: TERM, height: TERM,
    hasHandles: kind === 'start',  // stop has no outgoing
    render: ({ x, y, selected }) => (
      <circle cx={x + TERM / 2} cy={y + TERM / 2} r={TERM / 2 - 2}
        fill={kind === 'stop' ? 'var(--text)' : 'var(--editor-bg, #fff)'}
        stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 3 : 2} />
    ),
  };
  if (kind === 'fork' || kind === 'join') return {
    width: BAR_W, height: BAR_H,
    render: ({ x, y, selected }) => (
      <rect x={x} y={y} width={BAR_W} height={BAR_H} rx={2}
        fill={selected ? 'var(--accent)' : 'var(--text)'}
        stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={1} />
    ),
  };
  if (kind === 'decision' || kind === 'merge') return {
    width: DECISION, height: DECISION,
    render: ({ node, x, y, selected }) => (
      <>
        <polygon
          points={`${x + DECISION / 2},${y} ${x + DECISION},${y + DECISION / 2} ${x + DECISION / 2},${y + DECISION} ${x},${y + DECISION / 2}`}
          fill={selected ? 'var(--accent)' : 'var(--editor-bg, #fff)'}
          stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 2 : 1.5} />
        <text x={x + DECISION / 2} y={y + DECISION / 2 + 4}
          textAnchor="middle" fontSize={11}
          fill={selected ? 'white' : 'var(--text)'} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label.length > 10 ? node.label.slice(0, 9) + '…' : node.label}
        </text>
      </>
    ),
    labelRegion: { x: 8, y: DECISION / 2 - 11, w: DECISION - 16, h: 22 },
  };
  if (kind === 'note') return {
    width: ACTION_W, height: 40,
    render: ({ node, x, y, selected }) => (
      <>
        <path
          d={`M ${x} ${y} L ${x + ACTION_W - 10} ${y} L ${x + ACTION_W} ${y + 10} L ${x + ACTION_W} ${y + 40} L ${x} ${y + 40} Z`}
          fill="#FEF3C7"
          stroke={selected ? 'var(--accent)' : '#CA8A04'} strokeWidth={selected ? 2 : 1} />
        <text x={x + 8} y={y + 24} fontSize={11} fill="var(--text)" style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label.length > 24 ? node.label.slice(0, 23) + '…' : node.label}
        </text>
      </>
    ),
  };
  // action
  return {
    width: ACTION_W, height: ACTION_H,
    render: ({ node, x, y, selected }) => (
      <>
        <rect x={x} y={y} width={ACTION_W} height={ACTION_H} rx={ACTION_H / 2}
          fill={selected ? 'var(--accent)' : 'var(--editor-bg, #fff)'}
          stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 2 : 1} />
        <text x={x + ACTION_W / 2} y={y + ACTION_H / 2 + 4}
          textAnchor="middle" fontSize={12} fontWeight="500"
          fill={selected ? 'white' : 'var(--text)'} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label.length > 22 ? node.label.slice(0, 21) + '…' : node.label || 'Action'}
        </text>
      </>
    ),
  };
}

const ACTIVITY_KINDS: Array<{ kind: string; label: string; icon?: string }> = [
  { kind: 'action', label: 'Action', icon: '▭' },
  { kind: 'decision', label: 'Decision', icon: '◆' },
  { kind: 'merge', label: 'Merge', icon: '◇' },
  { kind: 'start', label: 'Start', icon: '●' },
  { kind: 'stop', label: 'Stop', icon: '⊙' },
  { kind: 'note', label: 'Note', icon: '📝' },
];

export function ActivityCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange, snapToGrid, beginTransaction, endTransaction }: Props) {
  return (
    <GraphCanvas
      nodes={diagram.nodes}
      edges={diagram.edges}
      selectedIds={selectedIds}
      onSelect={onSelect}
      onSelectMany={onSelectMany}
      onNodesChange={(nodes) => onChange({ ...diagram, nodes: nodes as ActivityNode[] })}
      onEdgesChange={(edges) => onChange({ ...diagram, edges: edges as ActivityEdge[] })}
      specOf={activitySpec}
      paletteMime={ACTIVITY_PALETTE_MIME}
      onCreateEdge={(from, to) => ({ id: makeId(), from, to })}
      onCreateNodeFromKind={(kind, x, y): ActivityNode => {
        const k = kind as ActivityNodeKind;
        const label = k === 'action' ? `Action ${diagram.nodes.length + 1}` :
                      k === 'decision' ? 'Decision?' :
                      k === 'note' ? 'Note' : '';
        return { id: makeId(), kind: k, label, x, y };
      }}
      snapToGrid={snapToGrid}
      beginTransaction={beginTransaction}
      endTransaction={endTransaction}
      availableKinds={ACTIVITY_KINDS}
      className="activity-canvas-wrap"
    />
  );
}
