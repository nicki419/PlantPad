import { useEffect, useRef, useState, useCallback } from 'react';
import type { ClassDiagram, ClassElement, ClassKind, RelationshipType } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { edgePath, parallelEdgeOffsets } from '../../lib/edgeRouting';
import { InlineRename } from './InlineRename';
import { snap, snapDelta, alignmentGuides, type Guide } from '../../lib/snap';

const CLASS_WIDTH = 160;
const CLASS_HEADER_HEIGHT = 30;
const CLASS_MEMBER_HEIGHT = 20;
const CANVAS_PADDING = 40;

interface Props {
  diagram: ClassDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: ClassDiagram) => void;
  /** Active relationship type used when the user hover-drags between two classes. */
  relationshipType: RelationshipType;
  snapToGrid?: boolean;
  beginTransaction?: () => void;
  endTransaction?: () => void;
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

const REL_SYMBOLS: Record<RelationshipType, string> = {
  extends: '◁',
  implements: '◁',
  composition: '◆',
  aggregation: '◇',
  association: '→',
  dependency: '⇢',
  realization: '◁',
};

interface DragLinkState {
  fromId: string;
  /** SVG-local pointer position while dragging. */
  cursorX: number;
  cursorY: number;
}

export function ClassCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange, relationshipType, snapToGrid = true, beginTransaction, endTransaction }: Props) {
  const diagramRef = useRef(diagram);
  diagramRef.current = diagram;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [linking, setLinking] = useState<DragLinkState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [quickCreate, setQuickCreate] = useState<{
    fromId: string; svgX: number; svgY: number; clientX: number; clientY: number;
  } | null>(null);
  const CLASS_QUICK_KINDS: Array<{ kind: ClassKind; label: string; icon: string }> = [
    { kind: 'class',          label: 'Class',     icon: '▭' },
    { kind: 'interface',      label: 'Interface', icon: '○' },
    { kind: 'abstract class', label: 'Abstract',  icon: 'A' },
    { kind: 'enum',           label: 'Enum',      icon: 'E' },
  ];

  useEffect(() => {
    return () => { dragCleanupRef.current?.(); };
  }, []);

  // Re-snap existing class positions when the user turns snap on.
  const prevSnapRef = useRef(snapToGrid);
  useEffect(() => {
    if (snapToGrid && !prevSnapRef.current) {
      const cur = diagramRef.current;
      const needs = cur.classes.some(c =>
        (c.x !== undefined && snap(c.x, true) !== c.x) ||
        (c.y !== undefined && snap(c.y, true) !== c.y));
      if (needs) {
        onChange({
          ...cur,
          classes: cur.classes.map(c => ({
            ...c,
            x: c.x !== undefined ? snap(c.x, true) : c.x,
            y: c.y !== undefined ? snap(c.y, true) : c.y,
          })),
        });
      }
    }
    prevSnapRef.current = snapToGrid;
  }, [snapToGrid, onChange]);

  const totalWidth = Math.max(800, diagram.classes.length > 0
    ? Math.max(...diagram.classes.map((c, i) => getClassPosition(c, i).x + CLASS_WIDTH + CANVAS_PADDING))
    : 800);
  const totalHeight = Math.max(600, diagram.classes.length > 0
    ? Math.max(...diagram.classes.map((c, i) => getClassPosition(c, i).y + classHeight(c) + CANVAS_PADDING))
    : 600);

  // Translate a client coordinate into the SVG's local coordinate system.
  const clientToSvg = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: clientX - rect.left + svg.scrollLeft,
      y: clientY - rect.top + svg.scrollTop,
    };
  }, []);

  function findClassAt(x: number, y: number, excludeId?: string): ClassElement | null {
    for (let i = 0; i < diagram.classes.length; i++) {
      const c = diagram.classes[i];
      if (c.id === excludeId) continue;
      const pos = getClassPosition(c, i);
      if (x >= pos.x && x <= pos.x + CLASS_WIDTH &&
          y >= pos.y && y <= pos.y + classHeight(c)) {
        return c;
      }
    }
    return null;
  }

  // --- Drag-from-palette drop ---
  function handleDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('application/x-plantpad-class')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }
  function handleDrop(e: React.DragEvent) {
    const kind = e.dataTransfer.getData('application/x-plantpad-class') as ClassKind;
    if (!kind) return;
    e.preventDefault();
    const { x, y } = clientToSvg(e.clientX, e.clientY);
    const placedX = snap(Math.max(0, x - CLASS_WIDTH / 2), snapToGrid);
    const placedY = snap(Math.max(0, y - CLASS_HEADER_HEIGHT / 2), snapToGrid);
    const next: ClassDiagram = {
      ...diagramRef.current,
      classes: [
        ...diagramRef.current.classes,
        {
          id: makeId(),
          kind,
          name: `${kind === 'interface' ? 'I' : kind === 'enum' ? 'E' : 'C'}${diagramRef.current.classes.length + 1}`,
          members: [],
          x: placedX,
          y: placedY,
        },
      ],
    };
    onChange(next);
  }

  // --- Move existing class (multi-drag aware) ---
  function handleClassMouseDown(e: React.MouseEvent, classId: string) {
    e.stopPropagation();
    beginTransaction?.();
    // If this node is already in a multi-selection, drag the whole selection.
    // Otherwise: this click selects this node (optionally additive on shift).
    const wasMulti = selectedIdsRef.current.has(classId) && selectedIdsRef.current.size > 1;
    if (!wasMulti) {
      onSelect(classId, { additive: e.shiftKey });
    }
    const moveIds = wasMulti ? Array.from(selectedIdsRef.current) : [classId];
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startPositions: Record<string, { x: number; y: number }> = {};
    diagram.classes.forEach((cl, idx) => {
      if (moveIds.includes(cl.id)) {
        startPositions[cl.id] = getClassPosition(cl, idx);
      }
    });
    let moved = false;

    // Cache other-class boxes for smart guides.
    const draggedSet = new Set(moveIds);
    const otherBoxes = diagramRef.current.classes
      .map((cl, i) => {
        if (draggedSet.has(cl.id)) return null;
        const p = getClassPosition(cl, i);
        return { x: p.x, y: p.y, w: CLASS_WIDTH, h: classHeight(cl) };
      })
      .filter((b): b is { x: number; y: number; w: number; h: number } => b !== null);

    const anchorStart = startPositions[classId];
    const anchorClass = diagramRef.current.classes.find(c => c.id === classId);
    const anchorH = anchorClass ? classHeight(anchorClass) : 0;

    function onMouseMove(e2: MouseEvent) {
      moved = true;
      let dx = snapDelta(e2.clientX - startMouseX, snapToGrid);
      let dy = snapDelta(e2.clientY - startMouseY, snapToGrid);
      if (anchorStart) {
        const anchorBox = { x: anchorStart.x + dx, y: anchorStart.y + dy, w: CLASS_WIDTH, h: anchorH };
        const g = alignmentGuides(anchorBox, otherBoxes);
        dx += g.dx; dy += g.dy;
        setGuides(g.guides);
      }
      const next = diagramRef.current.classes.map(cl => {
        const start = startPositions[cl.id];
        if (!start) return cl;
        return { ...cl, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) };
      });
      onChange({ ...diagramRef.current, classes: next });
    }
    function onMouseUp() {
      dragCleanupRef.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setGuides([]);
      endTransaction?.();
      // If user did NOT drag, this was a click — apply single-select.
      if (!moved && wasMulti) onSelect(classId, { additive: e.shiftKey });
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setGuides([]);
    };
  }

  // --- Marquee select: mousedown on empty canvas ---
  function handleCanvasMouseDown(e: React.MouseEvent) {
    if (e.target !== e.currentTarget && (e.target as Element).tagName !== 'svg') return;
    if (e.button !== 0) return;
    const start = clientToSvg(e.clientX, e.clientY);
    setMarquee({ x: start.x, y: start.y, w: 0, h: 0 });
    onSelect(null);
    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      setMarquee({
        x: Math.min(start.x, pt.x),
        y: Math.min(start.y, pt.y),
        w: Math.abs(pt.x - start.x),
        h: Math.abs(pt.y - start.y),
      });
    }
    function onUp(ev: MouseEvent) {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const pt = clientToSvg(ev.clientX, ev.clientY);
      const box = {
        x: Math.min(start.x, pt.x),
        y: Math.min(start.y, pt.y),
        w: Math.abs(pt.x - start.x),
        h: Math.abs(pt.y - start.y),
      };
      setMarquee(null);
      if (box.w < 4 && box.h < 4) return;
      const hits = new Set<string>();
      diagramRef.current.classes.forEach((cl, idx) => {
        const p = getClassPosition(cl, idx);
        const cw = CLASS_WIDTH;
        const ch = classHeight(cl);
        const intersects =
          p.x < box.x + box.w && p.x + cw > box.x &&
          p.y < box.y + box.h && p.y + ch > box.y;
        if (intersects) hits.add(cl.id);
      });
      onSelectMany(hits);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // --- Hover-handle linking ---
  // — Relationship waypoint drag (bend a relationship line) —
  function startRelWaypointDrag(e: React.MouseEvent, relId: string) {
    e.stopPropagation();
    e.preventDefault();
    beginTransaction?.();
    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      onChange({
        ...diagramRef.current,
        relationships: diagramRef.current.relationships.map(r =>
          r.id === relId ? { ...r, waypoint: { x: pt.x, y: pt.y } } : r),
      });
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      endTransaction?.();
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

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
      const target = findClassAt(pt.x, pt.y, fromId);
      setLinking(null);
      if (target) {
        const next: ClassDiagram = {
          ...diagramRef.current,
          relationships: [
            ...diagramRef.current.relationships,
            { id: makeId(), from: fromId, to: target.id, type: relationshipType },
          ],
        };
        onChange(next);
      } else {
        // Dropped on empty canvas — offer quick-create.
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

  function deleteSelected() {
    if (selectedIds.size === 0) return;
    onChange({
      ...diagram,
      classes: diagram.classes.filter(c => !selectedIds.has(c.id)),
      relationships: diagram.relationships.filter(r =>
        !selectedIds.has(r.id) && !selectedIds.has(r.from) && !selectedIds.has(r.to),
      ),
    });
    onSelectMany(new Set());
  }

  return (
    <div
      className="class-canvas-wrap"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <svg
        ref={svgRef}
        width={totalWidth}
        height={totalHeight}
        className="class-canvas"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected(); }}
        onMouseLeave={() => setHoverId(null)}
        onMouseDown={handleCanvasMouseDown}
      >
        <defs>
          <marker id="arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M0,0 L10,5 L0,10" fill="none" stroke="var(--text)" strokeWidth="1.5" />
          </marker>
          <marker id="arrow-triangle" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--bg)" stroke="var(--text)" strokeWidth="1" />
          </marker>
          <marker id="diamond-filled" viewBox="0 0 12 10" refX="0" refY="5" markerWidth="12" markerHeight="10" orient="auto">
            <path d="M0,5 L6,0 L12,5 L6,10 z" fill="var(--text)" />
          </marker>
          <marker id="diamond-open" viewBox="0 0 12 10" refX="0" refY="5" markerWidth="12" markerHeight="10" orient="auto">
            <path d="M0,5 L6,0 L12,5 L6,10 z" fill="var(--bg)" stroke="var(--text)" strokeWidth="1" />
          </marker>
        </defs>

        {/* Relationships */}
        {(() => {
          const relOffsets = parallelEdgeOffsets(diagram.relationships);
          return diagram.relationships.map(rel => {
          const fromIdx = diagram.classes.findIndex(c => c.id === rel.from);
          const toIdx = diagram.classes.findIndex(c => c.id === rel.to);
          if (fromIdx < 0 || toIdx < 0) return null;
          const from = diagram.classes[fromIdx];
          const to = diagram.classes[toIdx];
          const fp = getClassPosition(from, fromIdx);
          const tp = getClassPosition(to, toIdx);
          const fromBox = { x: fp.x, y: fp.y, w: CLASS_WIDTH, h: classHeight(from) };
          const toBox   = { x: tp.x, y: tp.y, w: CLASS_WIDTH, h: classHeight(to) };
          const opts = rel.waypoint
            ? { waypoint: rel.waypoint }
            : { orthogonal: true, offset: relOffsets.get(rel.id) ?? 0 };
          const { d, midPoint } = edgePath(fromBox, toBox, opts);
          const isSelected = selectedIds.has(rel.id);
          const dashed = rel.type === 'implements' || rel.type === 'dependency' || rel.type === 'realization';
          let endMarker: string | undefined;
          if (rel.type === 'extends' || rel.type === 'implements' || rel.type === 'realization') endMarker = 'url(#arrow-triangle)';
          else if (rel.type === 'association' || rel.type === 'dependency') endMarker = 'url(#arrow-open)';
          let startMarker: string | undefined;
          if (rel.type === 'composition') startMarker = 'url(#diamond-filled)';
          else if (rel.type === 'aggregation') startMarker = 'url(#diamond-open)';
          const label = rel.centerLabel ?? '';
          return (
            <g key={rel.id} onClick={e => { e.stopPropagation(); onSelect(rel.id, { additive: e.shiftKey }); }} style={{ cursor: 'pointer' }}>
              <path
                d={d}
                fill="none"
                stroke={isSelected ? 'var(--accent)' : 'var(--text)'}
                strokeWidth={isSelected ? 2 : 1.5}
                strokeDasharray={dashed ? '6,3' : undefined}
                markerStart={startMarker}
                markerEnd={endMarker}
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
                  <text
                    x={midPoint.x} y={midPoint.y - 3}
                    textAnchor="middle" fontSize={10}
                    fill="var(--text)"
                    style={{ userSelect: 'none' }}
                  >
                    {label}
                  </text>
                </g>
              )}
              <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
              {isSelected && (
                <circle
                  cx={midPoint.x} cy={midPoint.y} r={5}
                  className="edge-waypoint-handle"
                  fill="var(--accent)" stroke="white" strokeWidth={1.5}
                  style={{ cursor: 'move' }}
                  onMouseDown={e => startRelWaypointDrag(e, rel.id)}
                  onDoubleClick={e => {
                    e.stopPropagation();
                    onChange({
                      ...diagramRef.current,
                      relationships: diagramRef.current.relationships.map(r =>
                        r.id === rel.id ? { ...r, waypoint: undefined } : r),
                    });
                  }}
                >
                  <title>Drag to bend · double-click to reset</title>
                </circle>
              )}
            </g>
          );
          });
        })()}

        {/* In-progress link drag */}
        {linking && (() => {
          const fromIdx = diagram.classes.findIndex(c => c.id === linking.fromId);
          if (fromIdx < 0) return null;
          const fp = getClassPosition(diagram.classes[fromIdx], fromIdx);
          const x1 = fp.x + CLASS_WIDTH / 2;
          const y1 = fp.y + CLASS_HEADER_HEIGHT / 2;
          return (
            <line
              x1={x1} y1={y1}
              x2={linking.cursorX} y2={linking.cursorY}
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="4,3"
              pointerEvents="none"
            />
          );
        })()}

        {/* Classes */}
        {diagram.classes.map((c, i) => {
          const pos = getClassPosition(c, i);
          const height = classHeight(c);
          const isSelected = selectedIds.has(c.id);
          const isHover = hoverId === c.id;
          const kindLabel = c.kind === 'abstract class' ? '«abstract»' : c.kind !== 'class' ? `«${c.kind}»` : '';
          return (
            <g
              key={c.id}
              onMouseEnter={() => setHoverId(c.id)}
              onMouseLeave={() => setHoverId(null)}
              style={{ cursor: 'grab' }}
            >
              <rect
                x={pos.x} y={pos.y}
                width={CLASS_WIDTH} height={height}
                rx={2}
                fill="var(--editor-bg)"
                stroke={isSelected ? 'var(--accent)' : 'var(--border)'}
                strokeWidth={isSelected ? 2 : 1}
                onMouseDown={e => handleClassMouseDown(e, c.id)}
              />
              {/* Header */}
              <rect
                x={pos.x} y={pos.y}
                width={CLASS_WIDTH} height={CLASS_HEADER_HEIGHT}
                rx={2} fill={isSelected ? 'var(--accent)' : 'var(--bg)'}
                onMouseDown={e => handleClassMouseDown(e, c.id)}
                onDoubleClick={() => setEditingId(c.id)}
                pointerEvents="all"
              />
              {kindLabel && (
                <text x={pos.x + CLASS_WIDTH/2} y={pos.y + 11} textAnchor="middle" fontSize={9} fill={isSelected ? 'white' : 'var(--text-muted)'} style={{ userSelect: 'none', pointerEvents: 'none' }}>
                  {kindLabel}
                </text>
              )}
              {editingId === c.id ? (
                <InlineRename
                  x={pos.x + 4}
                  y={pos.y + (kindLabel ? 14 : 5)}
                  width={CLASS_WIDTH - 8}
                  height={20}
                  value={c.name}
                  fontSize={12}
                  onCommit={name => {
                    setEditingId(null);
                    if (name && name !== c.name) {
                      onChange({
                        ...diagramRef.current,
                        classes: diagramRef.current.classes.map(cl => cl.id === c.id ? { ...cl, name } : cl),
                      });
                    }
                  }}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <text
                  x={pos.x + CLASS_WIDTH / 2} y={pos.y + (kindLabel ? 22 : CLASS_HEADER_HEIGHT/2 + 5)}
                  textAnchor="middle" fontSize={12} fontWeight="600"
                  fill={isSelected ? 'white' : 'var(--text)'}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                  onDoubleClick={() => setEditingId(c.id)}
                >
                  {c.name.length > 16 ? c.name.slice(0, 15) + '…' : c.name}
                </text>
              )}
              {/* Divider */}
              <line x1={pos.x} y1={pos.y + CLASS_HEADER_HEIGHT} x2={pos.x + CLASS_WIDTH} y2={pos.y + CLASS_HEADER_HEIGHT} stroke="var(--border)" pointerEvents="none" />
              {/* Members */}
              {c.members.map((m, mi) => (
                <text
                  key={m.id}
                  x={pos.x + 8}
                  y={pos.y + CLASS_HEADER_HEIGHT + (mi + 1) * CLASS_MEMBER_HEIGHT - 4}
                  fontSize={11}
                  fill="var(--text)"
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {m.visibility}{m.name}{m.isMethod ? '()' : ''}{m.type ? `: ${m.type}` : ''}
                </text>
              ))}
              {c.members.length === 0 && (
                <text x={pos.x + 8} y={pos.y + CLASS_HEADER_HEIGHT + 16} fontSize={10} fill="var(--text-muted)" fontStyle="italic" style={{ userSelect: 'none', pointerEvents: 'none' }}>no members</text>
              )}

              {/* Hover handles for linking — 4 sides */}
              {(isHover || isSelected) && !linking && (
                <>
                  {[
                    { cx: pos.x + CLASS_WIDTH / 2, cy: pos.y },
                    { cx: pos.x + CLASS_WIDTH,     cy: pos.y + height / 2 },
                    { cx: pos.x + CLASS_WIDTH / 2, cy: pos.y + height },
                    { cx: pos.x,                   cy: pos.y + height / 2 },
                  ].map((p, hi) => (
                    <circle
                      key={hi}
                      cx={p.cx} cy={p.cy} r={5}
                      className="link-handle"
                      fill="var(--accent)"
                      stroke="white"
                      strokeWidth={1.5}
                      style={{ cursor: 'crosshair' }}
                      onMouseDown={(e) => startLinkDrag(e, c.id)}
                    />
                  ))}
                </>
              )}
            </g>
          );
        })}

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

      {quickCreate && (
        <>
          <div className="quick-create-scrim" onMouseDown={() => setQuickCreate(null)} />
          <div
            className="quick-create-menu"
            style={{ left: quickCreate.clientX + 8, top: quickCreate.clientY + 8 }}
            onMouseDown={e => e.stopPropagation()}
          >
            <div className="quick-create-title">Create + link</div>
            {CLASS_QUICK_KINDS.map(k => (
              <button
                key={k.kind}
                className="quick-create-item"
                type="button"
                onClick={() => {
                  beginTransaction?.();
                  const placedX = snap(Math.max(0, quickCreate.svgX - CLASS_WIDTH / 2), snapToGrid);
                  const placedY = snap(Math.max(0, quickCreate.svgY - CLASS_HEADER_HEIGHT / 2), snapToGrid);
                  const prefix = k.kind === 'interface' ? 'I'
                    : k.kind === 'enum' ? 'E'
                    : k.kind === 'abstract class' ? 'A'
                    : 'C';
                  const newClass: ClassElement = {
                    id: makeId(),
                    kind: k.kind,
                    name: `${prefix}${diagramRef.current.classes.length + 1}`,
                    members: [],
                    x: placedX, y: placedY,
                  };
                  onChange({
                    ...diagramRef.current,
                    classes: [...diagramRef.current.classes, newClass],
                    relationships: [
                      ...diagramRef.current.relationships,
                      { id: makeId(), from: quickCreate.fromId, to: newClass.id, type: relationshipType },
                    ],
                  });
                  endTransaction?.();
                  setQuickCreate(null);
                }}
              >
                <span className="quick-create-icon">{k.icon}</span>
                <span>{k.label}</span>
              </button>
            ))}
            <button className="quick-create-cancel" type="button" onClick={() => setQuickCreate(null)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
