// packages/plantpad/frontend/src/components/VisualEditor.tsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { SequenceCanvas } from './visual/SequenceCanvas';
import { ClassCanvas } from './visual/ClassCanvas';
import { ComponentCanvas } from './visual/ComponentCanvas';
import { ActivityCanvas } from './visual/ActivityCanvas';
import { StateCanvas } from './visual/StateCanvas';
import { UseCaseCanvas } from './visual/UseCaseCanvas';
import { MindmapCanvas } from './visual/MindmapCanvas';
import { GanttCanvas } from './visual/GanttCanvas';
import { SequenceToolbox, ClassToolbox, ComponentToolbox, ActivityToolbox, StateToolbox, UseCaseToolbox, MindmapToolbox, GanttToolbox } from './visual/ElementToolbox';
import { PropertiesPanel } from './visual/PropertiesPanel';
import { parsePlantUML } from '../lib/plantumlParser';
import { generatePlantUML } from '../lib/plantumlCodegen';
import { VISUAL_TEMPLATES } from '../lib/visualTemplates';
import {
  type VisualDiagram, type SequenceDiagram, type ClassDiagram, type ComponentDiagram,
  type ParticipantKind, type ClassKind, type ComponentKind,
  type RelationshipType, type ComponentLinkStyle,
  type ActivityNodeKind, type StateNodeKind, type UseCaseNodeKind, type UseCaseLinkKind,
  type MindmapDiagram, type GanttDiagram, type GanttTask, type MindmapNode,
  emptySequenceDiagram, emptyClassDiagram, emptyComponentDiagram,
  emptyActivityDiagram, emptyStateDiagram, emptyUseCaseDiagram,
  emptyMindmapDiagram, emptyGanttDiagram,
  makeId, detectDiagramType,
} from '../lib/visualModel';

interface Props {
  source: string;
  onChange: (source: string) => void;
  onExitVisual: () => void;
}

type Mode = 'sequence' | 'class' | 'component' | 'activity' | 'state' | 'usecase' | 'mindmap' | 'gantt';

// Pick the right empty diagram for a given detected type. When the parser
// can't extract anything from the source, we still land the user on the tab
// that matches what their source LOOKS like instead of always falling back
// to Sequence.
function emptyOfType(type: ReturnType<typeof detectDiagramType>): VisualDiagram {
  switch (type) {
    case 'class':     return emptyClassDiagram();
    case 'component': return emptyComponentDiagram();
    case 'activity':  return emptyActivityDiagram();
    case 'state':     return emptyStateDiagram();
    case 'usecase':   return emptyUseCaseDiagram();
    case 'mindmap':   return emptyMindmapDiagram();
    case 'gantt':     return emptyGanttDiagram();
    default:          return emptySequenceDiagram();
  }
}

