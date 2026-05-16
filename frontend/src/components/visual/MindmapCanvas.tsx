import { useState, useRef } from 'react';
import type { MindmapDiagram, MindmapNode } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';

interface Props {
  diagram: MindmapDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onChange: (diagram: MindmapDiagram) => void;
}

const NODE_HEIGHT = 32;
const NODE_GAP_Y = 10;
const NODE_GAP_X = 60;
const NODE_PADDING_X = 14;
const ROOT_X = 480; // root sits roughly in the middle

// Compute layout: depth-first, right-side first, left-side second.
function layout(diagram: MindmapDiagram) {
  const positions = new Map<string, { x: number; y: number; width: number }>();
  const childrenOf = new Map<string | null, MindmapNode[]>();
  for (const n of diagram.nodes) {
    const arr = childrenOf.get(n.parent) ?? [];
    arr.push(n);
    childrenOf.set(n.parent, arr);
  }

  // Width estimate: ~9px per char, clamped.
  function widthOf(label: string) { return Math.max(80, Math.min(220, label.length * 9 + NODE_PADDING_X * 2)); }

  let cursorY = 40;
  function place(node: MindmapNode, depth: number, side: 'right' | 'left') {
    const children = (childrenOf.get(node.id) ?? []).filter(c => (c.side ?? side) === side);
    const startY = cursorY;
    // Place children first (so node y can be centered against children block)
    if (children.length > 0) {
      for (const c of children) place(c, depth + 1, side);
    } else {
      cursorY += NODE_HEIGHT + NODE_GAP_Y;
    }
    const endY = cursorY;
    const w = widthOf(node.label);
    const centerY = children.length > 0 ? (positions.get(children[0].id)!.y + positions.get(children[children.length - 1].id)!.y) / 2 : startY;
    const x = side === 'right' ? ROOT_X + depth * (NODE_GAP_X + 150) : ROOT_X - depth * (NODE_GAP_X + 150) - w;
    positions.set(node.id, { x, y: centerY, width: w });
    void endY;
  }

  const root = diagram.nodes.find(n => n.parent === null);
  if (root) {
    // Place right-side children first, then left-side.
    const rightChildren = (childrenOf.get(root.id) ?? []).filter(c => (c.side ?? 'right') === 'right');
    const leftChildren = (childrenOf.get(root.id) ?? []).filter(c => (c.side ?? 'right') === 'left');
    cursorY = 40;
    for (const c of rightChildren) place(c, 1, 'right');
    const rightBottom = cursorY;
    cursorY = 40;
    for (const c of leftChildren) place(c, 1, 'left');
    const leftBottom = cursorY;
    const rootW = widthOf(root.label);
    const allKids = [...rightChildren, ...leftChildren].map(c => positions.get(c.id)!.y);
    const rootY = allKids.length > 0 ? (Math.min(...allKids) + Math.max(...allKids)) / 2 : 40;
    positions.set(root.id, { x: ROOT_X - rootW / 2, y: rootY, width: rootW });
    void rightBottom; void leftBottom;
  }
  return positions;
}

