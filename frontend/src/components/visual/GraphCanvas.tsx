// A generic node-edge SVG canvas used by activity / state / use-case diagrams.
// It abstracts the common interactions (drag, hover-handle linking, marquee,
// inline rename, snap-to-grid, multi-select) so each diagram type only has to
// describe how to render its nodes.

import { useEffect, useRef, useState, useCallback } from 'react';
import { makeId } from '../../lib/visualModel';
import { edgePath, parallelEdgeOffsets } from '../../lib/edgeRouting';
import { InlineRename } from './InlineRename';
import { snap, snapDelta, alignmentGuides, type Guide } from '../../lib/snap';

export interface GraphNode {
  id: string;
  label: string;
  x?: number;
  y?: number;
  kind: string;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  /** Optional manual bend point. When set, the edge routes through this point
   *  instead of the auto-computed orthogonal waypoint. */
  waypoint?: { x: number; y: number };
}

export interface NodeRenderProps {
  node: GraphNode;
  x: number;
  y: number;
  selected: boolean;
  hover: boolean;
  width: number;
  height: number;
}

export interface NodeSpec {
  /** Box width for this node kind. */
  width: number;
  /** Box height for this node kind. */
  height: number;
  /** Whether to expose connector handles for this kind (e.g. start/stop don't need both). */
  hasHandles?: boolean;
  /** SVG render. Mouse events on this element trigger drag/select. */
  render: (props: NodeRenderProps) => React.ReactNode;
  /** Optional: render the editable label region (defaults to a centered text). */
  labelRegion?: { x: number; y: number; w: number; h: number };
}

export interface EdgeStyle {
  /** SVG `stroke-dasharray` value, or undefined for solid. */
  dasharray?: string;
  /** SVG marker URLs */
  markerStart?: string;
  markerEnd?: string;
}

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onNodesChange: (nodes: GraphNode[]) => void;
  onEdgesChange: (edges: GraphEdge[]) => void;
  /** Per-kind shape + size info. */
  specOf: (kind: string) => NodeSpec;
  /** When user drags from a hover handle and drops on another node. */
  onCreateEdge: (fromId: string, toId: string) => GraphEdge;
  /** When user drops a palette item (kind) at a position. */
  onCreateNodeFromKind?: (kind: string, x: number, y: number) => GraphNode;
  /** The dataTransfer mime type the palette uses for THIS diagram (e.g. "application/x-plantpad-activity-kind"). */
  paletteMime: string;
  /** Edge styling per edge (kind, marker, etc.). */
  edgeStyleOf?: (edge: GraphEdge) => EdgeStyle;
  /** Optional defs (SVG markers). */
  svgDefs?: React.ReactNode;
  snapToGrid?: boolean;
  className?: string;
  /** Coalesce a sequence of edits (e.g. one drag = many mousemoves) into a
   *  single undo entry. Call at the start of the gesture. */
  beginTransaction?: () => void;
  /** Pair with beginTransaction at the end of the gesture. */
  endTransaction?: () => void;
  /** Available node kinds for the drag-to-empty quick-create menu. */
  availableKinds?: Array<{ kind: string; label: string; icon?: string }>;
}

