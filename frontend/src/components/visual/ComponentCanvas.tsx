import { useRef, useState, useCallback, useEffect } from 'react';
import type { ComponentDiagram, ComponentElement, ComponentKind, ComponentLinkStyle } from '../../lib/visualModel';
import { makeId } from '../../lib/visualModel';
import { edgePath, parallelEdgeOffsets } from '../../lib/edgeRouting';
import { InlineRename } from './InlineRename';
import { snap, snapDelta, alignmentGuides, type Guide } from '../../lib/snap';

const BOX_WIDTH = 140;
const BOX_HEIGHT = 50;
const CANVAS_PADDING = 40;

interface Props {
  diagram: ComponentDiagram;
  selectedIds: Set<string>;
  onSelect: (id: string | null, opts?: { additive?: boolean }) => void;
  onSelectMany: (ids: Set<string>) => void;
  onChange: (diagram: ComponentDiagram) => void;
  linkStyle: ComponentLinkStyle;
  snapToGrid?: boolean;
  beginTransaction?: () => void;
  endTransaction?: () => void;
}

const KIND_ICON: Record<ComponentKind, string> = {
  component: '⬜',
  interface: '◯',
  database: '▣',
  cloud: '☁',
  node: '⬣',
  queue: '▷',
  actor: '☺',
  package: '▦',
  person: '🧑',
  system: '◆',
  container: '▭',
  // Deployment-flavored kinds
  artifact: '📄',
  executable: '▶',
  folder: '📁',
  frame: '⊟',
  rectangle: '▭',
  storage: '🗄',
};

function getPos(e: ComponentElement, index: number): { x: number; y: number } {
  if (e.x !== undefined && e.y !== undefined) return { x: e.x, y: e.y };
  const cols = 4;
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: CANVAS_PADDING + col * (BOX_WIDTH + 60),
    y: CANVAS_PADDING + row * (BOX_HEIGHT + 60),
  };
}

interface DragLinkState {
  fromId: string;
  cursorX: number;
  cursorY: number;
}