export function MindmapCanvas({ diagram, selectedIds, onSelect, onChange }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const positions = layout(diagram);
  const allXs = Array.from(positions.values()).map(p => p.x);
  const allYs = Array.from(positions.values()).map(p => p.y);
  const minX = Math.min(0, ...allXs);
  const totalWidth = Math.max(1000, (Math.max(...allXs, 0) + 250) - minX + 80);
  const totalHeight = Math.max(600, Math.max(...allYs, 0) + 80);
  const offsetX = -minX + 40;
  const editRef = useRef<HTMLInputElement>(null);

  function addChild(parentId: string) {
    const parent = diagram.nodes.find(n => n.id === parentId);
    if (!parent) return;
    const id = makeId();
    const side = parent.parent === null
      ? (diagram.nodes.filter(n => n.parent === parentId && (n.side ?? 'right') === 'right').length <=
         diagram.nodes.filter(n => n.parent === parentId && n.side === 'left').length ? 'right' : 'left')
      : parent.side ?? 'right';
    const newNode: MindmapNode = { id, label: 'New idea', depth: parent.depth + 1, parent: parentId, side };
    onChange({ ...diagram, nodes: [...diagram.nodes, newNode] });
    setEditingId(id);
  }

  function deleteNode(id: string) {
    if (diagram.nodes.find(n => n.id === id)?.parent === null) return; // can't delete root
    // Remove node + all descendants
    const toRemove = new Set<string>();
    function collect(nodeId: string) {
      toRemove.add(nodeId);
      diagram.nodes.filter(c => c.parent === nodeId).forEach(c => collect(c.id));
    }
    collect(id);
    onChange({ ...diagram, nodes: diagram.nodes.filter(n => !toRemove.has(n.id)) });
  }

  function renameNode(id: string, label: string) {
    onChange({ ...diagram, nodes: diagram.nodes.map(n => n.id === id ? { ...n, label } : n) });
  }

  function toggleSide(id: string) {
    const node = diagram.nodes.find(n => n.id === id);
    if (!node || node.parent === null) return;
    const newSide: 'left' | 'right' = (node.side === 'left' ? 'right' : 'left');
    // Flip this node and all descendants
    const sideOf: Record<string, 'left' | 'right'> = {};
    function walk(nid: string, s: 'left' | 'right') {
      sideOf[nid] = s;
      diagram.nodes.filter(c => c.parent === nid).forEach(c => walk(c.id, s));
    }
    walk(id, newSide);
    onChange({ ...diagram, nodes: diagram.nodes.map(n => sideOf[n.id] ? { ...n, side: sideOf[n.id] } : n) });
  }

  // Colours by depth so the mind map looks alive.
  const PALETTE = ['#06485A', '#0B8EA0', '#E96B2C', '#22C55E', '#8B5CF6', '#F59E0B'];

  return (
    <div className="graph-canvas-wrap mindmap-canvas-wrap">
      <svg width={totalWidth} height={totalHeight} className="graph-canvas" onMouseDown={() => { onSelect(null); setEditingId(null); }}>
        {/* Edges from each node to its children */}
        {diagram.nodes.map(node => {
          const p = positions.get(node.id);
          if (!p) return null;
          return diagram.nodes.filter(c => c.parent === node.id).map(child => {
            const cp = positions.get(child.id);
            if (!cp) return null;
            const side = child.side ?? 'right';
            const startX = side === 'right' ? p.x + p.width + offsetX : p.x + offsetX;
            const endX = side === 'right' ? cp.x + offsetX : cp.x + cp.width + offsetX;
            const midX = (startX + endX) / 2;
            const color = PALETTE[(child.depth - 1) % PALETTE.length];
            const d = `M ${startX} ${p.y + NODE_HEIGHT / 2} C ${midX} ${p.y + NODE_HEIGHT / 2}, ${midX} ${cp.y + NODE_HEIGHT / 2}, ${endX} ${cp.y + NODE_HEIGHT / 2}`;
            return <path key={`${node.id}-${child.id}`} d={d} stroke={color} strokeWidth={2} fill="none" />;
          });
        })}

        {/* Nodes */}
        {diagram.nodes.map(node => {
          const p = positions.get(node.id);
          if (!p) return null;
          const selected = selectedIds.has(node.id);
          const isRoot = node.parent === null;
          const color = node.color ?? PALETTE[node.depth % PALETTE.length];
          return (
            <g
              key={node.id}
              onMouseDown={e => { e.stopPropagation(); onSelect(node.id, { additive: e.shiftKey }); }}
              onDoubleClick={() => setEditingId(node.id)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={p.x + offsetX} y={p.y}
                width={p.width} height={NODE_HEIGHT}
                rx={NODE_HEIGHT / 2}
                fill={isRoot ? color : (selected ? color : 'var(--editor-bg, #fff)')}
                stroke={color}
                strokeWidth={selected ? 3 : 2}
              />
              {editingId === node.id ? (
                <foreignObject x={p.x + offsetX + 6} y={p.y + 4} width={p.width - 12} height={NODE_HEIGHT - 8}>
                  <input
                    ref={editRef}
                    autoFocus
                    defaultValue={node.label}
                    onBlur={e => { renameNode(node.id, e.currentTarget.value.trim() || node.label); setEditingId(null); }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') { renameNode(node.id, (e.currentTarget as HTMLInputElement).value.trim() || node.label); setEditingId(null); }
                      else if (e.key === 'Escape') setEditingId(null);
                      e.stopPropagation();
                    }}
                    style={{
                      width: '100%', height: '100%', boxSizing: 'border-box',
                      border: '1px solid var(--accent)', borderRadius: 3, padding: '2px 4px',
                      font: 'inherit', fontSize: 13, fontWeight: 600, textAlign: 'center',
                      background: 'var(--bg)', color: 'var(--text)', outline: 'none',
                    }}
                  />
                </foreignObject>
              ) : (
                <text
                  x={p.x + offsetX + p.width / 2}
                  y={p.y + NODE_HEIGHT / 2 + 5}
                  textAnchor="middle" fontSize={13} fontWeight={isRoot ? 700 : 600}
                  fill={isRoot || selected ? '#fff' : 'var(--text)'}
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  {node.label.length > 26 ? node.label.slice(0, 25) + '…' : node.label}
                </text>
              )}

              {/* + button on hover/selected */}
              {selected && (
                <>
                  <g
                    onMouseDown={e => { e.stopPropagation(); addChild(node.id); }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={p.x + offsetX + p.width + 14} cy={p.y + NODE_HEIGHT / 2} r={10}
                      fill="var(--accent)" stroke="white" strokeWidth={1.5} />
                    <text x={p.x + offsetX + p.width + 14} y={p.y + NODE_HEIGHT / 2 + 4}
                      textAnchor="middle" fontSize={14} fill="white" fontWeight="700" style={{ pointerEvents: 'none' }}>+</text>
                  </g>
                  {!isRoot && (
                    <>
                      <g
                        onMouseDown={e => { e.stopPropagation(); deleteNode(node.id); }}
                        style={{ cursor: 'pointer' }}
                      >
                        <circle cx={p.x + offsetX - 14} cy={p.y + NODE_HEIGHT / 2} r={10}
                          fill="#dc2626" stroke="white" strokeWidth={1.5} />
                        <text x={p.x + offsetX - 14} y={p.y + NODE_HEIGHT / 2 + 4}
                          textAnchor="middle" fontSize={14} fill="white" fontWeight="700" style={{ pointerEvents: 'none' }}>×</text>
                      </g>
                      <g
                        onMouseDown={e => { e.stopPropagation(); toggleSide(node.id); }}
                        style={{ cursor: 'pointer' }}
                      >
                        <circle cx={p.x + offsetX + p.width / 2} cy={p.y - 10} r={9}
                          fill="var(--panel)" stroke="var(--accent)" strokeWidth={1.5} />
                        <text x={p.x + offsetX + p.width / 2} y={p.y - 6}
                          textAnchor="middle" fontSize={11} fill="var(--accent)" style={{ pointerEvents: 'none' }}>⇄</text>
                      </g>
                    </>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
