// packages/plantpad/frontend/src/lib/visualModel.ts

export type DiagramType = 'sequence' | 'class' | 'component' | 'activity' | 'state' | 'usecase' | 'mindmap' | 'gantt' | 'unknown';

// ─── Sequence diagram model ───────────────────────────────────────────────

export type ParticipantKind = 'participant' | 'actor' | 'boundary' | 'control' | 'entity' | 'database' | 'queue' | 'collections';

export interface SequenceParticipant {
  id: string;
  kind: ParticipantKind;
  name: string;
  alias?: string;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). First entry wins conflicts. */
  classes?: string[];
}

export type ArrowStyle =
  | '->' | '-->' | '<-' | '<--' | '->>' | '-->>' | '-\\' | '-/'
  | 'x->' | '->x' | '->o' | '-->o' | 'o->' | 'o-->'
  | '<->' | '<-->' | '[->]' | '[->' | '->]';

export interface SequenceMessage {
  id: string;
  from: string;   // participant id
  to: string;     // participant id
  label: string;
  style: ArrowStyle;
  activate?: boolean;
  deactivate?: boolean;
}

export interface SequenceGroup {
  id: string;
  type: 'loop' | 'alt' | 'opt' | 'group' | 'break' | 'critical' | 'ref';
  label: string;
  messageIds: string[];
}

export interface SequenceDiagram {
  type: 'sequence';
  title?: string;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
  groups: SequenceGroup[];
  /** Lines we couldn't parse — preserved verbatim so round-trip doesn't lose them. */
  preserved?: string[];
}

// ─── Class diagram model ─────────────────────────────────────────────────

export type ClassKind = 'class' | 'abstract class' | 'interface' | 'enum';
export type Visibility = '+' | '-' | '#' | '~';

export interface ClassMember {
  id: string;
  visibility: Visibility;
  name: string;
  type?: string;
  isMethod: boolean;
  isStatic?: boolean;
  isAbstract?: boolean;
}

export interface ClassElement {
  id: string;
  kind: ClassKind;
  name: string;
  stereotype?: string;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). First entry wins conflicts. */
  classes?: string[];
  members: ClassMember[];
  x?: number;
  y?: number;
}

export type RelationshipType =
  | 'extends'      // <|--
  | 'implements'   // <|..
  | 'composition'  // *--
  | 'aggregation'  // o--
  | 'association'  // -->
  | 'dependency'   // ..>
  | 'realization'; // ..|>

export interface ClassRelationship {
  id: string;
  from: string;    // class id
  to: string;      // class id
  type: RelationshipType;
  fromLabel?: string;
  toLabel?: string;
  centerLabel?: string;
}

export interface ClassDiagram {
  type: 'class';
  title?: string;
  classes: ClassElement[];
  relationships: ClassRelationship[];
  preserved?: string[];
}

// ─── Component diagram model ─────────────────────────────────────────────

export type ComponentKind =
  | 'component' | 'interface' | 'database' | 'cloud' | 'node' | 'queue' | 'actor' | 'package'
  // C4 model kinds
  | 'person' | 'system' | 'container';
export type ComponentLinkStyle = '-->' | '->' | '--' | '..>' | '..';

export interface ComponentElement {
  id: string;
  kind: ComponentKind;
  name: string;
  alias?: string;
  /** Free-text description (used by C4 macros, optional). */
  description?: string;
  /** Tech/stack annotation (used by C4 Container). */
  technology?: string;
  /** PlantUML sprite macro applied to this element (e.g. "AzureAppService"). */
  sprite?: string;
  /** parent package id, if any (for nesting) */
  parent?: string;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). Not supported for C4 kinds. */
  classes?: string[];
  x?: number;
  y?: number;
}

export interface ComponentLink {
  id: string;
  from: string;
  to: string;
  style: ComponentLinkStyle;
  label?: string;
}

export interface ComponentDiagram {
  type: 'component';
  title?: string;
  elements: ComponentElement[];
  links: ComponentLink[];
  preserved?: string[];
}

// ─── Activity diagram model ──────────────────────────────────────────────

export type ActivityNodeKind = 'start' | 'stop' | 'action' | 'decision' | 'merge' | 'note';

