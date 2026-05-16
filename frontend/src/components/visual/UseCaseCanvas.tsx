import type { UseCaseDiagram, UseCaseNode, UseCaseLink, UseCaseNodeKind, UseCaseLinkKind } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { GraphCanvas, type NodeSpec, type EdgeStyle } from './GraphCanvas';

interface Props {
  diagram: UseCaseDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: UseCaseDiagram) => void;
  linkKind: UseCaseLinkKind;
  snapToGrid?: boolean;
  beginTransaction?: () => void;
  endTransaction?: () => void;
}

const USECASE_KINDS: Array<{ kind: string; label: string; icon?: string }> = [
  { kind: 'actor', label: 'Actor', icon: '☺' },
  { kind: 'usecase', label: 'Use case', icon: '⬭' },
  { kind: 'boundary', label: 'Boundary', icon: '▢' },
];

const ACTOR_W = 60;
const ACTOR_H = 90;
const USECASE_W = 150;
const USECASE_H = 60;
const BOUNDARY_W = 240;
const BOUNDARY_H = 200;

export const USECASE_PALETTE_MIME = 'application/x-plantpad-usecase';

function useCaseSpec(kind: string): NodeSpec {
  if (kind === 'actor') return {
    width: ACTOR_W, height: ACTOR_H,
    render: ({ node, x, y, selected }) => {
      const stroke = selected ? 'var(--accent)' : 'var(--text)';
      const cx = x + ACTOR_W / 2;
      return (
        <>
          {/* head */}
          <circle cx={cx} cy={y + 14} r={10} fill="var(--editor-bg, #fff)" stroke={stroke} strokeWidth={selected ? 2 : 1.5} />
          {/* body */}
          <line x1={cx} y1={y + 24} x2={cx} y2={y + 56} stroke={stroke} strokeWidth={selected ? 2 : 1.5} />
          {/* arms */}
          <line x1={cx - 16} y1={y + 36} x2={cx + 16} y2={y + 36} stroke={stroke} strokeWidth={selected ? 2 : 1.5} />
          {/* legs */}
          <line x1={cx} y1={y + 56} x2={cx - 14} y2={y + 76} stroke={stroke} strokeWidth={selected ? 2 : 1.5} />
          <line x1={cx} y1={y + 56} x2={cx + 14} y2={y + 76} stroke={stroke} strokeWidth={selected ? 2 : 1.5} />
          <text x={cx} y={y + ACTOR_H - 2} textAnchor="middle" fontSize={11} fontWeight="500"
            fill="var(--text)" style={{ pointerEvents: 'none', userSelect: 'none' }}>
            {node.label.length > 12 ? node.label.slice(0, 11) + '…' : node.label}
          </text>
        </>
      );
    },
    labelRegion: { x: -10, y: ACTOR_H - 14, w: ACTOR_W + 20, h: 18 },
  };
  if (kind === 'boundary') return {
    width: BOUNDARY_W, height: BOUNDARY_H,
    render: ({ node, x, y, selected }) => (
      <>
        <rect x={x} y={y} width={BOUNDARY_W} height={BOUNDARY_H} rx={6}
          fill="transparent"
          stroke={selected ? 'var(--accent)' : 'var(--text-3)'} strokeWidth={selected ? 2 : 1} strokeDasharray="6,4" />
        <text x={x + 10} y={y + 16} fontSize={11} fontWeight="600"
          fill={selected ? 'var(--accent)' : 'var(--text-2)'} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label}
        </text>
      </>
    ),
    labelRegion: { x: 6, y: 4, w: BOUNDARY_W - 12, h: 18 },
  };
  // usecase (oval)
  return {
    width: USECASE_W, height: USECASE_H,
    render: ({ node, x, y, selected }) => (
      <>
        <ellipse cx={x + USECASE_W / 2} cy={y + USECASE_H / 2} rx={USECASE_W / 2} ry={USECASE_H / 2}
          fill={selected ? 'var(--accent)' : 'var(--editor-bg, #fff)'}
          stroke={selected ? 'var(--accent)' : 'var(--text)'} strokeWidth={selected ? 2 : 1.5} />
        <text x={x + USECASE_W / 2} y={y + USECASE_H / 2 + 4}
          textAnchor="middle" fontSize={12}
          fill={selected ? 'white' : 'var(--text)'} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          {node.label.length > 18 ? node.label.slice(0, 17) + '…' : node.label || 'Use case'}
        </text>
      </>
    ),
  };
}

export function UseCaseCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange, linkKind, snapToGrid, beginTransaction, endTransaction }: Props) {
  function edgeStyleOf(edge: UseCaseLink): EdgeStyle {
    if (edge.kind === 'include' || edge.kind === 'extend') return { dasharray: '5,3', markerEnd: 'url(#graph-arrow-open)' };
    if (edge.kind === 'generalization') return { markerEnd: 'url(#graph-arrow-triangle)' };
    return { markerEnd: 'url(#graph-arrow-open)' };
  }
  return (
    <GraphCanvas
      nodes={diagram.nodes}
      edges={diagram.links.map(l => ({ ...l, label: l.label ?? (l.kind === 'include' ? '<<include>>' : l.kind === 'extend' ? '<<extend>>' : undefined) }))}
      selectedIds={selectedIds}
      onSelect={onSelect}
      onSelectMany={onSelectMany}
      onNodesChange={(nodes) => onChange({ ...diagram, nodes: nodes as UseCaseNode[] })}
      onEdgesChange={(edges) => onChange({ ...diagram, links: edges.map(e => ({ ...e, kind: diagram.links.find(l => l.id === e.id)?.kind ?? linkKind })) as UseCaseLink[] })}
      specOf={useCaseSpec}
      paletteMime={USECASE_PALETTE_MIME}
      onCreateEdge={(from, to) => ({ id: makeId(), from, to, kind: linkKind })}
      onCreateNodeFromKind={(kind, x, y): UseCaseNode => {
        const k = kind as UseCaseNodeKind;
        const label = k === 'actor' ? 'User' : k === 'boundary' ? 'System' : 'Use case';
        return { id: makeId(), kind: k, label, x, y };
      }}
      edgeStyleOf={e => edgeStyleOf(e as UseCaseLink)}
      snapToGrid={snapToGrid}
      beginTransaction={beginTransaction}
      endTransaction={endTransaction}
      availableKinds={USECASE_KINDS}
      className="usecase-canvas-wrap"
    />
  );
}