export function VisualEditor({ source, onChange, onExitVisual }: Props) {
  // Track the source we entered visual mode with so we can warn / recover.
  const initialSourceRef = useRef(source);
  const detectedType = detectDiagramType(source);
  const initialParsed = useRef<VisualDiagram | null>(null);
  if (initialParsed.current === null) {
    // Use the detected type as the fallback shape when parse fails — so
    // opening a class diagram doesn't dump the user on the Sequence tab.
    initialParsed.current = parsePlantUML(source) ?? emptyOfType(detectedType);
  }
  const [diagram, setDiagram] = useState<VisualDiagram>(() => initialParsed.current!);

  // Detect "source has real content but our parser couldn't extract anything" —
  // editing visually will overwrite the user's text. Surface a clear warning.
  const sourceNonTrivial = source.trim().split('\n')
    .filter(l => { const t = l.trim(); return t && !t.startsWith("'") && !t.startsWith('@'); })
    .length > 2;
  function diagramHasContent(d: VisualDiagram): boolean {
    if (d.type === 'sequence') return d.participants.length > 0 || d.messages.length > 0;
    if (d.type === 'class')    return d.classes.length > 0;
    if (d.type === 'component')return d.elements.length > 0;
    if (d.type === 'activity') return d.nodes.length > 0;
    if (d.type === 'state')    return d.nodes.length > 0;
    if (d.type === 'usecase')  return d.nodes.length > 0;
    if (d.type === 'mindmap')  return d.nodes.length > 1; // beyond just root
    if (d.type === 'gantt')    return d.tasks.length > 0;
    return false;
  }
  const wantsWarning = sourceNonTrivial && !diagramHasContent(diagram);
  const [warningDismissed, setWarningDismissed] = useState(false);
  // Re-arm the warning when the underlying content actually changes — so
  // switching files or pasting new source shows it again.
  useEffect(() => { setWarningDismissed(false); }, [source]);
  const showUnparseableWarning = wantsWarning && !warningDismissed;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectedId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;
  function selectOne(id: string | null, opts?: { additive?: boolean }) {
    setSelectedIds(prev => {
      const next = opts?.additive ? new Set(prev) : new Set<string>();
      if (id === null) return next;
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const [relType, setRelType] = useState<RelationshipType>('association');
  const [linkStyle, setLinkStyle] = useState<ComponentLinkStyle>('-->');
  const [useCaseLinkKind, setUseCaseLinkKind] = useState<UseCaseLinkKind>('association');
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [showTemplates, setShowTemplates] = useState<boolean>(false);

  function loadTemplate(source: string) {
    const parsed = parsePlantUML(source);
    if (parsed) {
      setDiagram(parsed);
      onChange(generatePlantUML(parsed));
      undoStack.current.push(diagram);
      redoStack.current = [];
    }
    setShowTemplates(false);
  }

  // Undo / redo
  const undoStack = useRef<VisualDiagram[]>([]);
  const redoStack = useRef<VisualDiagram[]>([]);
  const MAX_STACK = 80;

  // Transaction marker: when set, individual handleDiagramChange calls don't
  // push new undo frames. Used to coalesce 60+ mousemove updates into a single
  // undo entry (one drag = one undo). Set by beginTransaction, cleared by
  // endTransaction. The snapshot held here is what undo will restore to.
  const txnSnapshotRef = useRef<VisualDiagram | null>(null);
  // Always keep a fresh handle to current diagram (closures go stale otherwise).
  const diagramRef = useRef(diagram);
  diagramRef.current = diagram;

  const canVisualize = detectedType !== 'unknown' || ['sequence', 'class', 'component', 'activity', 'state', 'usecase', 'mindmap', 'gantt'].includes(diagram.type);

  const handleDiagramChange = useCallback((next: VisualDiagram) => {
    setDiagram(prev => {
      // Inside a transaction the pre-txn snapshot is already queued — don't
      // record per-frame changes.
      if (txnSnapshotRef.current === null) {
        undoStack.current.push(prev);
        if (undoStack.current.length > MAX_STACK) undoStack.current.shift();
        redoStack.current = [];
      }
      return next;
    });
    onChange(generatePlantUML(next));
  }, [onChange]);

  const beginTransaction = useCallback(() => {
    if (txnSnapshotRef.current === null) {
      txnSnapshotRef.current = diagramRef.current;
    }
  }, []);

  const endTransaction = useCallback(() => {
    const snap = txnSnapshotRef.current;
    txnSnapshotRef.current = null;
    if (snap !== null && snap !== diagramRef.current) {
      undoStack.current.push(snap);
      if (undoStack.current.length > MAX_STACK) undoStack.current.shift();
      redoStack.current = [];
    }
  }, []);

  const undo = useCallback(() => {
    // If we're undoing while a transaction is open, close it without
    // recording anything (the user probably bailed out of a drag).
    txnSnapshotRef.current = null;
    const prev = undoStack.current.pop();
    if (!prev) return;
    setDiagram(current => {
      redoStack.current.push(current);
      onChange(generatePlantUML(prev));
      return prev;
    });
  }, [onChange]);

  const redo = useCallback(() => {
    txnSnapshotRef.current = null;
    const next = redoStack.current.pop();
    if (!next) return;
    setDiagram(current => {
      undoStack.current.push(current);
      onChange(generatePlantUML(next));
      return next;
    });
  }, [onChange]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      const key = e.key.toLowerCase();
      // When focused inside a text field, let the browser handle native undo
      // for the text edit. Our diagram-level undo would otherwise clobber it.
      const tgt = e.target as HTMLElement | null;
      const tag = tgt?.tagName;
      const inTextField = tag === 'INPUT' || tag === 'TEXTAREA' || tgt?.isContentEditable;
      if (inTextField) return;
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redo(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  // Alt+1..8 — quick-switch diagram type tabs.
  useEffect(() => {
    const order: Mode[] = ['sequence', 'class', 'component', 'activity', 'state', 'usecase', 'mindmap', 'gantt'];
    function onKey(e: KeyboardEvent) {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const tgt = e.target as HTMLElement | null;
      const tag = tgt?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tgt?.isContentEditable) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= order.length) {
        e.preventDefault();
        switchDiagramType(order[n - 1]);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Text-input undo coalescing: focus opens a transaction, blur closes it.
  // Result: typing "ClassName" into a name field is ONE undo frame instead of
  // nine. Only applies to text-like inputs; checkboxes / selects / color
  // pickers stay per-event (each click is a discrete user intent).
  useEffect(() => {
    function isCoalescable(el: HTMLElement | null): boolean {
      if (!el) return false;
      if (!el.closest('.properties-panel')) return false;
      if (el.tagName === 'TEXTAREA') return true;
      if (el.tagName === 'INPUT') {
        const t = (el as HTMLInputElement).type;
        return t === 'text' || t === '' || t === 'search' || t === 'number';
      }
      return false;
    }
    function onFocusIn(e: FocusEvent) {
      if (isCoalescable(e.target as HTMLElement)) beginTransaction();
    }
    function onFocusOut(e: FocusEvent) {
      if (isCoalescable(e.target as HTMLElement)) endTransaction();
    }
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [beginTransaction, endTransaction]);

  function addParticipant(kind: ParticipantKind) {
    if (diagram.type !== 'sequence') return;
    const next: SequenceDiagram = {
      ...diagram,
      participants: [...diagram.participants, { id: makeId(), kind, name: `${kind}${diagram.participants.length + 1}` }],
    };
    handleDiagramChange(next);
  }

  function addMessage() {
    if (diagram.type !== 'sequence' || diagram.participants.length < 2) return;
    const next: SequenceDiagram = {
      ...diagram,
      messages: [...diagram.messages, {
        id: makeId(),
        from: diagram.participants[0].id,
        to: diagram.participants[1].id,
        label: 'message',
        style: '->',
      }],
    };
    handleDiagramChange(next);
  }

  function addNote() {
    if (diagram.type !== 'sequence' || diagram.participants.length === 0) return;
    const next: SequenceDiagram = {
      ...diagram,
      notes: [...(diagram.notes ?? []), {
        id: makeId(),
        text: 'Note text',
        participantId: diagram.participants[0].id,
        side: 'right',
      }],
    };
    handleDiagramChange(next);
  }

  function addSequenceGroup(type: 'loop' | 'alt' | 'opt' | 'group' | 'critical') {
    if (diagram.type !== 'sequence') return;
    // Wrap currently-selected messages. If nothing selected, wrap ALL messages
    // so the user can shrink the group afterwards instead of seeing nothing.
    const selectedMsgIds = diagram.messages
      .filter(m => selectedIds.has(m.id))
      .map(m => m.id);
    const messageIds = selectedMsgIds.length > 0
      ? selectedMsgIds
      : diagram.messages.map(m => m.id);
    if (messageIds.length === 0) return;
    const next: SequenceDiagram = {
      ...diagram,
      groups: [...diagram.groups, {
        id: makeId(),
        type,
        label: type === 'alt' ? 'condition' : type === 'loop' ? '1..N' : '',
        messageIds,
      }],
    };
    handleDiagramChange(next);
  }

  function addClass(kind: ClassKind) {
    if (diagram.type !== 'class') return;
    const next: ClassDiagram = {
      ...diagram,
      classes: [...diagram.classes, { id: makeId(), kind, name: `Class${diagram.classes.length + 1}`, members: [] }],
    };
    handleDiagramChange(next);
  }

  function addComponent(kind: ComponentKind) {
    if (diagram.type !== 'component') return;
    const initial: Record<ComponentKind, string> = {
      component: 'C', interface: 'I', database: 'DB', cloud: 'Cloud', node: 'Node', queue: 'Q', actor: 'User', package: 'Pkg',
      person: 'User', system: 'System', container: 'App',
      artifact: 'Art', executable: 'Exe', folder: 'Folder', frame: 'Frame', rectangle: 'Rect', storage: 'Store',
    };
    const next: ComponentDiagram = {
      ...diagram,
      elements: [...diagram.elements, {
        id: makeId(), kind,
        name: `${initial[kind]}${diagram.elements.length + 1}`,
      }],
    };
    handleDiagramChange(next);
  }

  function tidyLayout() {
    // Snap all positioned nodes to a tidy grid (4 cols).
    const cols = 4;
    if (diagram.type === 'class') {
      const W = 220, H = 220, pad = 40;
      handleDiagramChange({
        ...diagram,
        classes: diagram.classes.map((c, i) => ({
          ...c,
          x: pad + (i % cols) * W,
          y: pad + Math.floor(i / cols) * H,
        })),
      });
    } else if (diagram.type === 'component') {
      // H bumped from 110 to 120 so it lands on the 20-px snap grid;
      // otherwise a follow-up drag re-snaps and shifts the layout.
      const W = 200, H = 120, pad = 40;
      handleDiagramChange({
        ...diagram,
        elements: diagram.elements.map((el, i) => ({
          ...el,
          x: pad + (i % cols) * W,
          y: pad + Math.floor(i / cols) * H,
        })),
      });
    }
  }

  function switchDiagramType(type: Mode) {
    if (diagram.type === type) return;
    // If the current canvas has content the user is presumably working on, confirm.
    if (diagramHasContent(diagram)) {
      const ok = window.confirm(`Switch diagram type to ${type}? The current ${diagram.type} diagram will be discarded.`);
      if (!ok) return;
    }
    const next: VisualDiagram =
      type === 'sequence' ? emptySequenceDiagram()
      : type === 'class' ? emptyClassDiagram()
      : type === 'component' ? emptyComponentDiagram()
      : type === 'activity' ? emptyActivityDiagram()
      : type === 'state' ? emptyStateDiagram()
      : type === 'usecase' ? emptyUseCaseDiagram()
      : type === 'mindmap' ? emptyMindmapDiagram()
      : emptyGanttDiagram();
    setDiagram(next);
    undoStack.current.push(diagram);
    redoStack.current = [];
  }

  function addActivityNode(kind: ActivityNodeKind) {
    if (diagram.type !== 'activity') return;
    const label = kind === 'action' ? `Action ${diagram.nodes.length + 1}` : kind === 'decision' ? 'Decision?' : kind === 'note' ? 'Note' : '';
    handleDiagramChange({ ...diagram, nodes: [...diagram.nodes, { id: makeId(), kind, label }] });
  }
  function addStateNode(kind: StateNodeKind) {
    if (diagram.type !== 'state') return;
    const label = kind === 'state' ? `State ${diagram.nodes.length + 1}` : '';
    handleDiagramChange({ ...diagram, nodes: [...diagram.nodes, { id: makeId(), kind, label }] });
  }
  function addUseCaseNode(kind: UseCaseNodeKind) {
    if (diagram.type !== 'usecase') return;
    const label = kind === 'actor' ? 'User' : kind === 'boundary' ? 'System' : 'Use case';
    handleDiagramChange({ ...diagram, nodes: [...diagram.nodes, { id: makeId(), kind, label }] });
  }
  function addMindmapChildToRoot() {
    if (diagram.type !== 'mindmap') return;
    const root = diagram.nodes.find(n => n.parent === null);
    if (!root) return;
    const rightCount = diagram.nodes.filter(n => n.parent === root.id && (n.side ?? 'right') === 'right').length;
    const leftCount = diagram.nodes.filter(n => n.parent === root.id && n.side === 'left').length;
    const side: 'left' | 'right' = rightCount <= leftCount ? 'right' : 'left';
    const newNode: MindmapNode = { id: makeId(), label: 'New idea', depth: 1, parent: root.id, side };
    handleDiagramChange({ ...diagram, nodes: [...diagram.nodes, newNode] });
  }
  function addGanttTask() {
    if (diagram.type !== 'gantt') return;
    const newTask: GanttTask = { id: makeId(), label: `Task ${diagram.tasks.length + 1}`, durationDays: 5 };
    handleDiagramChange({ ...diagram, tasks: [...diagram.tasks, newTask] });
  }

  function restoreOriginal() {
    onChange(initialSourceRef.current);
    onExitVisual();
  }

  // ─── Selection-aware editing helpers ──────────────────────────────────
  // Work uniformly across all three diagram types.

  const clipboardRef = useRef<VisualDiagram | null>(null);

  function deleteSelection() {
    if (selectedIds.size === 0) return;
    if (diagram.type === 'sequence') {
      handleDiagramChange({
        ...diagram,
        participants: diagram.participants.filter(p => !selectedIds.has(p.id)),
        messages: diagram.messages.filter(m => !selectedIds.has(m.id) && !selectedIds.has(m.from) && !selectedIds.has(m.to)),
      });
    } else if (diagram.type === 'class') {
      handleDiagramChange({
        ...diagram,
        classes: diagram.classes.filter(c => !selectedIds.has(c.id)),
        relationships: diagram.relationships.filter(r => !selectedIds.has(r.id) && !selectedIds.has(r.from) && !selectedIds.has(r.to)),
      });
    } else if (diagram.type === 'component') {
      handleDiagramChange({
        ...diagram,
        elements: diagram.elements.filter(e => !selectedIds.has(e.id)),
        links: diagram.links.filter(l => !selectedIds.has(l.id) && !selectedIds.has(l.from) && !selectedIds.has(l.to)),
      });
    } else if (diagram.type === 'activity') {
      handleDiagramChange({
        ...diagram,
        nodes: diagram.nodes.filter(n => !selectedIds.has(n.id)),
        edges: diagram.edges.filter(e => !selectedIds.has(e.id) && !selectedIds.has(e.from) && !selectedIds.has(e.to)),
      });
    } else if (diagram.type === 'state') {
      handleDiagramChange({
        ...diagram,
        nodes: diagram.nodes.filter(n => !selectedIds.has(n.id)),
        transitions: diagram.transitions.filter(t => !selectedIds.has(t.id) && !selectedIds.has(t.from) && !selectedIds.has(t.to)),
      });
    } else if (diagram.type === 'usecase') {
      handleDiagramChange({
        ...diagram,
        nodes: diagram.nodes.filter(n => !selectedIds.has(n.id)),
        links: diagram.links.filter(l => !selectedIds.has(l.id) && !selectedIds.has(l.from) && !selectedIds.has(l.to)),
      });
    } else if (diagram.type === 'mindmap') {
      // Mindmap: walk descendants and remove them too. Root is never deletable.
      const mm = diagram;
      const remove = new Set<string>();
      const collect = (id: string) => {
        remove.add(id);
        mm.nodes.filter(n => n.parent === id).forEach(n => collect(n.id));
      };
      for (const id of selectedIds) {
        const n = mm.nodes.find(x => x.id === id);
        if (n && n.parent !== null) collect(id);
      }
      handleDiagramChange({ ...mm, nodes: mm.nodes.filter(n => !remove.has(n.id)) });
    } else if (diagram.type === 'gantt') {
      handleDiagramChange({
        ...diagram,
        tasks: diagram.tasks.filter(t => !selectedIds.has(t.id)).map(t => ({
          ...t, after: t.after?.filter(d => !selectedIds.has(d)),
        })),
      });
    }
    setSelectedIds(new Set());
  }

  function duplicateSelection() {
    if (selectedIds.size === 0) return;
    const newIdMap = new Map<string, string>();
    selectedIds.forEach(id => newIdMap.set(id, makeId()));
    const newSelection = new Set<string>();
    // Helper: for any edge whose endpoints are BOTH in the selection, return a
    // duplicate edge that connects the new (duplicated) endpoints. Edges that
    // straddle the selection boundary are intentionally NOT duplicated —
    // duplicating them would silently link the new nodes back to originals.
    function dupeEdges<E extends { id: string; from: string; to: string }>(edges: E[]): E[] {
      return edges
        .filter(e => newIdMap.has(e.from) && newIdMap.has(e.to))
        .map(e => ({ ...e, id: makeId(), from: newIdMap.get(e.from)!, to: newIdMap.get(e.to)! }));
    }

    if (diagram.type === 'class') {
      const dupes = diagram.classes
        .filter(c => selectedIds.has(c.id))
        .map(c => {
          const nid = newIdMap.get(c.id)!;
          newSelection.add(nid);
          return {
            ...c,
            id: nid,
            name: `${c.name} copy`,
            x: (c.x ?? 0) + 30,
            y: (c.y ?? 0) + 30,
            members: c.members.map(m => ({ ...m, id: makeId() })),
          };
        });
      handleDiagramChange({
        ...diagram,
        classes: [...diagram.classes, ...dupes],
        relationships: [...diagram.relationships, ...dupeEdges(diagram.relationships)],
      });
    } else if (diagram.type === 'component') {
      const dupes = diagram.elements
        .filter(e => selectedIds.has(e.id))
        .map(e => {
          const nid = newIdMap.get(e.id)!;
          newSelection.add(nid);
          return { ...e, id: nid, alias: undefined, name: `${e.name} copy`, x: (e.x ?? 0) + 30, y: (e.y ?? 0) + 30 };
        });
      handleDiagramChange({
        ...diagram,
        elements: [...diagram.elements, ...dupes],
        links: [...diagram.links, ...dupeEdges(diagram.links)],
      });
    } else if (diagram.type === 'sequence') {
      const dupes = diagram.participants
        .filter(p => selectedIds.has(p.id))
        .map(p => {
          const nid = newIdMap.get(p.id)!;
          newSelection.add(nid);
          return { ...p, id: nid, name: `${p.name} copy` };
        });
      handleDiagramChange({
        ...diagram,
        participants: [...diagram.participants, ...dupes],
        messages: [...diagram.messages, ...dupeEdges(diagram.messages)],
      });
    } else if (diagram.type === 'activity') {
      const dupes = diagram.nodes
        .filter(n => selectedIds.has(n.id))
        .map(n => {
          const nid = newIdMap.get(n.id)!;
          newSelection.add(nid);
          return { ...n, id: nid, label: n.label ? `${n.label} copy` : n.label, x: (n.x ?? 0) + 30, y: (n.y ?? 0) + 30 };
        });
      handleDiagramChange({
        ...diagram,
        nodes: [...diagram.nodes, ...dupes],
        edges: [...diagram.edges, ...dupeEdges(diagram.edges)],
      });
    } else if (diagram.type === 'state') {
      const dupes = diagram.nodes
        .filter(n => selectedIds.has(n.id))
        .map(n => {
          const nid = newIdMap.get(n.id)!;
          newSelection.add(nid);
          return { ...n, id: nid, label: n.label ? `${n.label} copy` : n.label, x: (n.x ?? 0) + 30, y: (n.y ?? 0) + 30 };
        });
      handleDiagramChange({
        ...diagram,
        nodes: [...diagram.nodes, ...dupes],
        transitions: [...diagram.transitions, ...dupeEdges(diagram.transitions)],
      });
    } else if (diagram.type === 'usecase') {
      const dupes = diagram.nodes
        .filter(n => selectedIds.has(n.id))
        .map(n => {
          const nid = newIdMap.get(n.id)!;
          newSelection.add(nid);
          return { ...n, id: nid, alias: undefined, label: `${n.label} copy`, x: (n.x ?? 0) + 30, y: (n.y ?? 0) + 30 };
        });
      handleDiagramChange({
        ...diagram,
        nodes: [...diagram.nodes, ...dupes],
        links: [...diagram.links, ...dupeEdges(diagram.links)],
      });
    }
    setSelectedIds(newSelection);
  }

  function nudgeSelection(dx: number, dy: number) {
    if (selectedIds.size === 0) return;
    if (diagram.type === 'class') {
      handleDiagramChange({
        ...diagram,
        classes: diagram.classes.map(c =>
          selectedIds.has(c.id) ? { ...c, x: Math.max(0, (c.x ?? 0) + dx), y: Math.max(0, (c.y ?? 0) + dy) } : c),
      });
    } else if (diagram.type === 'component') {
      handleDiagramChange({
        ...diagram,
        elements: diagram.elements.map(e =>
          selectedIds.has(e.id) ? { ...e, x: Math.max(0, (e.x ?? 0) + dx), y: Math.max(0, (e.y ?? 0) + dy) } : e),
      });
    } else if (diagram.type === 'activity' || diagram.type === 'state' || diagram.type === 'usecase') {
      const moved = diagram.nodes.map(n =>
        selectedIds.has(n.id) ? { ...n, x: Math.max(0, (n.x ?? 0) + dx), y: Math.max(0, (n.y ?? 0) + dy) } : n);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      handleDiagramChange({ ...diagram, nodes: moved } as any);
    }
  }

  function copySelection() {
    if (selectedIds.size === 0) return;
    if (diagram.type === 'class') {
      const classes = diagram.classes.filter(c => selectedIds.has(c.id));
      const relIds = new Set(classes.map(c => c.id));
      const relationships = diagram.relationships.filter(r => relIds.has(r.from) && relIds.has(r.to));
      clipboardRef.current = { type: 'class', classes, relationships };
    } else if (diagram.type === 'component') {
      const elements = diagram.elements.filter(e => selectedIds.has(e.id));
      const elIds = new Set(elements.map(e => e.id));
      const links = diagram.links.filter(l => elIds.has(l.from) && elIds.has(l.to));
      clipboardRef.current = { type: 'component', elements, links };
    }
  }

  function pasteClipboard() {
    const buf = clipboardRef.current;
    if (!buf) return;
    if (buf.type !== diagram.type) return;
    const idMap = new Map<string, string>();
    const newSel = new Set<string>();

    if (buf.type === 'class' && diagram.type === 'class') {
      const newClasses = buf.classes.map(c => {
        const nid = makeId();
        idMap.set(c.id, nid);
        newSel.add(nid);
        return { ...c, id: nid, x: (c.x ?? 0) + 40, y: (c.y ?? 0) + 40, members: c.members.map(m => ({ ...m, id: makeId() })) };
      });
      const newRels = buf.relationships.map(r => ({
        ...r, id: makeId(),
        from: idMap.get(r.from) ?? r.from,
        to: idMap.get(r.to) ?? r.to,
      }));
      handleDiagramChange({ ...diagram, classes: [...diagram.classes, ...newClasses], relationships: [...diagram.relationships, ...newRels] });
    } else if (buf.type === 'component' && diagram.type === 'component') {
      const newElements = buf.elements.map(e => {
        const nid = makeId();
        idMap.set(e.id, nid);
        newSel.add(nid);
        return { ...e, id: nid, alias: undefined, x: (e.x ?? 0) + 40, y: (e.y ?? 0) + 40 };
      });
      const newLinks = buf.links.map(l => ({
        ...l, id: makeId(),
        from: idMap.get(l.from) ?? l.from,
        to: idMap.get(l.to) ?? l.to,
      }));
      handleDiagramChange({ ...diagram, elements: [...diagram.elements, ...newElements], links: [...diagram.links, ...newLinks] });
    }
    setSelectedIds(newSel);
  }

  // Global keyboard shortcuts for visual editor
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Don't hijack while typing in an input or contenteditable.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const meta = e.metaKey || e.ctrlKey;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
      if (meta && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicateSelection(); return; }
      if (meta && (e.key === 'c' || e.key === 'C')) { copySelection(); return; }
      if (meta && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); pasteClipboard(); return; }
      const step = e.shiftKey ? 1 : 10;
      if (e.key === 'ArrowLeft')  { e.preventDefault(); nudgeSelection(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudgeSelection(step, 0); }
      else if (e.key === 'ArrowUp')    { e.preventDefault(); nudgeSelection(0, -step); }
      else if (e.key === 'ArrowDown')  { e.preventDefault(); nudgeSelection(0, step); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, diagram]);

  return (
    <div className="visual-editor">
      <div className="visual-editor-toolbar">
        <div className="ve-type-toggle">
          <button className={diagram.type === 'sequence' ? 'active' : ''} onClick={() => switchDiagramType('sequence')}>Sequence</button>
          <button className={diagram.type === 'class' ? 'active' : ''} onClick={() => switchDiagramType('class')}>Class</button>
          <button className={diagram.type === 'component' ? 'active' : ''} onClick={() => switchDiagramType('component')}>Component</button>
          <button className={diagram.type === 'activity' ? 'active' : ''} onClick={() => switchDiagramType('activity')}>Activity</button>
          <button className={diagram.type === 'state' ? 'active' : ''} onClick={() => switchDiagramType('state')}>State</button>
          <button className={diagram.type === 'usecase' ? 'active' : ''} onClick={() => switchDiagramType('usecase')}>Use case</button>
          <button className={diagram.type === 'mindmap' ? 'active' : ''} onClick={() => switchDiagramType('mindmap')}>Mindmap</button>
          <button className={diagram.type === 'gantt' ? 'active' : ''} onClick={() => switchDiagramType('gantt')}>Gantt</button>
        </div>
        {selectedIds.size > 0 && (
          <div className="ve-selection-bar">
            <span className="ve-selection-count">{selectedIds.size} selected</span>
            <button className="btn sm" onClick={duplicateSelection} title="Duplicate (⌘D)">⎘ Duplicate</button>
            <button className="btn sm danger" onClick={deleteSelection} title="Delete (Del)">🗑 Delete</button>
          </div>
        )}
        <div className="ve-toolbar-spacer" />
        <span className="ve-hint">Drag · hover-link · dbl-click rename · arrows nudge · ⌘D dup · ⌘C/V copy</span>
        <label className="ve-snap-toggle" title="Snap node positions to a 20-px grid while dragging">
          <input type="checkbox" checked={snapToGrid} onChange={e => setSnapToGrid(e.target.checked)} />
          Snap
        </label>
        <button className="btn sm" onClick={() => setShowTemplates(true)} title="Start from a template">📄 Templates</button>
        <button className="btn sm" onClick={undo} title="Undo (⌘Z)">↶</button>
        <button className="btn sm" onClick={redo} title="Redo (⇧⌘Z)">↷</button>
        {(diagram.type === 'class' || diagram.type === 'component') && (
          <button
            className="btn sm"
            onClick={tidyLayout}
            title="Snap all nodes to a clean grid"
          >
            ⊞ Tidy
          </button>
        )}
        <button className="btn sm" onClick={onExitVisual} title="Switch back to text editor">← Text mode</button>
      </div>

      {showUnparseableWarning && (
        <div className="ve-warning">
          <span>
            ⚠ {detectedType !== 'unknown'
              ? <>This looks like a <strong>{detectedType}</strong> diagram but the visual editor can't fully parse it (uses <code>!include</code>, macros, or syntax not yet supported).</>
              : <>Visual editor can't parse this source (uses <code>!include</code>, <code>C4</code> macros, or <code>note</code> blocks).</>
            } Editing here will replace the original.
          </span>
          <button className="btn sm" onClick={restoreOriginal}>Keep my text</button>
          <button
            className="ve-warning-close"
            type="button"
            onClick={() => setWarningDismissed(true)}
            title="Dismiss"
            aria-label="Dismiss warning"
          >×</button>
        </div>
      )}

      <div className={`visual-editor-body${snapToGrid ? ' snap-on' : ''}`}>
        {diagram.type === 'sequence' && (
          <SequenceToolbox
            onAddParticipant={addParticipant}
            onAddMessage={addMessage}
            onAddGroup={addSequenceGroup}
            onAddNote={addNote}
          />
        )}
        {diagram.type === 'class' && (
          <ClassToolbox
            onAddClass={addClass}
            currentRelType={relType}
            onSelectRelType={setRelType}
          />
        )}
        {diagram.type === 'component' && (
          <ComponentToolbox
            onAddComponent={addComponent}
            currentLinkStyle={linkStyle}
            onSelectLinkStyle={setLinkStyle}
          />
        )}
        {diagram.type === 'activity' && (
          <ActivityToolbox onAddNode={addActivityNode} />
        )}
        {diagram.type === 'state' && (
          <StateToolbox onAddNode={addStateNode} />
        )}
        {diagram.type === 'usecase' && (
          <UseCaseToolbox
            onAddNode={addUseCaseNode}
            currentLinkKind={useCaseLinkKind}
            onSelectLinkKind={setUseCaseLinkKind}
          />
        )}
        {diagram.type === 'mindmap' && <MindmapToolbox onAddChildToRoot={addMindmapChildToRoot} />}
        {diagram.type === 'gantt' && <GanttToolbox onAddTask={addGanttTask} />}

        <div className="visual-canvas-area">
          {!canVisualize ? (
            <div className="visual-unsupported">
              <p>This diagram type can't be edited visually yet.</p>
              <p>Supported: sequence, class, and component diagrams.</p>
            </div>
          ) : (
            <>
              {diagram.type === 'sequence' && (
                <SequenceCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                />
              )}
              {diagram.type === 'class' && (
                <ClassCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                  relationshipType={relType}
                  snapToGrid={snapToGrid}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
              {diagram.type === 'component' && (
                <ComponentCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                  linkStyle={linkStyle}
                  snapToGrid={snapToGrid}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
              {diagram.type === 'activity' && (
                <ActivityCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                  snapToGrid={snapToGrid}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
              {diagram.type === 'state' && (
                <StateCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                  snapToGrid={snapToGrid}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
              {diagram.type === 'usecase' && (
                <UseCaseCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onSelectMany={setSelectedIds}
                  onChange={handleDiagramChange}
                  linkKind={useCaseLinkKind}
                  snapToGrid={snapToGrid}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
              {diagram.type === 'mindmap' && (
                <MindmapCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onChange={handleDiagramChange}
                />
              )}
              {diagram.type === 'gantt' && (
                <GanttCanvas
                  diagram={diagram}
                  selectedIds={selectedIds}
                  onSelect={selectOne}
                  onChange={handleDiagramChange}
                  beginTransaction={beginTransaction}
                  endTransaction={endTransaction}
                />
              )}
            </>
          )}
        </div>

        <PropertiesPanel
          diagram={diagram}
          selectedId={selectedId}
          onChange={handleDiagramChange}
        />
      </div>

      {showTemplates && (
        <div className="scrim" onMouseDown={() => setShowTemplates(false)}>
          <div className="modal ve-templates-modal" onMouseDown={e => e.stopPropagation()}>
            <div className="modal-hdr">
              <div className="ttl">Start from a template</div>
              <button className="modal-close" onClick={() => setShowTemplates(false)}>×</button>
            </div>
            <div className="ve-templates-grid">
              {VISUAL_TEMPLATES.map(t => (
                <button key={t.id} className="ve-template-card" onClick={() => loadTemplate(t.source)}>
                  <div className="ve-template-type">{t.type}</div>
                  <strong>{t.label}</strong>
                  <small>{t.description}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