export interface ActivityNode {
  id: string;
  kind: ActivityNodeKind;
  label: string;
  x?: number;
  y?: number;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). Only "action" nodes emit them. */
  classes?: string[];
}

export interface ActivityEdge {
  id: string;
  from: string;
  to: string;
  /** Decision branch label, e.g. "yes" / "no" / a guard expression. */
  label?: string;
}

export interface ActivityDiagram {
  type: 'activity';
  title?: string;
  nodes: ActivityNode[];
  edges: ActivityEdge[];
  preserved?: string[];
}

// ─── State diagram model ─────────────────────────────────────────────────

export type StateNodeKind = 'start' | 'stop' | 'state' | 'choice' | 'fork' | 'join';

export interface StateNode {
  id: string;
  kind: StateNodeKind;
  label: string;
  /** Optional internal activities (lines inside the state). */
  body?: string;
  x?: number;
  y?: number;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). Not supported on start/stop nodes. */
  classes?: string[];
}

export interface StateTransition {
  id: string;
  from: string;
  to: string;
  label?: string; // event / [guard] / action
}

export interface StateDiagram {
  type: 'state';
  title?: string;
  nodes: StateNode[];
  transitions: StateTransition[];
  preserved?: string[];
}

// ─── Use case diagram model ──────────────────────────────────────────────

export type UseCaseNodeKind = 'actor' | 'usecase' | 'boundary';

export interface UseCaseNode {
  id: string;
  kind: UseCaseNodeKind;
  label: string;
  alias?: string;
  parent?: string; // boundary id
  x?: number;
  y?: number;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). */
  classes?: string[];
}

export type UseCaseLinkKind = 'association' | 'include' | 'extend' | 'generalization';

export interface UseCaseLink {
  id: string;
  from: string;
  to: string;
  kind: UseCaseLinkKind;
  label?: string;
}

export interface UseCaseDiagram {
  type: 'usecase';
  title?: string;
  nodes: UseCaseNode[];
  links: UseCaseLink[];
  preserved?: string[];
}

// ─── Mindmap diagram model ───────────────────────────────────────────────

/** Side determines whether the node hangs left or right of the root. */
export type MindmapSide = 'left' | 'right';

export interface MindmapNode {
  id: string;
  label: string;
  /** depth 0 = root. */
  depth: number;
  /** parent node id; null for root. */
  parent: string | null;
  side?: MindmapSide;
  color?: string;
  /** Ordered style-class names (without the "pp-" prefix). */
  classes?: string[];
}

export interface MindmapDiagram {
  type: 'mindmap';
  title?: string;
  nodes: MindmapNode[]; // depth-first order; first node is the root
  preserved?: string[];
}

// ─── Gantt diagram model ─────────────────────────────────────────────────

export interface GanttTask {
  id: string;
  label: string;
  /** Duration in days (when no explicit start). */
  durationDays?: number;
  /** YYYY-MM-DD start. */
  start?: string;
  /** YYYY-MM-DD end (computed if duration set). */
  end?: string;
  /** ids of tasks this depends on (starts after). */
  after?: string[];
  color?: string;
}

export interface GanttDiagram {
  type: 'gantt';
  title?: string;
  projectStart?: string; // YYYY-MM-DD
  tasks: GanttTask[];
  preserved?: string[];
}

// ─── Union ───────────────────────────────────────────────────────────────

export type VisualDiagram = SequenceDiagram | ClassDiagram | ComponentDiagram | ActivityDiagram | StateDiagram | UseCaseDiagram | MindmapDiagram | GanttDiagram;
export type DiagramTypeUnion = VisualDiagram['type'];

export function emptySequenceDiagram(): SequenceDiagram {
  return { type: 'sequence', participants: [], messages: [], groups: [] };
}

export function emptyClassDiagram(): ClassDiagram {
  return { type: 'class', classes: [], relationships: [] };
}

export function emptyComponentDiagram(): ComponentDiagram {
  return { type: 'component', elements: [], links: [] };
}

export function emptyActivityDiagram(): ActivityDiagram {
  return { type: 'activity', nodes: [], edges: [] };
}