export function GraphCanvas({
  nodes, edges,
  selectedIds, onSelect, onSelectMany,
  onNodesChange, onEdgesChange,
  specOf, onCreateEdge, onCreateNodeFromKind, paletteMime, edgeStyleOf, svgDefs,
  snapToGrid = true, className,
  beginTransaction, endTransaction,
  availableKinds,
}: Props) {
  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const edgesRef = useRef(edges); edgesRef.current = edges;
  const selectedIdsRef = useRef(selectedIds); selectedIdsRef.current = selectedIds;
  const svgRef = useRef<SVGSVGElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [linking, setLinking] = useState<{ fromId: string; cursorX: number; cursorY: number } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  // Quick-create popover state. Tracks SVG-local coords (for placing the new
  // node on the canvas) AND viewport coords (for positioning the menu DOM).
  const [quickCreate, setQuickCreate] = useState<{
    fromId: string; svgX: number; svgY: number; clientX: number; clientY: number;
  } | null>(null);

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  // Re-snap existing node positions when the user turns snap on.
  // Without this, dropping nodes with snap off and then enabling snap would
  // leave them off-grid until the user dragged each one.
  const prevSnapRef = useRef(snapToGrid);
  useEffect(() => {
    if (snapToGrid && !prevSnapRef.current) {
      const needs = nodesRef.current.some(n =>
        (n.x !== undefined && snap(n.x, true) !== n.x) ||
        (n.y !== undefined && snap(n.y, true) !== n.y));
      if (needs) {
        onNodesChange(nodesRef.current.map(n => ({
          ...n,
          x: n.x !== undefined ? snap(n.x, true) : n.x,
          y: n.y !== undefined ? snap(n.y, true) : n.y,
        })));
      }
    }
    prevSnapRef.current = snapToGrid;
  }, [snapToGrid, onNodesChange]);

  // Position fallback when node has no x/y.
  function getPos(node: GraphNode, index: number) {
    if (node.x !== undefined && node.y !== undefined) return { x: node.x, y: node.y };
    const cols = 4;
    const col = index % cols;
    const row = Math.floor(index / cols);
    return { x: 40 + col * 200, y: 40 + row * 160 };
  }

  const totalWidth = Math.max(800,
    nodes.length > 0
      ? Math.max(...nodes.map((n, i) => getPos(n, i).x + specOf(n.kind).width + 40))
      : 800);
  const totalHeight = Math.max(600,
    nodes.length > 0
      ? Math.max(...nodes.map((n, i) => getPos(n, i).y + specOf(n.kind).height + 40))
      : 600);

  const clientToSvg = useCallback((cx: number, cy: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    return { x: cx - r.left + svg.scrollLeft, y: cy - r.top + svg.scrollTop };
  }, []);

  function findNodeAt(x: number, y: number, exclude?: string): GraphNode | null {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.id === exclude) continue;
      const p = getPos(n, i);
      const s = specOf(n.kind);
      if (x >= p.x && x <= p.x + s.width && y >= p.y && y <= p.y + s.height) return n;
    }
    return null;
  }

  // — Drag from palette —
  function handleDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes(paletteMime)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }
  function handleDrop(e: React.DragEvent) {
    const kind = e.dataTransfer.getData(paletteMime);
    if (!kind || !onCreateNodeFromKind) return;
    e.preventDefault();
    const { x, y } = clientToSvg(e.clientX, e.clientY);
    const s = specOf(kind);
    const placedX = snap(Math.max(0, x - s.width / 2), snapToGrid);
    const placedY = snap(Math.max(0, y - s.height / 2), snapToGrid);
    const newNode = onCreateNodeFromKind(kind, placedX, placedY);
    onNodesChange([...nodesRef.current, newNode]);
  }

  // — Node drag (with multi-drag + smart alignment guides) —
  function handleNodeMouseDown(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    beginTransaction?.();
    const wasMulti = selectedIdsRef.current.has(id) && selectedIdsRef.current.size > 1;
    if (!wasMulti) onSelect(id, { additive: e.shiftKey });
    const moveIds = wasMulti ? Array.from(selectedIdsRef.current) : [id];
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startPositions: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n, idx) => { if (moveIds.includes(n.id)) startPositions[n.id] = getPos(n, idx); });
    let moved = false;

    // Boxes for nodes NOT being dragged — guides match against these.
    const draggedSet = new Set(moveIds);
    const otherBoxes = nodesRef.current
      .map((n, i) => {
        if (draggedSet.has(n.id)) return null;
        const p = getPos(n, i);
        const s = specOf(n.kind);
        return { x: p.x, y: p.y, w: s.width, h: s.height };
      })
      .filter((b): b is { x: number; y: number; w: number; h: number } => b !== null);

    // Anchor (the node the user actually grabbed) drives alignment.
    const anchorStart = startPositions[id];
    const anchorSpec = specOf(nodesRef.current.find(n => n.id === id)?.kind ?? '');

    function onMove(ev: MouseEvent) {
      moved = true;
      // Snap the delta once so all selected nodes move together by the same amount.
      let dx = snapDelta(ev.clientX - startMouseX, snapToGrid);
      let dy = snapDelta(ev.clientY - startMouseY, snapToGrid);
      // Then nudge by smart-alignment guides if the anchor lines up with another node.
      if (anchorStart) {
        const anchorBox = {
          x: anchorStart.x + dx, y: anchorStart.y + dy,
          w: anchorSpec.width, h: anchorSpec.height,
        };
        const g = alignmentGuides(anchorBox, otherBoxes);
        dx += g.dx; dy += g.dy;
        setGuides(g.guides);
      }
      const next = nodesRef.current.map(n => {
        const start = startPositions[n.id];
        if (!start) return n;
        return { ...n, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) };
      });
      onNodesChange(next);
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      dragCleanupRef.current = null;
      setGuides([]);
      endTransaction?.();
      if (!moved && wasMulti) onSelect(id, { additive: e.shiftKey });
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    dragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setGuides([]);
    };
  }

  // — Edge waypoint drag (bend an edge) —
  function startWaypointDrag(e: React.MouseEvent, edgeId: string) {
    e.stopPropagation();
    e.preventDefault();
    beginTransaction?.();
    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      onEdgesChange(edgesRef.current.map(x =>
        x.id === edgeId ? { ...x, waypoint: { x: pt.x, y: pt.y } } : x));
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      endTransaction?.();
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // — Link drag —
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
      const target = findNodeAt(pt.x, pt.y, fromId);
      setLinking(null);
      if (target) {
        const edge = onCreateEdge(fromId, target.id);
        onEdgesChange([...edgesRef.current, edge]);
      } else if (availableKinds && availableKinds.length > 0 && onCreateNodeFromKind) {
        // Dropped on empty canvas — offer quick-create menu so the user can
        // make a new node + link in one gesture.
        setQuickCreate({
          fromId,
          svgX: pt.x, svgY: pt.y,
          clientX: ev.clientX, clientY: ev.clientY,
        });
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

  // — Marquee —
  function handleCanvasMouseDown(e: React.MouseEvent) {
    if (e.target !== e.currentTarget && (e.target as Element).tagName !== 'svg') return;
    if (e.button !== 0) return;
    const start = clientToSvg(e.clientX, e.clientY);
    setMarquee({ x: start.x, y: start.y, w: 0, h: 0 });
    onSelect(null);
    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      setMarquee({
        x: Math.min(start.x, pt.x), y: Math.min(start.y, pt.y),
        w: Math.abs(pt.x - start.x), h: Math.abs(pt.y - start.y),
      });
    }
    function onUp(ev: MouseEvent) {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const pt = clientToSvg(ev.clientX, ev.clientY);
      const box = {
        x: Math.min(start.x, pt.x), y: Math.min(start.y, pt.y),
        w: Math.abs(pt.x - start.x), h: Math.abs(pt.y - start.y),
      };
      setMarquee(null);
      if (box.w < 4 && box.h < 4) return;
      const hits = new Set<string>();
      // Nodes: intersect the box with the node rect.
      nodesRef.current.forEach((n, idx) => {
        const p = getPos(n, idx);
        const s = specOf(n.kind);
        const intersects = p.x < box.x + box.w && p.x + s.width > box.x && p.y < box.y + box.h && p.y + s.height > box.y;
        if (intersects) hits.add(n.id);
      });
      // Edges: hit-test the midpoint of each edge's bounding box. Cheaper and
      // more predictable than path-vs-rect; users dragging a marquee usually
      // expect "if I covered the middle of this line, select it".
      const inBox = (x: number, y: number) =>
        x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
      edgesRef.current.forEach(edge => {
        const fromIdx = nodesRef.current.findIndex(n => n.id === edge.from);
        const toIdx = nodesRef.current.findIndex(n => n.id === edge.to);
        if (fromIdx < 0 || toIdx < 0) return;
        const fp = getPos(nodesRef.current[fromIdx], fromIdx);
        const tp = getPos(nodesRef.current[toIdx], toIdx);
        const fs = specOf(nodesRef.current[fromIdx].kind);
        const ts = specOf(nodesRef.current[toIdx].kind);
        const fx = fp.x + fs.width / 2;
        const fy = fp.y + fs.height / 2;
        const tx = tp.x + ts.width / 2;
        const ty = tp.y + ts.height / 2;
        // Test the geometric midpoint AND the waypoint (if any) so manually
        // bent edges are still hit when their bend is over the box.
        const midX = (fx + tx) / 2;
        const midY = (fy + ty) / 2;
        const inside = inBox(midX, midY)
          || (edge.waypoint && inBox(edge.waypoint.x, edge.waypoint.y));
        if (inside) hits.add(edge.id);
      });
      onSelectMany(hits);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  return (
    <div className={`graph-canvas-wrap ${className ?? ''}`} onDragOver={handleDragOver} onDrop={handleDrop}>
      <svg
        ref={svgRef}
        width={totalWidth}
        height={totalHeight}
        className="graph-canvas"
        tabIndex={0}
        onMouseLeave={() => setHoverId(null)}
        onMouseDown={handleCanvasMouseDown}
      >
        <defs>
          <marker id="graph-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L9,3 z" fill="var(--text)" />
          </marker>
          <marker id="graph-arrow-open" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">
            <path d="M0,0 L10,5 L0,10" fill="none" stroke="var(--text)" strokeWidth="1.5" />
          </marker>
          <marker id="graph-arrow-triangle" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--bg)" stroke="var(--text)" strokeWidth="1" />
          </marker>
          {svgDefs}
        </defs>

        {/* Edges */}
        {(() => {
          const offsets = parallelEdgeOffsets(edges);
          return edges.map(edge => {
            const fromIdx = nodes.findIndex(n => n.id === edge.from);
            const toIdx = nodes.findIndex(n => n.id === edge.to);
            if (fromIdx < 0 || toIdx < 0) return null;
            const fp = getPos(nodes[fromIdx], fromIdx);
            const tp = getPos(nodes[toIdx], toIdx);
            const fromBox = { x: fp.x, y: fp.y, w: specOf(nodes[fromIdx].kind).width, h: specOf(nodes[fromIdx].kind).height };
            const toBox = { x: tp.x, y: tp.y, w: specOf(nodes[toIdx].kind).width, h: specOf(nodes[toIdx].kind).height };
            // Manual waypoint takes priority; otherwise orthogonal + parallel offset.
            const opts = edge.waypoint
              ? { waypoint: edge.waypoint }
              : { orthogonal: true, offset: offsets.get(edge.id) ?? 0 };
            const { d, midPoint } = edgePath(fromBox, toBox, opts);
            const isSelected = selectedIds.has(edge.id);
            const style = edgeStyleOf?.(edge) ?? { markerEnd: 'url(#graph-arrow)' };
            const label = edge.label ?? '';
            return (
              <g key={edge.id} onClick={e => { e.stopPropagation(); onSelect(edge.id, { additive: e.shiftKey }); }} style={{ cursor: 'pointer' }}>
                <path
                  d={d}
                  fill="none"
                  stroke={isSelected ? 'var(--accent)' : 'var(--text)'}
                  strokeWidth={isSelected ? 2 : 1.5}
                  strokeDasharray={style.dasharray}
                  markerStart={style.markerStart}
                  markerEnd={style.markerEnd}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {label && (
                  <g pointerEvents="none">
                    <rect
                      x={midPoint.x - label.length * 3.2 - 6}
                      y={midPoint.y - 14}
                      width={label.length * 6.4 + 12}
                      height={16}
                      rx={3}
                      fill="var(--bg)"
                      stroke="var(--border)"
                      strokeWidth={0.5}
                    />
                    <text x={midPoint.x} y={midPoint.y - 3} textAnchor="middle" fontSize={10} fill="var(--text)" style={{ userSelect: 'none' }}>
                      {label}
                    </text>
                  </g>
                )}
                <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                {/* Draggable waypoint handle (only visible when this edge is selected).
                    Drag to bend the edge; double-click to clear and revert to auto-routing. */}
                {isSelected && (
                  <circle
                    cx={midPoint.x}
                    cy={midPoint.y}
                    r={5}
                    className="edge-waypoint-handle"
                    fill="var(--accent)"
                    stroke="white"
                    strokeWidth={1.5}
                    style={{ cursor: 'move' }}
                    onMouseDown={e => startWaypointDrag(e, edge.id)}
                    onDoubleClick={e => {
                      e.stopPropagation();
                      onEdgesChange(edgesRef.current.map(x =>
                        x.id === edge.id ? { ...x, waypoint: undefined } : x));
                    }}
                  >
                    <title>Drag to bend · double-click to reset</title>
                  </circle>
                )}
              </g>
            );
          });
        })()}

        {/* In-progress link */}
        {linking && (() => {
          const fromIdx = nodes.findIndex(n => n.id === linking.fromId);
          if (fromIdx < 0) return null;
          const fp = getPos(nodes[fromIdx], fromIdx);
          const s = specOf(nodes[fromIdx].kind);
          const x1 = fp.x + s.width / 2;
          const y1 = fp.y + s.height / 2;
          return (
            <line x1={x1} y1={y1} x2={linking.cursorX} y2={linking.cursorY}
              stroke="var(--accent)" strokeWidth={2} strokeDasharray="4,3" pointerEvents="none" />
          );
        })()}

        {/* Nodes */}
        {nodes.map((node, i) => {
          const pos = getPos(node, i);
          const spec = specOf(node.kind);
          const isSelected = selectedIds.has(node.id);
          const isHover = hoverId === node.id;
          return (
            <g
              key={node.id}
              onMouseEnter={() => setHoverId(node.id)}
              onMouseLeave={() => setHoverId(null)}
              onMouseDown={e => handleNodeMouseDown(e, node.id)}
              onDoubleClick={() => setEditingId(node.id)}
              style={{ cursor: 'grab' }}
            >
              {spec.render({ node, x: pos.x, y: pos.y, selected: isSelected, hover: isHover, width: spec.width, height: spec.height })}

              {/* Inline rename */}
              {editingId === node.id && (
                <InlineRename
                  x={spec.labelRegion ? pos.x + spec.labelRegion.x : pos.x + 4}
                  y={spec.labelRegion ? pos.y + spec.labelRegion.y : pos.y + spec.height / 2 - 11}
                  width={spec.labelRegion ? spec.labelRegion.w : spec.width - 8}
                  height={spec.labelRegion ? spec.labelRegion.h : 22}
                  value={node.label}
                  fontSize={12}
                  onCommit={name => {
                    setEditingId(null);
                    if (name && name !== node.label) {
                      onNodesChange(nodesRef.current.map(n => n.id === node.id ? { ...n, label: name } : n));
                    }
                  }}
                  onCancel={() => setEditingId(null)}
                />
              )}

              {/* Hover handles for linking */}
              {spec.hasHandles !== false && (isHover || isSelected) && !linking && (
                <>
                  {[
                    { cx: pos.x + spec.width / 2, cy: pos.y },
                    { cx: pos.x + spec.width,     cy: pos.y + spec.height / 2 },
                    { cx: pos.x + spec.width / 2, cy: pos.y + spec.height },
                    { cx: pos.x,                  cy: pos.y + spec.height / 2 },
                  ].map((p, hi) => (
                    <circle
                      key={hi}
                      cx={p.cx} cy={p.cy} r={5}
                      className="link-handle"
                      fill="var(--accent)" stroke="white" strokeWidth={1.5}
                      style={{ cursor: 'crosshair' }}
                      onMouseDown={e => startLinkDrag(e, node.id)}
                    />
                  ))}
                </>
              )}
            </g>
          );
        })}

        {/* Smart alignment guides (shown during drag) */}
        {guides.map((g, i) => (
          <line
            key={`guide-${i}`}
            x1={g.kind === 'v' ? g.pos : g.start}
            y1={g.kind === 'v' ? g.start : g.pos}
            x2={g.kind === 'v' ? g.pos : g.end}
            y2={g.kind === 'v' ? g.end : g.pos}
            className="smart-guide"
            pointerEvents="none"
          />
        ))}

        {marquee && marquee.w > 0 && marquee.h > 0 && (
          <rect
            x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h}
            fill="var(--accent)" fillOpacity={0.08}
            stroke="var(--accent)" strokeWidth={1} strokeDasharray="4,3"
            pointerEvents="none"
          />
        )}
      </svg>

      {/* Quick-create popover: appears when the user drags an edge handle
          out into empty canvas, lets them create a new node + link in one
          gesture. Positioned with fixed coords from the original mouseup. */}
      {quickCreate && availableKinds && (
        <>
          <div
            className="quick-create-scrim"
            onMouseDown={() => setQuickCreate(null)}
          />
          <div
            className="quick-create-menu"
            style={{ left: quickCreate.clientX + 8, top: quickCreate.clientY + 8 }}
            onMouseDown={e => e.stopPropagation()}
          >
            <div className="quick-create-title">Create + link</div>
            {availableKinds.map(k => (
              <button
                key={k.kind}
                className="quick-create-item"
                type="button"
                onClick={() => {
                  if (!onCreateNodeFromKind) { setQuickCreate(null); return; }
                  beginTransaction?.();
                  const spec = specOf(k.kind);
                  const placedX = snap(Math.max(0, quickCreate.svgX - spec.width / 2), snapToGrid);
                  const placedY = snap(Math.max(0, quickCreate.svgY - spec.height / 2), snapToGrid);
                  const newNode = onCreateNodeFromKind(k.kind, placedX, placedY);
                  const newEdge = onCreateEdge(quickCreate.fromId, newNode.id);
                  onNodesChange([...nodesRef.current, newNode]);
                  onEdgesChange([...edgesRef.current, newEdge]);
                  endTransaction?.();
                  setQuickCreate(null);
                }}
              >
                {k.icon && <span className="quick-create-icon">{k.icon}</span>}
                <span>{k.label}</span>
              </button>
            ))}
            <button
              className="quick-create-cancel"
              type="button"
              onClick={() => setQuickCreate(null)}
            >Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
