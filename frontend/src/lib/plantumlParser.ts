// packages/plantpad/frontend/src/lib/plantumlParser.ts
import {
  type SequenceDiagram, type SequenceMessage, type NoteSide,
  type ClassDiagram, type VisualDiagram,
  type ClassElement,
  type ParticipantKind, type ClassKind, type ArrowStyle, type RelationshipType,
  type Visibility,
  type ComponentDiagram, type ComponentElement, type ComponentKind, type ComponentLinkStyle,
  type ActivityDiagram, type ActivityNodeKind,
  type StateDiagram, type StateNodeKind,
  type UseCaseDiagram, type UseCaseNodeKind, type UseCaseLinkKind,
  type MindmapDiagram, type MindmapSide,
  type GanttDiagram, type GanttTask,
  emptySequenceDiagram, emptyClassDiagram, emptyComponentDiagram,
  emptyActivityDiagram, emptyStateDiagram, emptyUseCaseDiagram,
  emptyMindmapDiagram, emptyGanttDiagram,
  detectDiagramType, makeId,
} from './visualModel';

const PARTICIPANT_KINDS: ParticipantKind[] = ['actor', 'boundary', 'control', 'entity', 'database', 'queue', 'collections', 'participant'];

function parseSequence(lines: string[]): SequenceDiagram {
  const diagram = emptySequenceDiagram();
  diagram.notes = diagram.notes ?? [];
  const participantIndex: Record<string, string> = {};

  function getOrCreateParticipant(name: string): string {
    const clean = name.replace(/^"|"$/g, '');
    if (participantIndex[clean]) return participantIndex[clean];
    const id = makeId();
    diagram.participants.push({ id, kind: 'participant', name: clean });
    participantIndex[clean] = id;
    return id;
  }

  // Group stack — when we see `alt label`, push; when `end`, pop and emit
  // the group with the messages collected during the open span.
  type OpenGroup = { type: 'loop' | 'alt' | 'opt' | 'group' | 'break' | 'critical' | 'ref'; label: string; messageIds: string[] };
  const groupStack: OpenGroup[] = [];

  // Pending note block (multi-line note between `note ... of X` and `end note`).
  type PendingNote = { side: NoteSide; participantId: string; over: string[]; lines: string[]; color?: string };
  let pendingNote: PendingNote | null = null;

  // activate/deactivate are pre-message qualifiers in the canonical syntax.
  // Track the most recent participant id so plain `activate` (no name) works.
  let pendingActivate: string | null = null;   // participant id to mark on next outgoing
  let pendingDeactivate: string | null = null; // ditto

  function pushMessage(msg: ReturnType<typeof makeMessage>) {
    diagram.messages.push(msg);
    // Any open groups own the message.
    for (const g of groupStack) g.messageIds.push(msg.id);
  }
  function makeMessage(from: string, to: string, label: string, style: ArrowStyle): SequenceMessage {
    const m: SequenceMessage = { id: makeId(), from, to, label, style };
    if (pendingActivate && pendingActivate === to) { m.activate = true; pendingActivate = null; }
    if (pendingDeactivate && pendingDeactivate === to) { m.deactivate = true; pendingDeactivate = null; }
    return m;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // Inside a multi-line note: accumulate body lines until `end note`.
    if (pendingNote) {
      if (/^end\s+note\b/i.test(line)) {
        diagram.notes!.push({
          id: makeId(),
          text: pendingNote.lines.join('\n'),
          participantId: pendingNote.participantId,
          side: pendingNote.side,
          overParticipantIds: pendingNote.over.length ? pendingNote.over : undefined,
          color: pendingNote.color,
        });
        pendingNote = null;
        continue;
      }
      pendingNote.lines.push(raw);
      continue;
    }

    // participant / actor / etc.
    let handled = false;
    for (const kind of PARTICIPANT_KINDS) {
      const m = line.match(new RegExp(`^${kind}\\s+"?([^"\\n]+?)"?(?:\\s+as\\s+"?([^"\\n]+?)"?)?(?:\\s+#[\\w]+)?$`, 'i'));
      if (m) {
        const displayName = m[1].trim();
        const alias = m[2]?.trim();
        const id = makeId();
        diagram.participants.push({ id, kind: kind as ParticipantKind, name: displayName, alias });
        participantIndex[displayName] = id;
        if (alias) participantIndex[alias] = id;
        handled = true;
        break;
      }
    }
    if (handled) continue;

    // Group openers: `alt label`, `opt label`, `loop label`, `group label`,
    // `critical label`, `break label`, `ref over X: label`.
    const groupOpen = line.match(/^(alt|opt|loop|group|critical|break|ref)\b\s*(.*)$/i);
    if (groupOpen && !line.match(/^(refresh|loop\d)/i)) {
      groupStack.push({
        type: groupOpen[1].toLowerCase() as OpenGroup['type'],
        label: groupOpen[2].trim(),
        messageIds: [],
      });
      continue;
    }
    // `else label` inside an alt — keep the group open but reset its
    // collected messages (PlantUML's else doesn't separate into two groups;
    // we model the whole alt as one group for v1).
    if (/^else\b/i.test(line) && groupStack.length) continue;
    // `end` closes the topmost group.
    if (/^end(\s+(?:if|loop|while|fork|note))?$/i.test(line) || /^end$/i.test(line)) {
      const g = groupStack.pop();
      if (g && g.messageIds.length > 0) {
        diagram.groups.push({
          id: makeId(), type: g.type, label: g.label, messageIds: g.messageIds,
        });
      }
      continue;
    }

    // activate / deactivate / destroy.
    const actMatch = line.match(/^activate\s+"?([^"#\s]+)"?/i);
    if (actMatch) { pendingActivate = getOrCreateParticipant(actMatch[1]); continue; }
    const deactMatch = line.match(/^deactivate\s+"?([^"#\s]+)"?/i);
    if (deactMatch) { pendingDeactivate = getOrCreateParticipant(deactMatch[1]); continue; }

    // Notes:
    //   note left of X : text                (single-line, side = left/right)
    //   note over X[, Y] : text              (single-line, side = over)
    //   note left of X                       (multi-line, body lines follow)
    //     ... body ...
    //   end note
    const noteSingle = line.match(/^note\s+(left|right|over)\s+(?:of\s+)?(.+?)(?:\s+#([\w]+))?\s*:\s*(.+)$/i);
    if (noteSingle) {
      const side = noteSingle[1].toLowerCase() as NoteSide;
      const targets = noteSingle[2].split(/\s*,\s*/).map(s => s.replace(/^"|"$/g, '').trim());
      const color = noteSingle[3] ? `#${noteSingle[3]}` : undefined;
      const text = noteSingle[4].trim();
      const first = getOrCreateParticipant(targets[0]);
      const others = targets.slice(1).map(t => getOrCreateParticipant(t));
      diagram.notes!.push({
        id: makeId(), text, participantId: first, side,
        overParticipantIds: others.length ? others : undefined,
        color,
      });
      continue;
    }
    const noteBlock = line.match(/^note\s+(left|right|over)\s+(?:of\s+)?(.+?)(?:\s+#([\w]+))?\s*$/i);
    if (noteBlock) {
      const side = noteBlock[1].toLowerCase() as NoteSide;
      const targets = noteBlock[2].split(/\s*,\s*/).map(s => s.replace(/^"|"$/g, '').trim());
      const color = noteBlock[3] ? `#${noteBlock[3]}` : undefined;
      const first = getOrCreateParticipant(targets[0]);
      const others = targets.slice(1).map(t => getOrCreateParticipant(t));
      pendingNote = { side, participantId: first, over: others, lines: [], color };
      continue;
    }

    // messages: "A -> B: label" or "A --> B: label" etc.
    const msgMatch = line.match(/^"?([^">\-<]+?)"?\s*(->+|-->+|<-+|<--+|-\\|-\/)\s*"?([^":]+?)"?\s*:\s*(.*)$/);
    if (msgMatch) {
      const fromId = getOrCreateParticipant(msgMatch[1].trim());
      const toId = getOrCreateParticipant(msgMatch[3].trim());
      pushMessage(makeMessage(fromId, toId, msgMatch[4].trim(), msgMatch[2] as ArrowStyle));
      continue;
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) diagram.title = titleMatch[1];
  }

  // Close any unclosed groups (defensive).
  while (groupStack.length) {
    const g = groupStack.pop()!;
    if (g.messageIds.length > 0) {
      diagram.groups.push({ id: makeId(), type: g.type, label: g.label, messageIds: g.messageIds });
    }
  }
  // Emit a trailing pending note if `end note` was missing.
  if (pendingNote) {
    diagram.notes!.push({
      id: makeId(),
      text: pendingNote.lines.join('\n'),
      participantId: pendingNote.participantId,
      side: pendingNote.side,
      overParticipantIds: pendingNote.over.length ? pendingNote.over : undefined,
      color: pendingNote.color,
    });
  }

  return diagram;
}

function parseClass(lines: string[]): ClassDiagram {
  const diagram = emptyClassDiagram();
  diagram.packages = diagram.packages ?? [];
  let current: ClassElement | null = null;

  // Stack of currently-open container blocks so we know whether `}` closes
  // a class body or a package wrapper, and what package name to stamp on
  // newly declared classes.
  type Frame = { kind: 'class' } | { kind: 'package'; name: string };
  const frames: Frame[] = [];
  function currentPackage(): string | undefined {
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i];
      if (f.kind === 'package') return f.name;
    }
    return undefined;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // `package "Name" { ... }` (also `namespace "Name" { ... }`) — track
    // the package so classes inside get their packageName field set, and
    // declare the package so the codegen can re-emit it.
    const pkgOpen = line.match(/^(?:package|namespace)\s+"?([^"{\s]+)"?(?:\s+#([\w]+))?\s*\{\s*$/i);
    if (pkgOpen) {
      const name = pkgOpen[1];
      if (!diagram.packages!.some(p => p.name === name)) {
        diagram.packages!.push({
          id: makeId(), name,
          color: pkgOpen[2] ? `#${pkgOpen[2]}` : undefined,
        });
      }
      frames.push({ kind: 'package', name });
      continue;
    }

    // class / interface / abstract class / enum
    const classMatch = line.match(/^(abstract\s+class|class|interface|enum)\s+"?(\w+)"?(?:\s+<<(.+?)>>)?(?:\s+#([\w]+))?(?:\s*\{)?$/i);
    if (classMatch) {
      current = {
        id: makeId(),
        kind: classMatch[1].toLowerCase() as ClassKind,
        name: classMatch[2],
        stereotype: classMatch[3],
        color: classMatch[4] ? `#${classMatch[4]}` : undefined,
        members: [],
        packageName: currentPackage(),
      };
      diagram.classes.push(current);
      // Push a class frame only when the opening line ends with `{` — single
      // line declarations (`class Foo`) don't get a body.
      if (/\{\s*$/.test(line)) frames.push({ kind: 'class' });
      continue;
    }

    if (line === '}') {
      const f = frames.pop();
      if (f?.kind === 'class') current = null;
      continue;
    }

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

const COMPONENT_KINDS: ComponentKind[] = ['component', 'interface', 'database', 'cloud', 'node', 'queue', 'actor', 'package', 'artifact', 'executable', 'folder', 'frame', 'rectangle', 'storage'];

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

function parseComponent(lines: string[]): ComponentDiagram {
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

  for (const raw of lines) {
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
    const pkgStart = line.match(/^package\s+"?([^"]+?)"?\s*\{\s*$/i);
    if (pkgStart) {
      const id = makeId();
      diagram.elements.push({ id, kind: 'package', name: pkgStart[1] });
      refIndex[pkgStart[1]] = id;
      currentPackage = id;
      continue;
    }
    if (line === '}' && currentPackage) {
      currentPackage = null;
      continue;
    }

    // [Name] or [Name] as Alias
    const bracket = line.match(/^\[([^\]]+)\](?:\s+as\s+(\w+))?(?:\s+#(\w+))?$/);
    if (bracket) {
      const name = bracket[1].trim();
      const alias = bracket[2];
      const id = makeId();
      diagram.elements.push({
        id, kind: 'component', name, alias,
        color: bracket[3] ? `#${bracket[3]}` : undefined,
        parent: currentPackage ?? undefined,
      });
      refIndex[name] = id;
      if (alias) refIndex[alias] = id;
      continue;
    }

    // component "X" / database "X" / cloud "X" / etc.
    let matched = false;
    for (const kind of COMPONENT_KINDS) {
      const r = line.match(new RegExp(`^${kind}\\s+"?([^"\\n]+?)"?(?:\\s+as\\s+(\\w+))?(?:\\s+#(\\w+))?$`, 'i'));
      if (r) {
        const name = r[1].trim();
        const alias = r[2];
        const id = makeId();
        diagram.elements.push({
          id, kind, name, alias,
          color: r[3] ? `#${r[3]}` : undefined,
          parent: currentPackage ?? undefined,
        });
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

function parseActivity(lines: string[]): ActivityDiagram {
  const d = emptyActivityDiagram();
  d.preserved = [];
  d.swimlanes = d.swimlanes ?? [];
  // Stack tracks the latest emitted node in each branch so we can connect sequential nodes.
  let prev: string | null = null;
  // Current swim lane — gets stamped on every subsequent node until a new
  // `|lane|` header switches it.
  let currentLane: string | undefined = undefined;
  // Stack of currently-open fork blocks. Each branch in a `fork / fork again`
  // sequence starts from the fork node and ends at the implicit join.
  const forkStack: { forkId: string; branchEnds: string[] }[] = [];
  // Track nested if/then/else stack: each frame remembers the decision id + remembered prev when entering.
  const ifStack: { decisionId: string; thenLabel: string; elseLabel?: string; thenEndId?: string; elseEndId?: string; branch: 'then' | 'else'; preDecisionPrev: string | null }[] = [];

  function addNode(kind: ActivityNodeKind, label: string): string {
    const id = makeId();
    const node: typeof d.nodes[number] = { id, kind, label };
    if (currentLane) node.swimlane = currentLane;
    d.nodes.push(node);
    if (prev) d.edges.push({ id: makeId(), from: prev, to: id });
    prev = id;
    return id;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    if (PRESERVE_LINE_RE.test(line)) { d.preserved!.push(raw); continue; }

    const t = line.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // Swim lane header: `|Lane Name|` or `|#color|Lane Name|`.
    const lane = line.match(/^\|(?:#[\w]+\|)?\s*(.+?)\s*\|\s*$/);
    if (lane) {
      currentLane = lane[1];
      if (!d.swimlanes!.includes(currentLane)) d.swimlanes!.push(currentLane);
      continue;
    }

    if (/^start\s*$/i.test(line))  { prev = null; addNode('start', ''); continue; }
    if (/^stop\s*$/i.test(line))   { addNode('stop', ''); prev = null; continue; }

    // fork / fork again / end fork
    if (/^fork\s*$/i.test(line)) {
      const forkId = addNode('fork', '');
      forkStack.push({ forkId, branchEnds: [] });
      prev = forkId;
      continue;
    }
    if (/^fork\s+again\s*$/i.test(line)) {
      const frame = forkStack[forkStack.length - 1];
      if (frame) {
        if (prev && prev !== frame.forkId) frame.branchEnds.push(prev);
        prev = frame.forkId; // restart from the fork node
      }
      continue;
    }
    if (/^end\s+fork\s*$/i.test(line)) {
      const frame = forkStack.pop();
      if (frame) {
        if (prev && prev !== frame.forkId) frame.branchEnds.push(prev);
        const joinId = makeId();
        d.nodes.push({ id: joinId, kind: 'join', label: '', ...(currentLane ? { swimlane: currentLane } : {}) });
        for (const end of frame.branchEnds) d.edges.push({ id: makeId(), from: end, to: joinId });
        prev = joinId;
      }
      continue;
    }

    // `end` without a qualifier — only treat as stop if no if/fork is open
    // (otherwise it's `endif` / `end fork` matched above; or noise).
    if (/^end\s*$/i.test(line) && !ifStack.length && !forkStack.length) {
      addNode('stop', ''); prev = null; continue;
    }

    // :action;
    const act = line.match(/^:(.+?);$/);
    if (act) { addNode('action', act[1].trim()); continue; }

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

function parseState(lines: string[]): StateDiagram {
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

  // Stack of currently-open composite-state blocks. Pushed when we see
  // `state "X" { ... }`, popped on `}`. Newly-declared states inside get
  // their `parent` field set to the top frame's id.
  const compositeStack: string[] = [];
  function currentParent(): string | undefined {
    return compositeStack.length ? compositeStack[compositeStack.length - 1] : undefined;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;
    if (PRESERVE_LINE_RE.test(line)) { d.preserved!.push(raw); continue; }
    const t = line.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // composite block close
    if (line === '}') { compositeStack.pop(); continue; }

    // composite block open: `state "Outer" as outer { ... }` or `state Outer {`
    const composite = line.match(/^state\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?\s*\{\s*$/i);
    if (composite) {
      const name = composite[1] || composite[2];
      const alias = composite[3];
      const id = makeId();
      const parent = currentParent();
      d.nodes.push({ id, kind: 'state', label: name, ...(parent ? { parent } : {}) });
      ref[name] = id;
      if (alias) ref[alias] = id;
      compositeStack.push(id);
      continue;
    }

    // state declaration: `state "Name" as alias` / `state Name <<choice>>`
    const stateDecl = line.match(/^state\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?(?:\s+<<(choice|fork|join)>>)?\s*$/i);
    if (stateDecl) {
      const name = stateDecl[1] || stateDecl[2];
      const alias = stateDecl[3];
      const stereo = stateDecl[4];
      const kind: StateNodeKind = stereo === 'choice' ? 'choice' : stereo === 'fork' ? 'fork' : stereo === 'join' ? 'join' : 'state';
      const id = makeId();
      const parent = currentParent();
      d.nodes.push({ id, kind, label: name, ...(parent ? { parent } : {}) });
      ref[name] = id;
      if (alias) ref[alias] = id;
      continue;
    }

    // state body lines: `StateName : entry / do_it` or `StateName : exit / clean` or just `StateName : foo`
    const bodyMatch = line.match(/^(\w+)\s*:\s*(.+)$/);
    if (bodyMatch && ref[bodyMatch[1]]) {
      const node = d.nodes.find(n => n.id === ref[bodyMatch[1]]);
      if (node && node.kind === 'state') {
        const text = bodyMatch[2].trim();
        const entry = text.match(/^entry\s*\/\s*(.+)$/i);
        const exit = text.match(/^exit\s*\/\s*(.+)$/i);
        if (entry) { node.entryAction = entry[1].trim(); continue; }
        if (exit)  { node.exitAction  = exit[1].trim();  continue; }
        node.body = node.body ? `${node.body}\n${text}` : text;
        continue;
      }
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

function parseUseCase(lines: string[]): UseCaseDiagram {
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

  for (const raw of lines) {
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

    // actor "X" as alias  /  actor X
    const actor = line.match(/^actor\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?\s*$/i);
    if (actor) {
      const name = actor[1] || actor[2];
      const alias = actor[3];
      const id = makeId();
      d.nodes.push({ id, kind: 'actor', label: name, alias, parent: currentBoundary ?? undefined });
      ref[name] = id;
      if (alias) ref[alias] = id;
      continue;
    }
    // usecase "X" as alias / usecase X
    const uc = line.match(/^usecase\s+(?:"([^"]+)"|(\w+))(?:\s+as\s+(\w+))?\s*$/i);
    if (uc) {
      const name = uc[1] || uc[2];
      const alias = uc[3];
      const id = makeId();
      d.nodes.push({ id, kind: 'usecase', label: name, alias, parent: currentBoundary ?? undefined });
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

function parseMindmap(lines: string[]): MindmapDiagram {
  const d: MindmapDiagram = { type: 'mindmap', nodes: [], preserved: [] };
  // PlantUML mindmaps use `* label`, `** label`, `***_ label` (left side), etc.
  // Lines on the LEFT side use `*_` `**_` etc. with a trailing underscore on stars.
  const stack: { id: string; depth: number }[] = []; // open ancestors
  for (const raw of lines) {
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
    const label = m[4].trim();
    const depth = stars.length - 1;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const parentId = stack.length ? stack[stack.length - 1].id : null;
    const id = makeId();
    d.nodes.push({ id, label, depth, parent: parentId, side, color });
    stack.push({ id, depth });
  }
  // Ensure a root exists.
  if (d.nodes.length === 0) {
    d.nodes.push({ id: makeId(), label: 'Idea', depth: 0, parent: null });
  }
  return d;
}

// ─── Gantt ────────────────────────────────────────────────────────────────

function parseGantt(lines: string[]): GanttDiagram {
  const d: GanttDiagram = { type: 'gantt', tasks: [], preserved: [] };
  const ref: Record<string, string> = {};
  function refOf(name: string): string {
    if (ref[name]) return ref[name];
    const id = makeId();
    d.tasks.push({ id, label: name });
    ref[name] = id;
    return id;
  }
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("'") || /^@(start|end)gantt/i.test(trimmed)) continue;
    if (PRESERVE_LINE_RE.test(trimmed)) { d.preserved!.push(raw); continue; }

    const t = trimmed.match(/^title\s+(.+)$/i);
    if (t) { d.title = t[1]; continue; }

    // Project starts <DATE>
    const pstart = trimmed.match(/^Project\s+starts?\s+(\d{4}-\d{2}-\d{2})/i);
    if (pstart) { d.projectStart = pstart[1]; continue; }

    // [Task] lasts N days [and is colored in X] [and starts at [Dep]'s end]
    const lastsM = trimmed.match(/^\[([^\]]+)\]\s+lasts\s+(\d+)\s+days?/i);
    if (lastsM) {
      const taskId = refOf(lastsM[1]);
      const task = d.tasks.find(t => t.id === taskId);
      if (task) {
        task.durationDays = parseInt(lastsM[2], 10);
        const rest = trimmed.slice(lastsM[0].length);
        const colM = rest.match(/\band\s+is\s+colored\s+in\s+(\S+)/i);
        if (colM) task.color = colM[1].startsWith('#') ? colM[1] : (/^[0-9a-fA-F]{3,8}$/.test(colM[1]) ? `#${colM[1]}` : colM[1]);
        const depM = rest.match(/\band\s+starts?\s+at\s+\[([^\]]+)\]'?s?\s+end/i);
        if (depM) (task.after ||= []).push(refOf(depM[1]));
      }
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

    // Milestone: `[Name] happens at <date|start>` or `[Name] happens at [Dep]'s end`
    const milestone = trimmed.match(/^\[([^\]]+)\]\s+happens?\s+at\s+(?:(\d{4}-\d{2}-\d{2}|start)|\[([^\]]+)\]'?s?\s+end)/i);
    if (milestone) {
      const taskId = refOf(milestone[1]);
      const task = d.tasks.find(t => t.id === taskId);
      if (task) {
        task.milestone = true;
        if (milestone[2] && milestone[2] !== 'start') task.start = milestone[2];
        if (milestone[3]) (task.after ||= []).push(refOf(milestone[3]));
      }
      continue;
    }

    // Progress: `[Name] is N% complete`
    const progress = trimmed.match(/^\[([^\]]+)\]\s+is\s+(\d+)%\s+complete/i);
    if (progress) {
      const task = d.tasks.find(t => t.id === refOf(progress[1]));
      if (task) task.progress = Math.max(0, Math.min(100, parseInt(progress[2], 10)));
      continue;
    }

    // Per-task color: `[Name] is colored in <color>` (hex or named)
    const colored = trimmed.match(/^\[([^\]]+)\]\s+is\s+colored\s+in\s+(\S+)/i);
    if (colored) {
      const task = d.tasks.find(t => t.id === refOf(colored[1]));
      if (task) {
        const c = colored[2];
        task.color = c.startsWith('#') ? c : (/^[0-9a-fA-F]{3,8}$/.test(c) ? `#${c}` : c);
      }
      continue;
    }

    // Calendar: `<date> is closed` → holiday
    const holiday = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+is\s+closed/i);
    if (holiday) {
      (d.holidays ||= []).push(holiday[1]);
      continue;
    }

    // Calendar: `saturday/sunday are closed` → skipWeekends
    if (/^saturday\s+are?\s+closed/i.test(trimmed) || /^sunday\s+are?\s+closed/i.test(trimmed)) {
      d.skipWeekends = true;
      continue;
    }

    d.preserved!.push(raw);
  }
  return d;
}

export function parsePlantUML(source: string): VisualDiagram | null {
  const lines = source.split('\n');
  const type = detectDiagramType(source);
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