export function ComponentCanvas({ diagram, selectedIds, onSelect, onSelectMany, onChange, linkStyle, snapToGrid = true, beginTransaction, endTransaction }: Props) {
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
  const COMP_QUICK_KINDS: Array<{ kind: ComponentKind; label: string; icon: string }> = [
    { kind: 'component', label: 'Component', icon: '⬜' },
    { kind: 'interface', label: 'Interface', icon: '◯' },
    { kind: 'database',  label: 'Database',  icon: '▣' },
    { kind: 'cloud',     label: 'Cloud',     icon: '☁' },
    { kind: 'queue',     label: 'Queue',     icon: '▷' },
    { kind: 'actor',     label: 'Actor',     icon: '☺' },
  ];

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  // Re-snap existing element positions when the user turns snap on.
  const prevSnapRef = useRef(snapToGrid);
  useEffect(() => {
    if (snapToGrid && !prevSnapRef.current) {
      const cur = diagramRef.current;
      const needs = cur.elements.some(el =>
        (el.x !== undefined && snap(el.x, true) !== el.x) ||
        (el.y !== undefined && snap(el.y, true) !== el.y));
      if (needs) {
        onChange({
          ...cur,
          elements: cur.elements.map(el => ({
            ...el,
            x: el.x !== undefined ? snap(el.x, true) : el.x,
            y: el.y !== undefined ? snap(el.y, true) : el.y,
          })),
        });
      }
    }
    prevSnapRef.current = snapToGrid;
  }, [snapToGrid, onChange]);

  const totalWidth = Math.max(800, diagram.elements.length > 0
    ? Math.max(...diagram.elements.map((e, i) => getPos(e, i).x + BOX_WIDTH + CANVAS_PADDING))
    : 800);
  const totalHeight = Math.max(600, diagram.elements.length > 0
    ? Math.max(...diagram.elements.map((e, i) => getPos(e, i).y + BOX_HEIGHT + CANVAS_PADDING))
    : 600);

  const clientToSvg = useCallback((cx: number, cy: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    return { x: cx - r.left + svg.scrollLeft, y: cy - r.top + svg.scrollTop };
  }, []);

  function findAt(x: number, y: number, exclude?: string): ComponentElement | null {
    for (let i = 0; i < diagram.elements.length; i++) {
      const el = diagram.elements[i];
      if (el.id === exclude) continue;
      const p = getPos(el, i);
      if (x >= p.x && x <= p.x + BOX_WIDTH && y >= p.y && y <= p.y + BOX_HEIGHT) return el;
    }
    return null;
  }

  function handleDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('application/x-plantpad-component')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }
  function handleDrop(e: React.DragEvent) {
    const kind = e.dataTransfer.getData('application/x-plantpad-component') as ComponentKind;
    if (!kind) return;
    e.preventDefault();
    const { x, y } = clientToSvg(e.clientX, e.clientY);
    const initial: Record<ComponentKind, string> = {
      component: 'C', interface: 'I', database: 'DB', cloud: 'Cloud', node: 'Node', queue: 'Q', actor: 'User', package: 'Pkg',
      person: 'User', system: 'System', container: 'App',
      artifact: 'Art', executable: 'Exe', folder: 'Folder', frame: 'Frame', rectangle: 'Rect', storage: 'Store',
    };
    onChange({
      ...diagramRef.current,
      elements: [...diagramRef.current.elements, {
        id: makeId(), kind, name: `${initial[kind]}${diagramRef.current.elements.length + 1}`,
        x: snap(Math.max(0, x - BOX_WIDTH / 2), snapToGrid),
        y: snap(Math.max(0, y - BOX_HEIGHT / 2), snapToGrid),
      }],
    });
  }

  function handleElementMouseDown(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    beginTransaction?.();
    const wasMulti = selectedIdsRef.current.has(id) && selectedIdsRef.current.size > 1;
    if (!wasMulti) onSelect(id, { additive: e.shiftKey });
    const moveIds = wasMulti ? Array.from(selectedIdsRef.current) : [id];
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startPositions: Record<string, { x: number; y: number }> = {};
    diagram.elements.forEach((el, idx) => {
      if (moveIds.includes(el.id)) startPositions[el.id] = getPos(el, idx);
    });
    let moved = false;

    // Cache other-element boxes for smart guides.
    const draggedSet = new Set(moveIds);
    const otherBoxes = diagramRef.current.elements
      .map((el, i) => {
        if (draggedSet.has(el.id)) return null;
        const p = getPos(el, i);
        return { x: p.x, y: p.y, w: BOX_WIDTH, h: BOX_HEIGHT };
      })
      .filter((b): b is { x: number; y: number; w: number; h: number } => b !== null);
    const anchorStart = startPositions[id];

    function onMove(ev: MouseEvent) {
      moved = true;
      let dx = snapDelta(ev.clientX - startMouseX, snapToGrid);
      let dy = snapDelta(ev.clientY - startMouseY, snapToGrid);
      if (anchorStart) {
        const anchorBox = { x: anchorStart.x + dx, y: anchorStart.y + dy, w: BOX_WIDTH, h: BOX_HEIGHT };
        const g = alignmentGuides(anchorBox, otherBoxes);
        dx += g.dx; dy += g.dy;
        setGuides(g.guides);
      }
      const next = diagramRef.current.elements.map(el => {
        const start = startPositions[el.id];
        if (!start) return el;
        return { ...el, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) };
      });
      onChange({ ...diagramRef.current, elements: next });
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
      diagramRef.current.elements.forEach((el, idx) => {
        const p = getPos(el, idx);
        const intersects =
          p.x < box.x + box.w && p.x + BOX_WIDTH > box.x &&
          p.y < box.y + box.h && p.y + BOX_HEIGHT > box.y;
        if (intersects) hits.add(el.id);
      });
      onSelectMany(hits);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // — Link waypoint drag (bend a link line) —
  function startLinkWaypointDrag(e: React.MouseEvent, linkId: string) {
    e.stopPropagation();
    e.preventDefault();
    beginTransaction?.();
    function onMove(ev: MouseEvent) {
      const pt = clientToSvg(ev.clientX, ev.clientY);
      onChange({
        ...diagramRef.current,
        links: diagramRef.current.links.map(l =>
          l.id === linkId ? { ...l, waypoint: { x: pt.x, y: pt.y } } : l),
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
      const target = findAt(pt.x, pt.y, fromId);
      setLinking(null);
      if (target) {
        onChange({
          ...diagramRef.current,
          links: [...diagramRef.current.links, {
            id: makeId(), from: fromId, to: target.id, style: linkStyle,
          }],
        });
      } else {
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
      elements: diagram.elements.filter(e => !selectedIds.has(e.id)),
      links: diagram.links.filter(l =>
        !selectedIds.has(l.id) && !selectedIds.has(l.from) && !selectedIds.has(l.to),
      ),
    });
    onSelectMany(new Set());
  }

  return (
    <div className="component-canvas-wrap" onDragOver={handleDragOver} onDrop={handleDrop}>
      <svg
        ref={svgRef}
        width={totalWidth}
        height={totalHeight}
        className="component-canvas"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected(); }}
        onMouseLeave={() => setHoverId(null)}
        onMouseDown={handleCanvasMouseDown}
      >
        <defs>
          <marker id="comp-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L9,3 z" fill="var(--text)" />
          </marker>
        </defs>

        {/* Links */}
        {(() => {
          const linkOffsets = parallelEdgeOffsets(diagram.links);
          return diagram.links.map(l => {
          const fromIdx = diagram.elements.findIndex(e => e.id === l.from);
          const toIdx = diagram.elements.findIndex(e => e.id === l.to);
          if (fromIdx < 0 || toIdx < 0) return null;
          const fp = getPos(diagram.elements[fromIdx], fromIdx);
          const tp = getPos(diagram.elements[toIdx], toIdx);
          const fromBox = { x: fp.x, y: fp.y, w: BOX_WIDTH, h: BOX_HEIGHT };
          const toBox   = { x: tp.x, y: tp.y, w: BOX_WIDTH, h: BOX_HEIGHT };
          const opts = l.waypoint
            ? { waypoint: l.waypoint }
            : { orthogonal: true, offset: linkOffsets.get(l.id) ?? 0 };
          const { d, midPoint } = edgePath(fromBox, toBox, opts);
          const isSelected = selectedIds.has(l.id);
          const dashed = l.style === '..>' || l.style === '..';
          const hasArrow = l.style === '-->' || l.style === '->' || l.style === '..>';
          const label = l.label ?? '';
          return (
            <g key={l.id} onClick={e => { e.stopPropagation(); onSelect(l.id, { additive: e.shiftKey }); }} style={{ cursor: 'pointer' }}>
              <path
                d={d}
                fill="none"
                stroke={isSelected ? 'var(--accent)' : 'var(--text)'}
                strokeWidth={isSelected ? 2 : 1.5}
                strokeDasharray={dashed ? '5,3' : undefined}
                markerEnd={hasArrow ? 'url(#comp-arrow)' : undefined}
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
                    textAnchor="middle" fontSize={10} fill="var(--text)"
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
                  onMouseDown={e => startLinkWaypointDrag(e, l.id)}
                  onDoubleClick={e => {
                    e.stopPropagation();
                    onChange({
                      ...diagramRef.current,
                      links: diagramRef.current.links.map(x =>
                        x.id === l.id ? { ...x, waypoint: undefined } : x),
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

        {/* In-progress link */}
        {linking && (() => {
          const fromIdx = diagram.elements.findIndex(e => e.id === linking.fromId);
          if (fromIdx < 0) return null;
          const fp = getPos(diagram.elements[fromIdx], fromIdx);
          const x1 = fp.x + BOX_WIDTH / 2;
          const y1 = fp.y + BOX_HEIGHT / 2;
          return (
            <line x1={x1} y1={y1} x2={linking.cursorX} y2={linking.cursorY}
              stroke="var(--accent)" strokeWidth={2} strokeDasharray="4,3" pointerEvents="none" />
          );
        })()}

        {/* Elements */}
        {diagram.elements.map((el, i) => {
          const pos = getPos(el, i);
          const isSelected = selectedIds.has(el.id);
          const isHover = hoverId === el.id;
          return (
            <g
              key={el.id}
              onMouseEnter={() => setHoverId(el.id)}
              onMouseLeave={() => setHoverId(null)}
              style={{ cursor: 'grab' }}
            >
              <rect
                x={pos.x} y={pos.y}
                width={BOX_WIDTH} height={BOX_HEIGHT}
                rx={el.kind === 'cloud' ? 24 : 6}
                fill={isSelected ? 'var(--accent)' : 'var(--editor-bg, #fff)'}
                stroke={isSelected ? 'var(--accent)' : 'var(--border)'}
                strokeWidth={isSelected ? 2 : 1}
                strokeDasharray={el.kind === 'package' ? '4,3' : undefined}
                onMouseDown={e => handleElementMouseDown(e, el.id)}
                onDoubleClick={() => setEditingId(el.id)}
              />
              <text
                x={pos.x + 10} y={pos.y + 18}
                fontSize={11} fill={isSelected ? 'white' : 'var(--text-3)'}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {KIND_ICON[el.kind]} {el.kind}
              </text>
              {editingId === el.id ? (
                <InlineRename
                  x={pos.x + 6}
                  y={pos.y + BOX_HEIGHT / 2 - 4}
                  width={BOX_WIDTH - 12}
                  height={22}
                  value={el.name}
                  fontSize={13}
                  onCommit={name => {
                    setEditingId(null);
                    if (name && name !== el.name) {
                      onChange({
                        ...diagramRef.current,
                        elements: diagramRef.current.elements.map(x => x.id === el.id ? { ...x, name } : x),
                      });
                    }
                  }}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <text
                  x={pos.x + BOX_WIDTH / 2} y={pos.y + BOX_HEIGHT / 2 + 10}
                  textAnchor="middle" fontSize={13} fontWeight="600"
                  fill={isSelected ? 'white' : 'var(--text)'}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {el.name.length > 16 ? el.name.slice(0, 15) + '…' : el.name}
                </text>
              )}

              {/* Hover handles */}
              {(isHover || isSelected) && !linking && (
                <>
                  {[
                    { cx: pos.x + BOX_WIDTH / 2, cy: pos.y },
                    { cx: pos.x + BOX_WIDTH,     cy: pos.y + BOX_HEIGHT / 2 },
                    { cx: pos.x + BOX_WIDTH / 2, cy: pos.y + BOX_HEIGHT },
                    { cx: pos.x,                 cy: pos.y + BOX_HEIGHT / 2 },
                  ].map((p, hi) => (
                    <circle
                      key={hi}
                      cx={p.cx} cy={p.cy} r={5}
                      className="link-handle"
                      fill="var(--accent)" stroke="white" strokeWidth={1.5}
                      style={{ cursor: 'crosshair' }}
                      onMouseDown={e => startLinkDrag(e, el.id)}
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
            {COMP_QUICK_KINDS.map(k => {
              const initial: Record<ComponentKind, string> = {
                component: 'C', interface: 'I', database: 'DB', cloud: 'Cloud',
                node: 'Node', queue: 'Q', actor: 'User', package: 'Pkg',
                person: 'User', system: 'System', container: 'App',
                artifact: 'Art', executable: 'Exe', folder: 'Folder', frame: 'Frame', rectangle: 'Rect', storage: 'Store',
              };
              return (
                <button
                  key={k.kind}
                  className="quick-create-item"
                  type="button"
                  onClick={() => {
                    beginTransaction?.();
                    const placedX = snap(Math.max(0, quickCreate.svgX - BOX_WIDTH / 2), snapToGrid);
                    const placedY = snap(Math.max(0, quickCreate.svgY - BOX_HEIGHT / 2), snapToGrid);
                    const newEl: ComponentElement = {
                      id: makeId(), kind: k.kind,
                      name: `${initial[k.kind]}${diagramRef.current.elements.length + 1}`,
                      x: placedX, y: placedY,
                    };
                    onChange({
                      ...diagramRef.current,
                      elements: [...diagramRef.current.elements, newEl],
                      links: [...diagramRef.current.links, {
                        id: makeId(), from: quickCreate.fromId, to: newEl.id, style: linkStyle,
                      }],
                    });
                    endTransaction?.();
                    setQuickCreate(null);
                  }}
                >
                  <span className="quick-create-icon">{k.icon}</span>
                  <span>{k.label}</span>
                </button>
              );
            })}
            <button className="quick-create-cancel" type="button" onClick={() => setQuickCreate(null)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
