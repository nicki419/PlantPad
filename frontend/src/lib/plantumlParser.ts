// packages/plantpad/frontend/src/lib/plantumlParser.ts
import { styleRegions } from './plantumlStyleRegions';
import {
  type SequenceDiagram, type ClassDiagram, type VisualDiagram,
  type ClassElement, type SequenceParticipant,
  type ParticipantKind, type ClassKind, type ArrowStyle, type RelationshipType,
  type Visibility,
  type ComponentDiagram, type ComponentElement, type ComponentKind, type ComponentLinkStyle,
  type ActivityDiagram, type ActivityNode, type ActivityNodeKind,
  type StateDiagram, type StateNode, type StateNodeKind,
  type UseCaseDiagram, type UseCaseNode, type UseCaseNodeKind, type UseCaseLinkKind,
  type MindmapDiagram, type MindmapNode, type MindmapSide,
  type GanttDiagram, type GanttTask,
  emptySequenceDiagram, emptyClassDiagram, emptyComponentDiagram,
  emptyActivityDiagram, emptyStateDiagram, emptyUseCaseDiagram,
  emptyMindmapDiagram, emptyGanttDiagram,
  detectDiagramType, makeId,
} from './visualModel';

const PARTICIPANT_KINDS: ParticipantKind[] = ['actor', 'boundary', 'control', 'entity', 'database', 'queue', 'collections', 'participant'];

/** Split a captured run of `<<a>> <<b>>` tokens into bare token strings. */
export function stereotypeTokens(group: string | undefined): string[] {
  if (!group) return [];
  return Array.from(group.matchAll(/<<([^>]*)>>/g), (m) => m[1].trim()).filter(Boolean);
}

/**
 * Split stereotype tokens into style-class references and one semantic
 * stereotype. Tokens prefixed `pp-` (case-insensitive) are class references,
 * emitted in order with the prefix stripped and lowercased. The first other
 * token keeps its existing meaning as the element's semantic stereotype.
 */
export function extractClassRefs(tokens: readonly string[]): { stereotype?: string; classes: string[] } {
  let stereotype: string | undefined;
  const classes: string[] = [];
  for (const token of tokens) {
    const bare = token.trim();
    if (!bare) continue;
    if (/^pp-/i.test(bare)) {
      const name = bare.slice(3).trim().toLowerCase();
      if (name && !classes.includes(name)) classes.push(name);
    } else if (stereotype === undefined) {
      stereotype = bare;
    }
  }
  return stereotype === undefined ? { classes } : { stereotype, classes };
}


type DiagramLine = string | { style: string };

