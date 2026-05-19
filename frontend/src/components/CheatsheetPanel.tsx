import { useEffect, useMemo, useRef, useState } from 'react';
import { SNIPPETS, SNIPPET_GROUPS, detectDiagramKind, type DiagramKind, type Snippet } from '../cheatsheet/snippets';

interface Props {
  /** Insert text at the editor's current cursor position. */
  onInsert: (text: string) => void;
  /** Current editor source — used to highlight the section that matches
   *  the user's active diagram type. */
  currentSource: string;
  /** Close button handler. */
  onClose: () => void;
}

interface PanelGeometry {
  x: number; y: number;
  w: number; h: number;
  collapsed: boolean;
}

const LS_KEY = 'plantpad.cheatsheet.geometry.v1';
const DEFAULT_GEOMETRY: PanelGeometry = { x: 24, y: 80, w: 360, h: 520, collapsed: false };

function loadGeometry(): PanelGeometry {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PanelGeometry;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') return parsed;
    }
  } catch { /* fall through */ }
  return DEFAULT_GEOMETRY;
}

function saveGeometry(g: PanelGeometry) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(g)); } catch { /* ignore */ }
}

/**
 * Floating, draggable, resizable cheatsheet. Each snippet supports two
 * interaction modes:
 *
 *   • **Click**: inserts the snippet at the editor's current cursor.
 *   • **Drag**: drop the snippet anywhere in the editor pane — it lands
 *     at the drop coordinates (handled in EditorPane via posAtCoords).
 *
 * Geometry (position + size + collapsed) persists to localStorage so the
 * panel reopens where the user left it.
 */
