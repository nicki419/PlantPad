// packages/plantpad/frontend/src/lib/plantumlCodegen.ts
import type {
  SequenceDiagram, ClassDiagram, VisualDiagram, SequenceParticipant, ClassElement, ClassRelationship,
  ComponentDiagram, ComponentElement, ComponentLink,
  ActivityDiagram, ActivityNode, StateDiagram, UseCaseDiagram,
  MindmapDiagram, GanttDiagram,
} from './visualModel';

const RELATIONSHIP_SYMBOLS: Record<string, string> = {
  extends: '<|--',
  implements: '<|..',
  composition: '*--',
  aggregation: 'o--',
  association: '-->',
  dependency: '..>',
  realization: '..|>',
};

function generateParticipant(p: SequenceParticipant): string {
  const hasAlias = p.alias && p.alias !== p.name;
  const displayPart = `"${p.name}"`;
  const aliasPart = hasAlias ? ` as ${p.alias}` : '';
  const color = p.color ? ` #${p.color.replace('#', '')}` : '';
  return `${p.kind} ${displayPart}${aliasPart}${color}`;
}

function generateClass(c: ClassElement): string {
  const lines: string[] = [];
  const stereotype = c.stereotype ? ` <<${c.stereotype}>>` : '';
  const color = c.color ? ` #${c.color.replace('#', '')}` : '';
  lines.push(`${c.kind} "${c.name}"${stereotype}${color} {`);
  for (const m of c.members) {
    const static_ = m.isStatic ? '{static} ' : '';
    const abstract_ = m.isAbstract ? '{abstract} ' : '';
    const type_ = m.type ? `: ${m.type}` : '';
    const parens = m.isMethod ? '()' : '';
    lines.push(`  ${m.visibility}${static_}${abstract_}${m.name}${parens}${type_}`);
  }
  lines.push('}');
  if (c.note) {
    const noteLines = c.note.split('\n');
    if (noteLines.length === 1) {
      lines.push(`note left of "${c.name}" : ${noteLines[0]}`);
    } else {
      lines.push(`note left of "${c.name}"`);
      for (const nl of noteLines) lines.push(nl);
      lines.push('end note');
    }
  }
  return lines.join('\n');
}

function generateRelationship(r: ClassRelationship): string {
  const sym = RELATIONSHIP_SYMBOLS[r.type] ?? '--';
  const fromLabel = r.fromLabel ? ` "${r.fromLabel}"` : '';
  const toLabel = r.toLabel ? ` "${r.toLabel}"` : '';
  const centerLabel = r.centerLabel ? ` : ${r.centerLabel}` : '';
  return `"${r.from}"${fromLabel} ${sym}${toLabel} "${r.to}"${centerLabel}`;
}