// Keep sheets out of the parser without changing their order relative to preserved directives.
function* diagramLines(lines: DiagramLine[], diagram: VisualDiagram): Generator<string> {
  // Class and sequence previously ignored legacy directives. Keep simple skinparams
  // in mixed documents, where moving or losing one could change which rule wins.
  const mixed = (diagram.type === 'class' || diagram.type === 'sequence')
    && lines.some(line => typeof line !== 'string');
  for (const line of lines) {
    if (typeof line !== 'string') {
      (diagram.preserved ??= []).push(line.style);
    } else if (mixed && /^\s*skinparam\s+\w+\s+\S/i.test(line) && !/\{\s*$/.test(line)) {
      (diagram.preserved ??= []).push(line);
    } else {
      yield line;
    }
  }
}

function parseSequence(lines: DiagramLine[]): SequenceDiagram {
  const diagram = emptySequenceDiagram();
  const participantIndex: Record<string, string> = {};

  function getOrCreateParticipant(name: string): string {
    const clean = name.replace(/^"|"$/g, '');
    if (participantIndex[clean]) return participantIndex[clean];
    const id = makeId();
    diagram.participants.push({ id, kind: 'participant', name: clean });
    participantIndex[clean] = id;
    return id;
  }

  for (const raw of diagramLines(lines, diagram)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // participant / actor / etc.
    for (const kind of PARTICIPANT_KINDS) {
      const m = line.match(new RegExp(`^${kind}\\s+"?([^"\\n]+?)"?(?:\\s+as\\s+"?([^"\\n]+?)"?)?((?:\\s*<<[^>]+>>)*)(?:\\s+#[\\w]+)?$`, 'i'));
      if (m) {
        const displayName = m[1].trim();
        const alias = m[2]?.trim();
        const classes = extractClassRefs(stereotypeTokens(m[3])).classes;
        const id = makeId();
        const participant: SequenceParticipant = { id, kind: kind as ParticipantKind, name: displayName, alias };
        if (classes.length > 0) participant.classes = classes;
        diagram.participants.push(participant);
        participantIndex[displayName] = id;
        if (alias) participantIndex[alias] = id;
        break;
      }
    }

    // messages: "A -> B: label" or "A --> B: label" etc.
    const msgMatch = line.match(/^"?([^">\-<]+?)"?\s*(->+|-->+|<-+|<--+|-\\|-\/)\s*"?([^":]+?)"?\s*:\s*(.*)$/);
    if (msgMatch) {
      const fromId = getOrCreateParticipant(msgMatch[1].trim());
      const toId = getOrCreateParticipant(msgMatch[3].trim());
      diagram.messages.push({
        id: makeId(),
        from: fromId,
        to: toId,
        label: msgMatch[4].trim(),
        style: msgMatch[2] as ArrowStyle,
      });
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) diagram.title = titleMatch[1];
  }

  return diagram;
}

function parseClass(lines: DiagramLine[]): ClassDiagram {
  const diagram = emptyClassDiagram();
  let current: ClassElement | null = null;

  for (const raw of diagramLines(lines, diagram)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // class / interface / abstract class / enum
    const classMatch = line.match(/^(abstract\s+class|class|interface|enum)\s+"?(\w+)"?((?:\s*<<[^>]+>>)*)(?:\s+#([\w]+))?(?:\s*\{)?$/i);
    if (classMatch) {
      const parsed = extractClassRefs(stereotypeTokens(classMatch[3]));
      current = {
        id: makeId(),
        kind: classMatch[1].toLowerCase() as ClassKind,
        name: classMatch[2],
        stereotype: parsed.stereotype,
        color: classMatch[4] ? `#${classMatch[4]}` : undefined,
        members: [],
      };
      if (parsed.classes.length > 0) current.classes = parsed.classes;
      diagram.classes.push(current);
      continue;
    }

    if (line === '}') { current = null; continue; }

    // member inside class block
    if (current) {
      const memberMatch = line.match(/^([+\-#~])\s*(?:\{(static|abstract)\}\s*)?(?:\{(static|abstract)\}\s*)?(\w+)(\(\))?\s*(?::\s*(.+))?$/);
      if (memberMatch) {
        current.members.push({
          id: makeId(),
          visibility: memberMatch[1] as Visibility,
          isStatic: memberMatch[2] === 'static' || memberMatch[3] === 'static',
          isAbstract: memberMatch[2] === 'abstract' || memberMatch[3] === 'abstract',
          name: memberMatch[4],
          isMethod: !!memberMatch[5],
          type: memberMatch[6],
        });
      }
      continue;
    }

    // relationship: "A <|-- B" or "A --> B : label"
    const relMatch = line.match(/^"?(\w+)"?\s+(<\|--|<\|\.\.|o--|o\.\.|--|\*--|--\*|\.\.\|>|\.\.|\.\.>|-->) "?(\w+)"?(?:\s*:\s*(.+))?$/);
    if (relMatch) {
      const symToType: Record<string, RelationshipType> = {
        '<|--': 'extends', '<|..': 'implements', '*--': 'composition',
        'o--': 'aggregation', '-->': 'association', '..>': 'dependency', '..|>': 'realization',
      };
      const fromClass = diagram.classes.find(c => c.name === relMatch[1]);
      const toClass = diagram.classes.find(c => c.name === relMatch[3]);
      if (fromClass && toClass) {
        diagram.relationships.push({
          id: makeId(),
          from: fromClass.id,
          to: toClass.id,
          type: symToType[relMatch[2]] ?? 'association',
          centerLabel: relMatch[4],
        });
      }
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) diagram.title = titleMatch[1];
  }

  return diagram;
}

const COMPONENT_KINDS: ComponentKind[] = ['component', 'interface', 'database', 'cloud', 'node', 'queue', 'actor', 'package'];

// Split a parenthesised argument list, respecting quoted strings.
function splitArgs(input: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"' && input[i - 1] !== '\\') inStr = !inStr;
    if (!inStr && ch === '(') depth++;
    if (!inStr && ch === ')') depth--;
    if (!inStr && ch === ',' && depth === 0) {
      out.push(cur.trim().replace(/^"|"$/g, '').replace(/\\"/g, '"'));
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim().replace(/^"|"$/g, '').replace(/\\"/g, '"'));
  return out;
}

// PlantUML directives we never try to interpret but always preserve verbatim.
const PRESERVE_LINE_RE = /^\s*(!include|!includesub|!includeurl|!define|!definelong|!undef|!option|!pragma|!startsub|!endsub|!ifdef|!ifndef|!if\b|!elseif|!else|!endif|!log|!assert|!function|!return|!procedure|!endfunction|!endprocedure|skinparam\b|hide\b|show\b|left to right direction|top to bottom direction|scale\b|legend\b)/i;

function parseComponent(lines: DiagramLine[]): ComponentDiagram {
  const diagram = emptyComponentDiagram();
  diagram.preserved = [];
  const refIndex: Record<string, string> = {}; // name or alias → id
  let currentPackage: string | null = null;

  function getOrCreate(rawRef: string): string {
    let name = rawRef.trim().replace(/^\[/, '').replace(/\]$/, '').replace(/^"|"$/g, '');
    if (refIndex[name]) return refIndex[name];
    const id = makeId();
    // Heuristic: bracketed references are components, anything else assumed component too unless we already typed it.
    diagram.elements.push({ id, kind: 'component', name });
    refIndex[name] = id;
    return id;
  }

  for (const raw of diagramLines(lines, diagram)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // Preserve PlantUML directives & skinparams as-is so round-trip doesn't drop them.
    if (PRESERVE_LINE_RE.test(line)) {
      diagram.preserved!.push(raw);
      continue;
    }

    // C4 macros: Person(id, "label", "descr"?) / System(id, "label", "descr"?)
    const c4Person = line.match(/^Person\s*\(([\s\S]*)\)\s*$/);
    const c4System = line.match(/^System\s*\(([\s\S]*)\)\s*$/);
    const c4Container = line.match(/^Container(?:Db|Queue)?\s*\(([\s\S]*)\)\s*$/);
    const c4SystemBoundary = line.match(/^System_Boundary\s*\(([\s\S]*)\)\s*\{?\s*$/);
    const c4Rel = line.match(/^Rel(?:_(?:Back|Up|Down|Left|Right|U|D|L|R))?\s*\(([\s\S]*)\)\s*$/);

    if (c4Person) {
      const [alias, label, descr] = splitArgs(c4Person[1]);
      if (alias) {
        const id = makeId();
        diagram.elements.push({ id, kind: 'person', name: label || alias, alias, description: descr, parent: currentPackage ?? undefined });
        refIndex[alias] = id;
        if (label) refIndex[label] = id;
        continue;
      }
    }
    if (c4System) {
      const [alias, label, descr] = splitArgs(c4System[1]);
      if (alias) {
        const id = makeId();
        diagram.elements.push({ id, kind: 'system', name: label || alias, alias, description: descr, parent: currentPackage ?? undefined });
        refIndex[alias] = id;
        if (label) refIndex[label] = id;
        continue;
      }
    }
    if (c4Container) {
      const args = splitArgs(c4Container[1]);
      const [alias, label, tech, descr] = args;
      if (alias) {
        const id = makeId();
        diagram.elements.push({
          id, kind: 'container', name: label || alias, alias,
          technology: tech, description: descr, parent: currentPackage ?? undefined,
        });
        refIndex[alias] = id;
        if (label) refIndex[label] = id;
        continue;
      }
    }
    if (c4SystemBoundary) {
      const [alias, label] = splitArgs(c4SystemBoundary[1]);
      if (alias) {
        const id = makeId();
        diagram.elements.push({ id, kind: 'package', name: label || alias, alias });
        refIndex[alias] = id;
        currentPackage = id;
        continue;
      }
    }
    if (c4Rel) {
      const [from, to, label, tech] = splitArgs(c4Rel[1]);
      const fromId = refIndex[from] ?? getOrCreate(from);
      const toId = refIndex[to] ?? getOrCreate(to);
      diagram.links.push({
        id: makeId(), from: fromId, to: toId, style: '-->',
        label: tech ? `${label} (${tech})` : label,
      });
      continue;
    }

    // Sprite macros (Azure/AWS): pattern `SpriteName(elementAlias[, ...])` — attach
    // the sprite to an existing element if we have one; otherwise preserve the call.
    const sprite = line.match(/^([A-Z][A-Za-z0-9_]+)\s*\(\s*([A-Za-z_][\w]*)\s*[,)]/);
    if (sprite && refIndex[sprite[2]] && !['Person', 'System', 'Container', 'ContainerDb', 'ContainerQueue', 'Rel', 'System_Boundary'].includes(sprite[1])) {
      const el = diagram.elements.find(e => e.id === refIndex[sprite[2]]);
      if (el) {
        el.sprite = sprite[1];
        // We don't preserve the line — we'll re-emit it from the sprite field.
        continue;
      }
    }

    // package "X" { ... }
    const pkgStart = line.match(/^package\s+"?([^"]+?)"?((?:\s*<<[^>]+>>)*)\s*\{\s*$/i);
    if (pkgStart) {
      const parsed = extractClassRefs(stereotypeTokens(pkgStart[2]));
      const id = makeId();
      const element: ComponentElement = { id, kind: 'package', name: pkgStart[1] };
      if (parsed.classes.length > 0) element.classes = parsed.classes;
      diagram.elements.push(element);
      refIndex[pkgStart[1]] = id;
      currentPackage = id;
      continue;
    }
    if (line === '}' && currentPackage) {
      currentPackage = null;
      continue;
    }

    // [Name] or [Name] as Alias
    const bracket = line.match(/^\[([^\]]+)\](?:\s+as\s+(\w+))?((?:\s*<<[^>]+>>)*)(?:\s+#(\w+))?$/);
    if (bracket) {
      const name = bracket[1].trim();
      const alias = bracket[2];
      const parsed = extractClassRefs(stereotypeTokens(bracket[3]));
      const id = makeId();
      const element: ComponentElement = {
        id, kind: 'component', name, alias,
        color: bracket[4] ? `#${bracket[4]}` : undefined,
        parent: currentPackage ?? undefined,
      };
      if (parsed.classes.length > 0) element.classes = parsed.classes;
      diagram.elements.push(element);
      refIndex[name] = id;
      if (alias) refIndex[alias] = id;
      continue;
    }

    // component "X" / database "X" / cloud "X" / etc.
    let matched = false;
    for (const kind of COMPONENT_KINDS) {
      const r = line.match(new RegExp(`^${kind}\\s+"?([^"\\n]+?)"?(?:\\s+as\\s+(\\w+))?((?:\\s*<<[^>]+>>)*)(?:\\s+#(\\w+))?$`, 'i'));
      if (r) {
        const name = r[1].trim();
        const alias = r[2];
        const parsed = extractClassRefs(stereotypeTokens(r[3]));
        const id = makeId();
        const element: ComponentElement = {
          id, kind, name, alias,
          color: r[4] ? `#${r[4]}` : undefined,
          parent: currentPackage ?? undefined,
        };
        if (parsed.classes.length > 0) element.classes = parsed.classes;
        diagram.elements.push(element);
        refIndex[name] = id;
        if (alias) refIndex[alias] = id;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // links: "X --> Y" / "[X] -- Y : label" / "X ..> Y"
    const link = line.match(/^(\[[^\]]+\]|"[^"]+"|\w+)\s+(-->|->|--|\.\.>|\.\.|<--|<-)\s+(\[[^\]]+\]|"[^"]+"|\w+)(?:\s*:\s*(.+))?$/);
    if (link) {
      const styleMap: Record<string, ComponentLinkStyle> = {
        '-->': '-->', '->': '->', '--': '--', '..>': '..>', '..': '..',
        '<--': '-->', '<-': '->',
      };
      const fromRef = link[2].startsWith('<') ? link[3] : link[1];
      const toRef = link[2].startsWith('<') ? link[1] : link[3];
      const fromId = getOrCreate(fromRef);
      const toId = getOrCreate(toRef);
      diagram.links.push({
        id: makeId(),
        from: fromId, to: toId,
        style: styleMap[link[2]] ?? '-->',
        label: link[4]?.trim(),
      });
      continue;
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) { diagram.title = titleMatch[1]; continue; }

    // Fall-through: anything else we couldn't parse, preserve verbatim.
    diagram.preserved!.push(raw);
  }

  return diagram;
}

// ─── Activity ─────────────────────────────────────────────────────────────

function parseActivity(lines: DiagramLine[]): ActivityDiagram {
  const d = emptyActivityDiagram();
  d.preserved = [];
  // Stack tracks the latest emitted node in each branch so we can connect sequential nodes.
  let prev: string | null = null;
  // Track nested if/then/else stack: each frame remembers the decision id + remembered prev when entering.
  const ifStack: { decisionId: string; thenLabel: string; elseLabel?: string; thenEndId?: string; elseEndId?: string; branch: 'then' | 'else'; preDecisionPrev: string | null }[] = [];

  function addNode(kind: ActivityNodeKind, label: string, classes?: string[]): string {
    const id = makeId();
    const node: ActivityNode = { id, kind, label };
    if (classes && classes.length > 0) node.classes = classes;
    d.nodes.push(node);
    if (prev) d.edges.push({ id: makeId(), from: prev, to: id });
    prev = id;
    return id;
  }

  for (const raw of diagramLines(lines, d)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    if (PRESERVE_LINE_RE.test(line)) { d.preserved!.push(raw); continue; }

    const t = line.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    if (/^start\s*$/i.test(line))  { prev = null; addNode('start', ''); continue; }
    if (/^stop\s*$/i.test(line) || /^end\s*$/i.test(line)) { addNode('stop', ''); prev = null; continue; }

    // :action;  (class references may follow the semicolon)
    const act = line.match(/^:(.+?);((?:\s*<<[^>]+>>)*)$/);
    if (act) {
      const classes = extractClassRefs(stereotypeTokens(act[2])).classes;
      addNode('action', act[1].trim(), classes);
      continue;
    }

    // if (cond) then (label)
    const ifLine = line.match(/^if\s*\((.+?)\)\s*(?:then\s*(?:\((.+?)\))?)?\s*$/i);
    if (ifLine) {
      const decisionId = addNode('decision', ifLine[1].trim());
      ifStack.push({
        decisionId,
        thenLabel: ifLine[2] || 'yes',
        branch: 'then',
        preDecisionPrev: decisionId,
      });
      // Mark the next sequential edge with the "yes" label.
      // We don't have a deferred-edge mechanism, so emit edges from the decision directly.
      continue;
    }

    // else (label)
    const elseLine = line.match(/^else\s*(?:\((.+?)\))?\s*$/i);
    if (elseLine && ifStack.length) {
      const frame = ifStack[ifStack.length - 1];
      // Save the end-of-then branch so we can connect both to a merge later.
      frame.thenEndId = prev ?? frame.decisionId;
      frame.elseLabel = elseLine[1] || 'no';
      frame.branch = 'else';
      prev = frame.decisionId;
      continue;
    }

    // endif
    if (/^endif\s*$/i.test(line)) {
      const frame = ifStack.pop();
      if (!frame) continue;
      const elseEnd = prev;
      const thenEnd = frame.thenEndId ?? frame.decisionId;
      // Optional implicit merge node so the flow rejoins.
      const mergeId = makeId();
      d.nodes.push({ id: mergeId, kind: 'merge', label: '' });
      if (thenEnd) d.edges.push({ id: makeId(), from: thenEnd, to: mergeId });
      if (elseEnd && elseEnd !== thenEnd) d.edges.push({ id: makeId(), from: elseEnd, to: mergeId });
      // Re-label the edges leaving the decision so we know which branch is which.
      const fromDecision = d.edges.filter(e => e.from === frame.decisionId);
      if (fromDecision.length >= 1) fromDecision[0].label = frame.thenLabel;
      if (fromDecision.length >= 2) fromDecision[1].label = frame.elseLabel || 'no';
      prev = mergeId;
      continue;
    }

    // anything else — preserve
    d.preserved!.push(raw);
  }
  return d;
}

// ─── State ────────────────────────────────────────────────────────────────

function parseState(lines: DiagramLine[]): StateDiagram {
  const d = emptyStateDiagram();
  d.preserved = [];
  const ref: Record<string, string> = {}; // alias/name → id
  let startId: string | null = null;
  let stopId: string | null = null;

  function ensureStart(): string {
    if (!startId) {
      startId = makeId();
      d.nodes.push({ id: startId, kind: 'start', label: '' });
      ref['[*]'] = startId;
    }
    return startId;
  }
  function ensureStop(): string {
    if (!stopId) {
      stopId = makeId();
      d.nodes.push({ id: stopId, kind: 'stop', label: '' });
    }
    return stopId;
  }
  function getOrCreate(rawRef: string, kind: StateNodeKind = 'state'): string {
    const name = rawRef.trim().replace(/^"|"$/g, '');
    if (name === '[*]') return ensureStart();
    if (ref[name]) return ref[name];
    const id = makeId();
    d.nodes.push({ id, kind, label: name });
    ref[name] = id;
    return id;
  }

  for (const raw of diagramLines(lines, d)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;
    if (PRESERVE_LINE_RE.test(line)) { d.preserved!.push(raw); continue; }
    const t = line.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // state declaration: `state "Name" as alias` / `state Name <<choice>> <<pp-warn>>`
    const stateDecl = line.match(/^state\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?((?:\s*<<[^>]+>>)*)\s*$/i);
    if (stateDecl) {
      const name = stateDecl[1] || stateDecl[2];
      const alias = stateDecl[3];
      const parsed = extractClassRefs(stereotypeTokens(stateDecl[4]));
      const stereo = parsed.stereotype;
      const kind: StateNodeKind = stereo === 'choice' ? 'choice' : stereo === 'fork' ? 'fork' : stereo === 'join' ? 'join' : 'state';
      const id = makeId();
      const node: StateNode = { id, kind, label: name };
      if (parsed.classes.length > 0) node.classes = parsed.classes;
      d.nodes.push(node);
      ref[name] = id;
      if (alias) ref[alias] = id;
      continue;
    }

    // transition: X --> Y : label  (or [*] as src/dst)
    const trans = line.match(/^(\[\*\]|"[^"]+"|\w+)\s+-->\s+(\[\*\]|"[^"]+"|\w+)(?:\s*:\s*(.+))?$/);
    if (trans) {
      const from = trans[1] === '[*]' ? ensureStart() : getOrCreate(trans[1]);
      const to   = trans[2] === '[*]' ? ensureStop()  : getOrCreate(trans[2]);
      d.transitions.push({ id: makeId(), from, to, label: trans[3]?.trim() });
      continue;
    }

    d.preserved!.push(raw);
  }
  return d;
}

// ─── Use case ─────────────────────────────────────────────────────────────

function parseUseCase(lines: DiagramLine[]): UseCaseDiagram {
  const d = emptyUseCaseDiagram();
  d.preserved = [];
  const ref: Record<string, string> = {};
  let currentBoundary: string | null = null;

  function getOrCreate(rawRef: string): string {
    let name = rawRef.trim();
    // Strip enclosing punctuation: (oval), :actor:, "name", [rect]
    name = name.replace(/^\(/, '').replace(/\)$/, '')
                .replace(/^:/, '').replace(/:$/, '')
                .replace(/^\[/, '').replace(/\]$/, '')
                .replace(/^"|"$/g, '');
    if (ref[name]) return ref[name];
    const id = makeId();
    // Heuristic: bracketed → boundary, paren → usecase, colon → actor, plain → usecase
    const trimmed = rawRef.trim();
    const kind: UseCaseNodeKind = trimmed.startsWith('(') ? 'usecase' :
                                  trimmed.startsWith(':') ? 'actor' :
                                  trimmed.startsWith('[') ? 'boundary' : 'usecase';
    d.nodes.push({ id, kind, label: name });
    ref[name] = id;
    return id;
  }

  for (const raw of diagramLines(lines, d)) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;
    if (PRESERVE_LINE_RE.test(line)) { d.preserved!.push(raw); continue; }
    const t = line.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // rectangle / package "X" { … }
    const boundary = line.match(/^(?:rectangle|package)\s+"?([^"{]+?)"?\s*\{\s*$/i);
    if (boundary) {
      const id = makeId();
      d.nodes.push({ id, kind: 'boundary', label: boundary[1].trim() });
      ref[boundary[1].trim()] = id;
      currentBoundary = id;
      continue;
    }
    if (line === '}') { currentBoundary = null; continue; }

    // actor "X" as alias <<pp-warn>>  /  actor X
    const actor = line.match(/^actor\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?((?:\s*<<[^>]+>>)*)\s*$/i);
    if (actor) {
      const name = actor[1] || actor[2];
      const alias = actor[3];
      const parsed = extractClassRefs(stereotypeTokens(actor[4]));
      const id = makeId();
      const node: UseCaseNode = { id, kind: 'actor', label: name, alias, parent: currentBoundary ?? undefined };
      if (parsed.classes.length > 0) node.classes = parsed.classes;
      d.nodes.push(node);
      ref[name] = id;
      if (alias) ref[alias] = id;
      continue;
    }
    // usecase "X" as alias <<pp-warn>> / usecase X
    const uc = line.match(/^usecase\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?((?:\s*<<[^>]+>>)*)\s*$/i);
    if (uc) {
      const name = uc[1] || uc[2];
      const alias = uc[3];
      const parsed = extractClassRefs(stereotypeTokens(uc[4]));
      const id = makeId();
      const node: UseCaseNode = { id, kind: 'usecase', label: name, alias, parent: currentBoundary ?? undefined };
      if (parsed.classes.length > 0) node.classes = parsed.classes;
      d.nodes.push(node);
      ref[name] = id;
      if (alias) ref[alias] = id;
      continue;
    }

    // links: actor --> (usecase) : label / (uc) ..> (other) : label
    const link = line.match(/^(:?[^:\->]+:?|\([^)]+\)|\[[^\]]+\]|\w+)\s+(-->|->|--|\.\.>|\.\.|<\|--|<\|\.\.|--\|>|\.\.\|>)\s+(:?[^:\->]+:?|\([^)]+\)|\[[^\]]+\]|\w+)(?:\s*:\s*(.+))?$/);
    if (link) {
      const fromId = getOrCreate(link[1]);
      const toId = getOrCreate(link[3]);
      const arrow = link[2];
      const linkKind: UseCaseLinkKind =
        arrow === '..>' ? (link[4] && /^<<extend>>/i.test(link[4] ?? '') ? 'extend'
                          : link[4] && /^<<include>>/i.test(link[4] ?? '') ? 'include' : 'include')
        : arrow === '<|--' || arrow === '--|>' ? 'generalization'
        : 'association';
      d.links.push({ id: makeId(), from: fromId, to: toId, kind: linkKind, label: link[4]?.trim() });
      continue;
    }

    d.preserved!.push(raw);
  }
  return d;
}

// ─── Mindmap ──────────────────────────────────────────────────────────────

function parseMindmap(lines: DiagramLine[]): MindmapDiagram {
  const d: MindmapDiagram = { type: 'mindmap', nodes: [], preserved: [] };
  // PlantUML mindmaps use `* label`, `** label`, `***_ label` (left side), etc.
  // Lines on the LEFT side use `*_` `**_` etc. with a trailing underscore on stars.
  const stack: { id: string; depth: number }[] = []; // open ancestors
  for (const raw of diagramLines(lines, d)) {
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("'") || /^@(start|end)mindmap/i.test(trimmed)) continue;

    if (PRESERVE_LINE_RE.test(trimmed)) { d.preserved!.push(raw); continue; }

    const t = trimmed.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // Right-side: leading `*+ label`. Left-side: `*+_ label` (underscore after stars).
    const m = trimmed.match(/^(\*+)(_)?\s*(?:\[#([^\]]+)\])?\s*(.+)$/);
    if (!m) { d.preserved!.push(raw); continue; }
    const stars = m[1];
    const side: MindmapSide | undefined = m[2] ? 'left' : undefined;
    const color = m[3] ? `#${m[3]}` : undefined;
    // Class references trail the label, after any inline colour.
    let label = m[4].trim();
    const refGroup = label.match(/((?:\s*<<[^>]+>>)+)$/);
    const classes = refGroup ? extractClassRefs(stereotypeTokens(refGroup[1])).classes : [];
    if (refGroup) label = label.slice(0, refGroup.index).trim();
    const depth = stars.length - 1;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const parentId = stack.length ? stack[stack.length - 1].id : null;
    const id = makeId();
    const node: MindmapNode = { id, label, depth, parent: parentId, side, color };
    if (classes.length > 0) node.classes = classes;
    d.nodes.push(node);
    stack.push({ id, depth });
  }
  // Ensure a root exists.
  if (d.nodes.length === 0) {
    d.nodes.push({ id: makeId(), label: 'Idea', depth: 0, parent: null });
  }
  return d;
}

// ─── Gantt ────────────────────────────────────────────────────────────────

function parseGantt(lines: DiagramLine[]): GanttDiagram {
  const d: GanttDiagram = { type: 'gantt', tasks: [], preserved: [] };
  const ref: Record<string, string> = {};
  function refOf(name: string): string {
    if (ref[name]) return ref[name];
    const id = makeId();
    d.tasks.push({ id, label: name });
    ref[name] = id;
    return id;
  }
  for (const raw of diagramLines(lines, d)) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("'") || /^@(start|end)gantt/i.test(trimmed)) continue;
    if (PRESERVE_LINE_RE.test(trimmed)) { d.preserved!.push(raw); continue; }

    const t = trimmed.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // Project starts <DATE>
    const pstart = trimmed.match(/^Project\s+starts?\s+(\d{4}-\d{2}-\d{2})/i);
    if (pstart) { d.projectStart = pstart[1]; continue; }

    // [Task] lasts N days
    const lasts = trimmed.match(/^\[([^\]]+)\]\s+lasts\s+(\d+)\s+days?$/i);
    if (lasts) {
      const task = d.tasks.find(t => t.id === refOf(lasts[1]));
      if (task) task.durationDays = parseInt(lasts[2], 10);
      continue;
    }
    // [Task] starts <date> and ends <date>
    const range = trimmed.match(/^\[([^\]]+)\]\s+starts?\s+(\d{4}-\d{2}-\d{2})\s+and\s+ends?\s+(\d{4}-\d{2}-\d{2})/i);
    if (range) {
      const t = d.tasks.find(t => t.id === refOf(range[1]));
      if (t) { t.start = range[2]; t.end = range[3]; }
      continue;
    }
    // [A] -> [B]  or  [B] starts at [A]'s end
    const dep = trimmed.match(/^\[([^\]]+)\]\s*->\s*\[([^\]]+)\]$/) ?? trimmed.match(/^\[([^\]]+)\]\s+starts?\s+at\s+\[([^\]]+)\]'?s?\s+end/i);
    if (dep) {
      const fromName = dep[1];
      const toName = dep[2];
      // Convention: [A] -> [B] means B comes after A.
      const toId = refOf(toName);
      const fromId = refOf(fromName);
      const t = d.tasks.find(t => t.id === toId);
      if (t) (t.after ||= []).push(fromId);
      continue;
    }
    d.preserved!.push(raw);
  }
  return d;
}

export function parsePlantUML(source: string): VisualDiagram | null {
  const rawLines = source.split('\n');
  const regions = styleRegions(rawLines);
  const lines: DiagramLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const end = regions.get(i);
    if (end === undefined) {
      lines.push(rawLines[i]);
    } else {
      lines.push({ style: rawLines.slice(i, end + 1).join('\n') });
      i = end;
    }
  }

  const type = detectDiagramType(lines.filter(line => typeof line === 'string').join('\n'));
  if (type === 'sequence') return parseSequence(lines);
  if (type === 'class') return parseClass(lines);
  if (type === 'component') return parseComponent(lines);
  if (type === 'activity') return parseActivity(lines);
  if (type === 'state') return parseState(lines);
  if (type === 'usecase') return parseUseCase(lines);
  if (type === 'mindmap') return parseMindmap(lines);
  if (type === 'gantt') return parseGantt(lines);
  return null;
}