export function CheatsheetPanel({ onInsert, currentSource, onClose }: Props) {
  const [geom, setGeom] = useState<PanelGeometry>(() => loadGeometry());
  const [filter, setFilter] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<DiagramKind>>(() => new Set());
  const [openSubGroups, setOpenSubGroups] = useState<Set<string>>(() => new Set());
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Persist on geometry change, but debounce so we don't hammer localStorage
  // on every drag-mousemove pixel.
  useEffect(() => {
    const t = window.setTimeout(() => saveGeometry(geom), 200);
    return () => clearTimeout(t);
  }, [geom]);

  // Open the section that matches the user's current diagram on mount,
  // and refresh when they switch to a new diagram type.
  const detected = useMemo(() => detectDiagramKind(currentSource), [currentSource]);
  useEffect(() => {
    if (detected !== 'any') {
      setOpenGroups(prev => {
        if (prev.has(detected)) return prev;
        const next = new Set(prev);
        next.add(detected);
        return next;
      });
    }
  }, [detected]);

  // Filter snippets across all groups. The result is grouped by `diagramType`
  // so the panel layout stays consistent even while filtering.
  const filteredByGroup = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const out = new Map<DiagramKind, Snippet[]>();
    for (const s of SNIPPETS) {
      if (q) {
        const hay = `${s.title} ${s.description ?? ''} ${s.diagramType} ${s.kind}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const bucket = out.get(s.diagramType) ?? [];
      bucket.push(s);
      out.set(s.diagramType, bucket);
    }
    return out;
  }, [filter]);

  function toggleGroup(k: DiagramKind) {
    setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  }
  function toggleSubGroup(key: string) {
    setOpenSubGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  // ── Drag handlers (header is the drag handle) ─────────────────────────
  function onHeaderMouseDown(e: React.MouseEvent) {
    if ((e.target as HTMLElement).closest('button')) return; // header buttons don't drag
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: geom.x, origY: geom.y };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    e.preventDefault();
  }
  function onMouseMove(e: MouseEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    setGeom(g => clampGeometry({ ...g, x: d.origX + dx, y: d.origY + dy }));
  }
  function onMouseUp() {
    dragRef.current = null;
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  }
  useEffect(() => () => {
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // CSS `resize: both` handles the resize gesture. We snapshot the post-
  // resize size with a ResizeObserver so it persists. Read offsetWidth /
  // offsetHeight (outer-box) rather than contentRect (inner-box) so we
  // round-trip the same value we wrote — otherwise every render shaves
  // off the 2 px of borders and the panel slowly shrinks.
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      // Debounce inside an animation frame so a single resize gesture
      // doesn't fire setGeom 60 times.
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!el) return;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        // Skip when we're collapsed (the user can't resize then).
        if (el.classList.contains('collapsed')) return;
        setGeom(g => (Math.abs(w - g.w) <= 1 && Math.abs(h - g.h) <= 1 ? g : { ...g, w, h }));
      });
    });
    ro.observe(el);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Drag-out handlers (HTML5 DnD) ────────────────────────────────────
  function onSnippetDragStart(e: React.DragEvent, snippet: Snippet) {
    e.dataTransfer.setData('text/plain', snippet.code);
    // Custom mime type so EditorPane can tell our snippets apart from
    // arbitrary text drags (eg. a file URL dropped from the OS).
    e.dataTransfer.setData('application/x-plantpad-snippet', snippet.id);
    e.dataTransfer.effectAllowed = 'copy';
  }

  /** Render a flat list of snippet cards. */
  function renderFlat(items: Snippet[]) {
    return (
      <ul className="cheatsheet-snippets">
        {items.map(s => (
          <li
            key={s.id}
            className={`cheatsheet-snippet kind-${s.kind}`}
            draggable
            onDragStart={e => onSnippetDragStart(e, s)}
            onClick={() => onInsert(s.code)}
            title={s.description ?? 'Click to insert · drag for precise placement'}
          >
            <div className="cheatsheet-snippet-row">
              <span className={`cheatsheet-kind-pill ${s.kind}`}>{s.kind}</span>
              <span className="cheatsheet-snippet-title" dangerouslySetInnerHTML={{ __html: s.title }} />
            </div>
            {s.description && <small className="cheatsheet-snippet-desc">{s.description}</small>}
          </li>
        ))}
      </ul>
    );
  }

  /** Render group items, bucketing those with a `subGroup` into expandable
   *  sub-headers so e.g. all 8 participant types live under one "Participants"
   *  toggle instead of spamming the top level. */
  function renderItems(groupKey: DiagramKind, items: Snippet[]) {
    const unGrouped: Snippet[] = [];
    const subBuckets = new Map<string, Snippet[]>();
    for (const s of items) {
      if (s.subGroup) {
        const bucket = subBuckets.get(s.subGroup) ?? [];
        bucket.push(s);
        subBuckets.set(s.subGroup, bucket);
      } else {
        unGrouped.push(s);
      }
    }
    return (
      <>
        {unGrouped.length > 0 && renderFlat(unGrouped)}
        {Array.from(subBuckets.entries()).map(([sub, subItems]) => {
          const key = `${groupKey}:${sub}`;
          const open = openSubGroups.has(key) || !!filter.trim();
          return (
            <div key={key} className="cheatsheet-subgroup">
              <button
                className="cheatsheet-subgroup-header"
                onClick={() => toggleSubGroup(key)}
                title={`${subItems.length} options — each is a single line with its own description`}
              >
                <span className="cheatsheet-group-caret">{open ? '▾' : '▸'}</span>
                <span className="cheatsheet-subgroup-label">{sub}</span>
                <span className="cheatsheet-group-count">{subItems.length}</span>
              </button>
              {open && renderFlat(subItems)}
            </div>
          );
        })}
      </>
    );
  }

  const style: React.CSSProperties = geom.collapsed
    ? { left: geom.x, top: geom.y, width: 200, height: 'auto' }
    : { left: geom.x, top: geom.y, width: geom.w, height: geom.h };

  return (
    <div ref={panelRef} className={`cheatsheet-panel${geom.collapsed ? ' collapsed' : ''}`} style={style}>
      <div className="cheatsheet-header" onMouseDown={onHeaderMouseDown}>
        <span className="cheatsheet-title">📋 Cheatsheet</span>
        <span className="cheatsheet-spacer" />
        <button
          className="cheatsheet-iconbtn"
          title={geom.collapsed ? 'Expand' : 'Collapse'}
          onClick={() => setGeom(g => ({ ...g, collapsed: !g.collapsed }))}
        >{geom.collapsed ? '▢' : '–'}</button>
        <button className="cheatsheet-iconbtn" title="Close" onClick={onClose}>×</button>
      </div>

      {!geom.collapsed && (
        <>
          <div className="cheatsheet-search">
            <input
              type="search"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              placeholder="Filter — type a keyword, diagram, or library"
              autoComplete="off"
            />
          </div>

          <div className="cheatsheet-hint">
            Click to insert at cursor · drag to drop at a specific spot
          </div>

          <div className="cheatsheet-body">
            {SNIPPET_GROUPS.map(group => {
              const items = filteredByGroup.get(group.key) ?? [];
              if (items.length === 0) return null;
              const isOpen = openGroups.has(group.key) || !!filter.trim();
              const isDetected = detected === group.key;
              return (
                <section key={group.key} className={`cheatsheet-group${isDetected ? ' detected' : ''}`}>
                  <button
                    className="cheatsheet-group-header"
                    onClick={() => toggleGroup(group.key)}
                  >
                    <span className="cheatsheet-group-caret">{isOpen ? '▾' : '▸'}</span>
                    <span className="cheatsheet-group-label">{group.label}</span>
                    {isDetected && <span className="cheatsheet-group-badge" title="Detected in current diagram">active</span>}
                    <span className="cheatsheet-group-count">{items.length}</span>
                  </button>
                  {isOpen && (
                    <>
                      {group.hint && <div className="cheatsheet-group-hint">{group.hint}</div>}
                      {renderItems(group.key, items)}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/** Keep the panel header at least partially on-screen so a user can't
 *  drag it where they can no longer grab it. */
function clampGeometry(g: PanelGeometry): PanelGeometry {
  const minVisible = 40;
  const maxX = window.innerWidth - minVisible;
  const maxY = window.innerHeight - minVisible;
  return {
    ...g,
    x: Math.max(-g.w + minVisible, Math.min(maxX, g.x)),
    y: Math.max(0, Math.min(maxY, g.y)),
  };
}