export function emptyStateDiagram(): StateDiagram {
  return { type: 'state', nodes: [], transitions: [] };
}

export function emptyUseCaseDiagram(): UseCaseDiagram {
  return { type: 'usecase', nodes: [], links: [] };
}

export function emptyMindmapDiagram(): MindmapDiagram {
  return { type: 'mindmap', nodes: [{ id: makeId(), label: 'Idea', depth: 0, parent: null }] };
}

export function emptyGanttDiagram(): GanttDiagram {
  return { type: 'gantt', tasks: [] };
}

export function detectDiagramType(source: string): DiagramType {
  if (/@startmindmap/i.test(source)) return 'mindmap';
  if (/@startgantt/i.test(source)) return 'gantt';
  // Explicit use-case declarations win over the sequence keyword check: the
  // `actor` keyword is shared by both diagram types.
  if (/^\s*usecase\s+/im.test(source)) return 'usecase';
  if (
    /^\s*(participant|actor|boundary|control|entity|database|queue)\s+"?\w/m.test(source) ||
    /^\s*"?[\w ()]+"?\s*(->+|-->+|<-+|<--+|->|-->|->>|-->>)\s*"?[\w ()]+"?\s*:/m.test(source)
  ) return 'sequence';
  if (/^\s*(class|interface|abstract\s+class|enum)\s+"?\w/m.test(source)) return 'class';
  // Activity: "start"/"stop" keywords + :action; lines + if (...) then
  if (/^\s*start\s*$/m.test(source) && (/^\s*:[^;]+;/m.test(source) || /^\s*stop\s*$/m.test(source))) return 'activity';
  // State: [*] --> X transitions
  if (/^\s*\[\*\]\s*-->/m.test(source) || /^\s*state\s+["\w]/m.test(source)) return 'state';
  // Use case: (X) ovals, actor :name:, usecase
  if (/^\s*\([\w ]+\)/m.test(source) || /^\s*usecase\s+/im.test(source) || /^\s*actor\s+\w+\s+as\s+\w+/im.test(source)) return 'usecase';
  if (
    /^\s*(component|cloud|node|queue|package)\s+["\w]/m.test(source) ||
    /^\s*\[[\w ()]+\]/m.test(source) ||
    /^\s*(Person|System|Container(?:Db|Queue)?|System_Boundary|Rel(?:_(?:Back|Up|Down|Left|Right|U|D|L|R))?)\s*\(/m.test(source)
  ) return 'component';
  return 'unknown';
}

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

// ─── Style classes on elements ───────────────────────────────────────────
//
// An element opts into a named style class by listing it in `classes`. The
// names are bare (no prefix); codegen serializes each one as the namespaced
// stereotype token `<<pp-<name>>`. Precedence is fixed by the order of that
// token list: inline colour beats every class, and among classes the first
// one listed on the element wins a property conflict
// (docs/class-based-styles.md §4.5). `classRefs()` in plantumlCodegen emits
// the list in this order, before the inline colour, which is what makes the
// rule hold in the rendered diagram.

/** Fixed namespace that keeps class references out of semantic stereotype space. */
export const STYLE_CLASS_PREFIX = 'pp-';

/** Serialized class-name grammar (already normalised to lowercase). */
export const STYLE_CLASS_NAME_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** Any element interface that can carry style-class references. */
export interface ClassCarrier {
  classes?: string[];
}

/** The model types that may carry a class list at all. */
export type ClassCapableElement =
  | SequenceParticipant
  | ClassElement
  | ComponentElement
  | ActivityNode
  | StateNode
  | UseCaseNode
  | MindmapNode;

/** Trim + lowercase, matching the backend's class-name normalisation. */
export function normalizeClassName(name: string): string {
  return String(name ?? '').trim().toLowerCase();
}

/** True when a normalised name is legal to serialize as `<<pp-name>>`. */
export function isValidClassName(name: string): boolean {
  return STYLE_CLASS_NAME_RE.test(normalizeClassName(name));
}

/** The element's class list, or an empty array when the optional field is absent. */
export function elementClasses(el: ClassCarrier): string[] {
  return el.classes ? [...el.classes] : [];
}

// Empty lists drop the field entirely instead of storing [], so an element
// that never carried classes keeps serializing exactly as it did before.
function withClasses<T extends ClassCarrier>(el: T, classes: string[]): T {
  if (classes.length === 0 && el.classes === undefined) return el;
  const next = { ...el };
  if (classes.length === 0) delete next.classes;
  else next.classes = classes;
  return next;
}

/** Replace the class list: normalise, drop empties, de-dupe, keep first-seen order. */
export function setClasses<T extends ClassCarrier>(el: T, names: readonly string[]): T {
  const seen = new Set<string>();
  const classes: string[] = [];
  for (const raw of names ?? []) {
    const name = normalizeClassName(raw);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    classes.push(name);
  }
  return withClasses(el, classes);
}

/** Append a class if absent; no-op (same object) when already present. */
export function addClass<T extends ClassCarrier>(el: T, name: string): T {
  const normalised = normalizeClassName(name);
  if (!normalised) return el;
  if (hasClass(el, normalised)) return el;
  return withClasses(el, [...elementClasses(el), normalised]);
}

/** Remove a class if present; removing the last one drops the field. */
export function removeClass<T extends ClassCarrier>(el: T, name: string): T {
  const normalised = normalizeClassName(name);
  if (!normalised) return el;
  const next = elementClasses(el).filter((existing) => normalizeClassName(existing) !== normalised);
  if (next.length === elementClasses(el).length) return el;
  return withClasses(el, next);
}

/** True when the element lists the given class (case-insensitive). */
export function hasClass(el: ClassCarrier, name: string): boolean {
  const normalised = normalizeClassName(name);
  if (!normalised) return false;
  return elementClasses(el).some((existing) => normalizeClassName(existing) === normalised);
}

/**
 * Whether this element kind can carry class references in PlantUML output.
 * Gantt tasks, C4 macros, non-action activity nodes and start/stop states
 * have no valid stereotype slot (docs/class-based-styles.md §4.3, §9).
 */
export function isClassCapable(el: { kind?: string }): boolean {
  const kind = el.kind;
  if (!kind) return false; // gantt tasks have no `kind`
  if (kind === 'person' || kind === 'system' || kind === 'container') return false; // C4 macros
  if (kind === 'start' || kind === 'stop') return false; // activity + state terminators
  if (kind === 'decision' || kind === 'merge' || kind === 'note') return false; // activity-only kinds
  return true;
}

/**
 * Normalised, de-duplicated, order-preserving class names that are safe to
 * serialize. Malformed names are skipped rather than injected into the
 * stereotype token; callers surface them through `classReferenceWarnings`.
 */
export function emittableClassNames(el: ClassCarrier): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!STYLE_CLASS_NAME_RE.test(name) || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/** Class names the element references but that are not defined in the active style. */
export function unresolvedClasses(el: ClassCarrier, known: Iterable<string>): string[] {
  const knownNames = new Set<string>();
  for (const name of known) knownNames.add(normalizeClassName(name));
  const seen = new Set<string>();
  const unresolved: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!name || !STYLE_CLASS_NAME_RE.test(name) || knownNames.has(name) || seen.has(name)) continue;
    seen.add(name);
    unresolved.push(name);
  }
  return unresolved;
}

/** Class names that violate the serialized grammar and are therefore not emitted. */
export function invalidClassNames(el: ClassCarrier): string[] {
  const seen = new Set<string>();
  const invalid: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!name || STYLE_CLASS_NAME_RE.test(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    invalid.push(name);
  }
  return invalid;
}

/**
 * Warnings for an element's class references, in the wording the backend uses
 * for document-level scans. Unknown classes warn and are ignored; they never
 * fail the render (docs/class-based-styles.md §4.6).
 */
export function classReferenceWarnings(el: ClassCarrier, known: Iterable<string>): string[] {
  const warnings = invalidClassNames(el).map(
    (name) => `invalid style class '${name}' ignored (names must match ^[a-z][a-z0-9-]{0,39}$)`,
  );
  for (const name of unresolvedClasses(el, known)) {
    warnings.push(`unresolved style class '${name}' (no definition in the active style)`);
  }
  return warnings;
}