export function generateSequence(diagram: SequenceDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);

  // Preserved directives (!include, !define, skinparam, etc.) come right after
  // @startuml/title so includes resolve before anything that needs them.
  // Without this the round-trip silently strips user customizations.
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');

  for (const p of diagram.participants) {
    lines.push(generateParticipant(p));
  }
  if (diagram.participants.length > 0) lines.push('');
  // Filter orphaned messages: an endpoint may have been deleted but the
  // message wasn't removed. Emitting it would produce broken PlantUML.
  const participantIds = new Set(diagram.participants.map(p => p.id));
  const liveMessages = diagram.messages.filter(m => participantIds.has(m.from) && participantIds.has(m.to));
  // Build group lookup: which message id starts/ends which groups (in order).
  // Multiple groups can start at the same message — we open them outermost-first.
  const groups = diagram.groups ?? [];
  const groupOpenAt = new Map<string, typeof groups>();   // msgId → groups opening at that message
  const groupCloseAt = new Map<string, typeof groups>();  // msgId → groups closing at that message
  for (const g of groups) {
    const memberIds = g.messageIds.filter(id => liveMessages.some(m => m.id === id));
    if (memberIds.length === 0) continue;
    const first = memberIds[0];
    const last = memberIds[memberIds.length - 1];
    if (!groupOpenAt.has(first)) groupOpenAt.set(first, []);
    if (!groupCloseAt.has(last)) groupCloseAt.set(last, []);
    groupOpenAt.get(first)!.push(g);
    groupCloseAt.get(last)!.unshift(g);  // unshift so closes are in reverse open-order
  }
  let indent = '';
  for (const msg of liveMessages) {
    // Open any groups starting at this message.
    const opens = groupOpenAt.get(msg.id) ?? [];
    for (const g of opens) {
      const label = g.label ? ` ${g.label}` : '';
      lines.push(`${indent}${g.type}${label}`);
      indent += '  ';
    }
    const fromParticipant = diagram.participants.find(p => p.id === msg.from);
    const toParticipant = diagram.participants.find(p => p.id === msg.to);
    const fromName = fromParticipant
      ? (fromParticipant.alias && fromParticipant.alias !== fromParticipant.name
          ? fromParticipant.alias
          : `"${fromParticipant.name}"`)
      : msg.from;
    const toName = toParticipant
      ? (toParticipant.alias && toParticipant.alias !== toParticipant.name
          ? toParticipant.alias
          : `"${toParticipant.name}"`)
      : msg.to;
    if (msg.activate) lines.push(`${indent}activate ${toName}`);
    lines.push(`${indent}${fromName} ${msg.style} ${toName}: ${msg.label}`);
    if (msg.deactivate) lines.push(`${indent}deactivate ${toName}`);
    // Close groups ending at this message (in reverse-open order).
    const closes = groupCloseAt.get(msg.id) ?? [];
    for (const _g of closes) {
      indent = indent.slice(2);
      lines.push(`${indent}end`);
    }
  }

  // Notes (emitted after messages — order within the message timeline is not
  // currently modeled, so notes always render at the end of the sequence).
  const notes = diagram.notes ?? [];
  const nameOf = (id: string) => {
    const p = diagram.participants.find(x => x.id === id);
    if (!p) return `"${id}"`;
    return p.alias && p.alias !== p.name ? p.alias : `"${p.name}"`;
  };
  for (const note of notes) {
    if (!participantIds.has(note.participantId)) continue;
    const color = note.color ? ` #${note.color.replace('#', '')}` : '';
    if (note.side === 'over') {
      const all = [note.participantId, ...(note.overParticipantIds ?? [])]
        .filter(id => participantIds.has(id))
        .map(nameOf)
        .join(', ');
      // Multi-line notes use a note block; single-line uses inline.
      const ls = note.text.split('\n');
      if (ls.length === 1) {
        lines.push(`note over ${all}${color} : ${ls[0]}`);
      } else {
        lines.push(`note over ${all}${color}`);
        for (const l of ls) lines.push(l);
        lines.push('end note');
      }
    } else {
      const ls = note.text.split('\n');
      if (ls.length === 1) {
        lines.push(`note ${note.side} of ${nameOf(note.participantId)}${color} : ${ls[0]}`);
      } else {
        lines.push(`note ${note.side} of ${nameOf(note.participantId)}${color}`);
        for (const l of ls) lines.push(l);
        lines.push('end note');
      }
    }
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

export function generateClass_(diagram: ClassDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);

  // Preserve user-supplied directives (skinparam, !include, hide empty members, …).
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');

  // Group classes by package so we can emit `package "Name" { ... }` blocks.
  // Classes with no packageName are emitted at top level.
  const byPackage = new Map<string, ClassElement[]>();
  const topLevel: ClassElement[] = [];
  for (const c of diagram.classes) {
    if (c.packageName) {
      if (!byPackage.has(c.packageName)) byPackage.set(c.packageName, []);
      byPackage.get(c.packageName)!.push(c);
    } else {
      topLevel.push(c);
    }
  }
  for (const c of topLevel) {
    lines.push(generateClass(c));
    lines.push('');
  }
  // Emit each declared package with its classes inside. Also emit any
  // ad-hoc package referenced by a class but not declared in `packages`.
  const declaredPackages = new Set((diagram.packages ?? []).map(p => p.name));
  const allPackageNames = new Set<string>([
    ...(diagram.packages ?? []).map(p => p.name),
    ...byPackage.keys(),
  ]);
  for (const pkgName of allPackageNames) {
    const pkg = (diagram.packages ?? []).find(p => p.name === pkgName);
    const color = pkg?.color ? ` #${pkg.color.replace('#', '')}` : '';
    lines.push(`package "${pkgName}"${color} {`);
    for (const c of byPackage.get(pkgName) ?? []) {
      // Indent each line of the class definition.
      const cls = generateClass(c).split('\n').map(l => '  ' + l).join('\n');
      lines.push(cls);
      lines.push('');
    }
    lines.push('}');
    lines.push('');
    void declaredPackages; // referenced for clarity above
  }
  // Drop relationships pointing at deleted classes.
  const classIds = new Set(diagram.classes.map(c => c.id));
  const liveRelationships = diagram.relationships.filter(r => classIds.has(r.from) && classIds.has(r.to));
  for (const r of liveRelationships) {
    const fromClass = diagram.classes.find(c => c.id === r.from);
    const toClass = diagram.classes.find(c => c.id === r.to);
    const rel: ClassRelationship = {
      ...r,
      from: fromClass?.name ?? r.from,
      to: toClass?.name ?? r.to,
    };
    lines.push(generateRelationship(rel));
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

function generateComponentElement(e: ComponentElement): string {
  const id = e.alias || e.name;
  // C4 model elements re-emit as their macro form so they round-trip with the includes.
  if (e.kind === 'person') {
    const descr = e.description ? `, "${e.description}"` : '';
    return `Person(${id}, "${e.name}"${descr})`;
  }
  if (e.kind === 'system') {
    const descr = e.description ? `, "${e.description}"` : '';
    return `System(${id}, "${e.name}"${descr})`;
  }
  if (e.kind === 'container') {
    const tech = e.technology ?? '';
    const descr = e.description ?? '';
    return `Container(${id}, "${e.name}", "${tech}", "${descr}")`;
  }
  const aliasPart = e.alias && e.alias !== e.name ? ` as ${e.alias}` : '';
  const colorPart = e.color ? ` #${e.color.replace('#', '')}` : '';
  if (e.kind === 'component') return `[${e.name}]${aliasPart}${colorPart}`;
  if (e.kind === 'actor') return `actor "${e.name}"${aliasPart}${colorPart}`;
  return `${e.kind} "${e.name}"${aliasPart}${colorPart}`;
}

function generateComponentLink(l: ComponentLink, elements: ComponentElement[]): string {
  const renderRef = (id: string): string => {
    const el = elements.find(e => e.id === id);
    if (!el) return `"${id}"`;
    if (el.alias && el.alias !== el.name) return el.alias;
    if (el.kind === 'component') return `[${el.name}]`;
    return `"${el.name}"`;
  };
  const label = l.label ? ` : ${l.label}` : '';
  return `${renderRef(l.from)} ${l.style} ${renderRef(l.to)}${label}`;
}

export function generateComponent(diagram: ComponentDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);

  // Preserved directives (!include, !define, skinparam, etc.) come right after @startuml/title
  // so includes resolve before the elements that need them.
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }

  // C4 kinds (person/system/container) emit macros like Person(...), System(...)
  // and Container(...). Those macros are defined by the C4-PlantUML stdlib;
  // without the include, PlantUML errors out with "syntax error". Auto-prepend
  // <C4/C4_Container> (which transitively pulls in C4_Context) when any C4
  // kind is used and the include isn't already in preserved.
  const usesC4 = diagram.elements.some(e =>
    e.kind === 'person' || e.kind === 'system' || e.kind === 'container');
  const preservedStr = (diagram.preserved ?? []).join('\n');
  const hasC4Include = /!include\s*<?C4[/_]/i.test(preservedStr)
    || /C4-PlantUML/.test(preservedStr);
  if (usesC4 && !hasC4Include) {
    if (lines[lines.length - 1] !== '') lines.push('');
    lines.push('!include <C4/C4_Container>');
  }

  lines.push('');

  // Group elements by parent (top-level first, then nested under each package).
  const topLevel = diagram.elements.filter(e => !e.parent);
  const childrenOf: Record<string, ComponentElement[]> = {};
  for (const e of diagram.elements) {
    if (e.parent) (childrenOf[e.parent] ||= []).push(e);
  }

  function emitElement(e: ComponentElement, indent: string) {
    lines.push(indent + generateComponentElement(e));
    // Sprite macros (Azure/AWS) get re-emitted after the element so the styling round-trips.
    if (e.sprite) lines.push(`${indent}${e.sprite}(${e.alias || e.name})`);
  }

  for (const e of topLevel) {
    if (e.kind === 'package' && (childrenOf[e.id]?.length ?? 0) > 0) {
      lines.push(`package "${e.name}" {`);
      for (const child of childrenOf[e.id]) emitElement(child, '  ');
      lines.push('}');
    } else {
      emitElement(e, '');
    }
  }
  if (diagram.elements.length > 0) lines.push('');
  const elementIds = new Set(diagram.elements.map(e => e.id));
  const liveLinks = diagram.links.filter(l => elementIds.has(l.from) && elementIds.has(l.to));
  for (const link of liveLinks) {
    lines.push(generateComponentLink(link, diagram.elements));
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

// ─── Activity ─────────────────────────────────────────────────────────────

export function generateActivity(diagram: ActivityDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');

  // Walk the graph from a start node. If the model fits a linear-with-if/else shape,
  // emit the structured form. Otherwise emit explicit state-style declarations.
  const startNode = diagram.nodes.find(n => n.kind === 'start');
  // Drop orphaned edges (endpoint deleted) before building lookup tables.
  const activityNodeIds = new Set(diagram.nodes.map(n => n.id));
  const liveEdges = diagram.edges.filter(e => activityNodeIds.has(e.from) && activityNodeIds.has(e.to));
  const outgoing = new Map<string, typeof diagram.edges>();
  for (const e of liveEdges) {
    const arr = outgoing.get(e.from) ?? [];
    arr.push(e);
    outgoing.set(e.from, arr);
  }
  const incoming = new Map<string, number>();
  for (const e of liveEdges) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);

  // Try linear walk: if every visited node has ≤1 incoming + the only branches come from decisions.
  const visited = new Set<string>();
  // Track current swim lane so we emit `|lane|` headers only when it changes.
  let currentLane: string | undefined = undefined;
  function emitLaneIfChanged(node: ActivityNode, indent: string) {
    if (node.swimlane && node.swimlane !== currentLane) {
      currentLane = node.swimlane;
      lines.push(`${indent}|${node.swimlane}|`);
    }
  }

  function walk(nodeId: string, indent: string): boolean {
    if (visited.has(nodeId)) return false; // cycle
    visited.add(nodeId);
    const node = diagram.nodes.find(n => n.id === nodeId);
    if (!node) return true;
    const out = outgoing.get(nodeId) ?? [];
    emitLaneIfChanged(node, indent);

    if (node.kind === 'start') lines.push(`${indent}start`);
    else if (node.kind === 'stop') { lines.push(`${indent}stop`); return true; }
    else if (node.kind === 'action') lines.push(`${indent}:${node.label};`);
    else if (node.kind === 'note') lines.push(`${indent}note right\n${indent}  ${node.label}\n${indent}end note`);
    else if (node.kind === 'merge') { /* implicit merge; no syntax */ }
    else if (node.kind === 'fork') {
      // Emit each outgoing branch in a fork / fork again / end fork block.
      if (out.length >= 2) {
        lines.push(`${indent}fork`);
        walk(out[0].to, indent + '  ');
        for (let i = 1; i < out.length; i++) {
          lines.push(`${indent}fork again`);
          walk(out[i].to, indent + '  ');
        }
        lines.push(`${indent}end fork`);
        return true;
      }
      // Fall through for degenerate fork with <2 outgoing.
    }
    else if (node.kind === 'join') {
      // Joins are implicit at end-of-fork; no explicit syntax needed.
      // Continue linearly from the first outgoing edge.
    }
    else if (node.kind === 'decision') {
      const yesEdge = out.find(e => /^y(es)?$/i.test(e.label ?? 'yes')) ?? out[0];
      const noEdge  = out.find(e => e !== yesEdge);
      const yesLabel = yesEdge?.label ?? 'yes';
      const noLabel = noEdge?.label ?? 'no';
      lines.push(`${indent}if (${node.label}) then (${yesLabel})`);
      if (yesEdge) walk(yesEdge.to, indent + '  ');
      lines.push(`${indent}else (${noLabel})`);
      if (noEdge) walk(noEdge.to, indent + '  ');
      lines.push(`${indent}endif`);
      return true;
    }
    // Continue linear walk for non-decision, non-stop nodes
    if (out.length === 1) return walk(out[0].to, indent);
    return true;
  }

  if (startNode) {
    walk(startNode.id, '');
  } else {
    // No start node — just dump actions in a list
    for (const n of diagram.nodes) {
      if (n.kind === 'action') lines.push(`:${n.label};`);
      else if (n.kind === 'stop') lines.push('stop');
    }
  }
  // Ensure terminal "stop" if no stop node was emitted
  if (!lines.some(l => l.trim() === 'stop')) lines.push('stop');

  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

// ─── State ────────────────────────────────────────────────────────────────

export function generateState(diagram: StateDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');

  // Use alias for each state so labels with spaces/punctuation work.
  const aliasOf = new Map<string, string>();
  let n = 0;
  function aliasFor(id: string): string {
    if (aliasOf.has(id)) return aliasOf.get(id)!;
    const node = diagram.nodes.find(x => x.id === id);
    if (!node) return id;
    if (node.kind === 'start' || node.kind === 'stop') {
      aliasOf.set(id, '[*]');
      return '[*]';
    }
    const a = `s${++n}`;
    aliasOf.set(id, a);
    return a;
  }

  // Composite-state emission: group by parent, walk top-level (no parent) first,
  // and for each composite, emit `state Parent { ... }` containing children.
  const childrenOf = new Map<string | undefined, typeof diagram.nodes>();
  for (const n of diagram.nodes) {
    const key = n.parent;
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key)!.push(n);
  }
  function emitState(node: typeof diagram.nodes[number], indent: string) {
    if (node.kind === 'start' || node.kind === 'stop') return;
    const a = aliasFor(node.id);
    const stereo = node.kind === 'choice' ? ' <<choice>>' : node.kind === 'fork' ? ' <<fork>>' : node.kind === 'join' ? ' <<join>>' : '';
    const kids = (childrenOf.get(node.id) ?? []).filter(c => c.kind !== 'start' && c.kind !== 'stop');
    if (kids.length > 0) {
      // Composite state: nested block.
      lines.push(`${indent}state "${node.label || a}" as ${a}${stereo} {`);
      if (node.entryAction) lines.push(`${indent}  ${a} : entry / ${node.entryAction}`);
      if (node.exitAction)  lines.push(`${indent}  ${a} : exit / ${node.exitAction}`);
      if (node.body) {
        for (const bl of node.body.split('\n')) {
          if (bl.trim()) lines.push(`${indent}  ${a} : ${bl}`);
        }
      }
      for (const child of kids) emitState(child, indent + '  ');
      lines.push(`${indent}}`);
    } else {
      lines.push(`${indent}state "${node.label || a}" as ${a}${stereo}`);
      if (node.entryAction) lines.push(`${indent}${a} : entry / ${node.entryAction}`);
      if (node.exitAction)  lines.push(`${indent}${a} : exit / ${node.exitAction}`);
      if (node.body) {
        for (const bl of node.body.split('\n')) {
          if (bl.trim()) lines.push(`${indent}${a} : ${bl}`);
        }
      }
    }
  }
  for (const node of (childrenOf.get(undefined) ?? [])) {
    emitState(node, '');
  }
  if (diagram.nodes.length > 0) lines.push('');
  const stateNodeIds = new Set(diagram.nodes.map(n => n.id));
  const liveTransitions = diagram.transitions.filter(t => stateNodeIds.has(t.from) && stateNodeIds.has(t.to));
  for (const t of liveTransitions) {
    const from = aliasFor(t.from);
    const to = aliasFor(t.to);
    const label = t.label ? ` : ${t.label}` : '';
    lines.push(`${from} --> ${to}${label}`);
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

// ─── Use case ─────────────────────────────────────────────────────────────

export function generateUseCase(diagram: UseCaseDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');

  function renderRef(node: { id: string; kind: string; label: string; alias?: string } | undefined): string {
    if (!node) return '?';
    if (node.alias) return node.alias;
    if (node.kind === 'actor') return `:${node.label}:`;
    if (node.kind === 'usecase') return `(${node.label})`;
    return `"${node.label}"`;
  }

  const idToNode: Record<string, typeof diagram.nodes[0]> = {};
  diagram.nodes.forEach(n => { idToNode[n.id] = n; });

  // Declare aliased actors/usecases first so refs are unambiguous.
  for (const node of diagram.nodes) {
    if (node.kind === 'boundary') continue;
    if (node.alias) {
      if (node.kind === 'actor')   lines.push(`actor "${node.label}" as ${node.alias}`);
      else if (node.kind === 'usecase') lines.push(`usecase "${node.label}" as ${node.alias}`);
    }
  }

  // Boundary blocks with nested children.
  const childrenOf = new Map<string, typeof diagram.nodes>();
  for (const n of diagram.nodes) {
    if (n.parent) {
      const arr = childrenOf.get(n.parent) ?? [];
      arr.push(n);
      childrenOf.set(n.parent, arr);
    }
  }
  for (const b of diagram.nodes.filter(n => n.kind === 'boundary')) {
    lines.push(`rectangle "${b.label}" {`);
    for (const child of childrenOf.get(b.id) ?? []) {
      lines.push(`  ${renderRef(child)}`);
    }
    lines.push('}');
  }

  if (diagram.nodes.length > 0) lines.push('');
  const usecaseNodeIds = new Set(diagram.nodes.map(n => n.id));
  const liveUcLinks = diagram.links.filter(l => usecaseNodeIds.has(l.from) && usecaseNodeIds.has(l.to));
  for (const l of liveUcLinks) {
    const arrow = l.kind === 'include' ? '..>' : l.kind === 'extend' ? '..>' : l.kind === 'generalization' ? '<|--' : '-->';
    const stereo = l.kind === 'include' ? ' : <<include>>' : l.kind === 'extend' ? ' : <<extend>>' : '';
    const label = l.label ? ` : ${l.label}` : stereo;
    lines.push(`${renderRef(idToNode[l.from])} ${arrow} ${renderRef(idToNode[l.to])}${label}`);
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

// ─── Mindmap ──────────────────────────────────────────────────────────────

export function generateMindmap(diagram: MindmapDiagram): string {
  const lines: string[] = ['@startmindmap'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  lines.push('');
  // Walk depth-first from root, emitting `*+` / `*+_` lines.
  function emit(parentId: string | null) {
    for (const n of diagram.nodes.filter(n => n.parent === parentId)) {
      const stars = '*'.repeat(n.depth + 1);
      const sideMark = n.side === 'left' ? '_' : '';
      const color = n.color ? ` [#${n.color.replace('#', '')}]` : '';
      lines.push(`${stars}${sideMark}${color} ${n.label}`);
      emit(n.id);
    }
  }
  const root = diagram.nodes.find(n => n.parent === null);
  if (root) {
    lines.push(`* ${root.label}`);
    emit(root.id);
  }
  lines.push('');
  lines.push('@endmindmap');
  return lines.join('\n');
}

// ─── Gantt ────────────────────────────────────────────────────────────────

export function generateGantt(diagram: GanttDiagram): string {
  const lines: string[] = ['@startgantt'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  if (diagram.preserved && diagram.preserved.length > 0) {
    lines.push('');
    for (const p of diagram.preserved) lines.push(p);
  }
  if (diagram.projectStart) lines.push(`Project starts ${diagram.projectStart}`);
  // Calendar exclusions — must appear before tasks so PlantUML factors them in.
  if (diagram.skipWeekends) {
    lines.push('saturday are closed');
    lines.push('sunday are closed');
  }
  for (const h of diagram.holidays ?? []) {
    lines.push(`${h} is closed`);
  }
  lines.push('');
  for (const task of diagram.tasks) {
    if (task.milestone) {
      // Single-day milestone marker. PlantUML: `[label] happens at <date>`.
      const when = task.start ?? diagram.projectStart;
      if (when) lines.push(`[${task.label}] happens at ${when}`);
      else lines.push(`[${task.label}] happens at start`);
      continue;
    }
    if (task.start && task.end) {
      lines.push(`[${task.label}] starts ${task.start} and ends ${task.end}`);
    } else {
      lines.push(`[${task.label}] lasts ${task.durationDays ?? 5} days`);
    }
    // Per-task color: `[label] is colored in <color>` (hex or named).
    if (task.color) {
      const c = /^[0-9a-fA-F]{3,8}$/.test(task.color) ? `#${task.color}` : task.color;
      lines.push(`[${task.label}] is colored in ${c}`);
    }
    // Progress %: `[label] is 50% complete`.
    if (task.progress !== undefined && task.progress > 0) {
      const pct = Math.max(0, Math.min(100, Math.round(task.progress)));
      lines.push(`[${task.label}] is ${pct}% complete`);
    }
  }
  for (const task of diagram.tasks) {
    for (const depId of task.after ?? []) {
      const dep = diagram.tasks.find(t => t.id === depId);
      if (dep) lines.push(`[${dep.label}] -> [${task.label}]`);
    }
  }
  lines.push('');
  lines.push('@endgantt');
  return lines.join('\n');
}

export function generatePlantUML(diagram: VisualDiagram): string {
  if (diagram.type === 'sequence') return generateSequence(diagram);
  if (diagram.type === 'class') return generateClass_(diagram);
  if (diagram.type === 'component') return generateComponent(diagram);
  if (diagram.type === 'activity') return generateActivity(diagram);
  if (diagram.type === 'state') return generateState(diagram);
  if (diagram.type === 'usecase') return generateUseCase(diagram);
  if (diagram.type === 'mindmap') return generateMindmap(diagram);
  if (diagram.type === 'gantt') return generateGantt(diagram);
  return '@startuml\n@enduml';
}
