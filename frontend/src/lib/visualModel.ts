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

export type NoteSide = 'left' | 'right' | 'over';

export interface SequenceNote {
  id: string;
  text: string;
  /** Participant the note attaches to. For `over` notes that span multiple
   *  participants, this is the leftmost participant. */
  participantId: string;
  side: NoteSide;
  /** Additional participant ids the note spans across (only used when side='over'). */
  overParticipantIds?: string[];
  color?: string;
}

export interface SequenceDiagram {
  type: 'sequence';
  title?: string;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
  groups: SequenceGroup[];
  notes?: SequenceNote[];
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
  members: ClassMember[];
  /** Optional sticky-note text. Emitted as `note left of ClassName : text`. */
  note?: string;
  /** Package this class belongs to. Empty = top-level. Wraps the class in a
   *  `package "PkgName" { ... }` block in codegen. */
  packageName?: string;
  x?: number;
  y?: number;
}

export interface ClassPackage {
  id: string;
  name: string;
  /** Optional color tint for the package frame. */
  color?: string;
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
  waypoint?: { x: number; y: number };
}

export interface ClassDiagram {
  type: 'class';
  title?: string;
  classes: ClassElement[];
  relationships: ClassRelationship[];
  /** Packages declared in the diagram. Classes reference them by name. */
  packages?: ClassPackage[];
  preserved?: string[];
}

// ─── Component diagram model ─────────────────────────────────────────────

export type ComponentKind =
  | 'component' | 'interface' | 'database' | 'cloud' | 'node' | 'queue' | 'actor' | 'package'
  // C4 model kinds
  | 'person' | 'system' | 'container'
  // Deployment-diagram kinds — same shape under PlantUML's component-diagram syntax
  | 'artifact' | 'executable' | 'folder' | 'frame' | 'rectangle' | 'storage';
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
  x?: number;
  y?: number;
}

export interface ComponentLink {
  id: string;
  from: string;
  to: string;
  style: ComponentLinkStyle;
  label?: string;
  waypoint?: { x: number; y: number };
}

export interface ComponentDiagram {
  type: 'component';
  title?: string;
  elements: ComponentElement[];
  links: ComponentLink[];
  preserved?: string[];
}

// ─── Activity diagram model ──────────────────────────────────────────────

export type ActivityNodeKind = 'start' | 'stop' | 'action' | 'decision' | 'merge' | 'fork' | 'join' | 'note';

export interface ActivityNode {
  id: string;
  kind: ActivityNodeKind;
  label: string;
  /** Swim lane this node belongs to (lane name, free-form). */
  swimlane?: string;
  x?: number;
  y?: number;
  color?: string;
}

export interface ActivityEdge {
  id: string;
  from: string;
  to: string;
  /** Decision branch label, e.g. "yes" / "no" / a guard expression. */
  label?: string;
  /** Optional user-set bend point (canvas-only; not serialized to PlantUML). */
  waypoint?: { x: number; y: number };
}

export interface ActivityDiagram {
  type: 'activity';
  title?: string;
  nodes: ActivityNode[];
  edges: ActivityEdge[];
  /** Ordered list of swim lane names; nodes reference these via swimlane. */
  swimlanes?: string[];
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
  /** Entry action — emitted as `State : entry / action`. */
  entryAction?: string;
  /** Exit action — emitted as `State : exit / action`. */
  exitAction?: string;
  /** Parent state id. When set, this state is a child of a composite state
   *  and gets nested inside its parent's `state Parent { ... }` block. */
  parent?: string;
  x?: number;
  y?: number;
  color?: string;
}

export interface StateTransition {
  id: string;
  from: string;
  to: string;
  label?: string; // event / [guard] / action
  waypoint?: { x: number; y: number };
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
}

export type UseCaseLinkKind = 'association' | 'include' | 'extend' | 'generalization';

export interface UseCaseLink {
  id: string;
  from: string;
  to: string;
  kind: UseCaseLinkKind;
  label?: string;
  waypoint?: { x: number; y: number };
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
  /** When true, render as a single-day milestone (diamond) instead of a bar.
   *  Emitted as `[label] happens at <date>`. */
  milestone?: boolean;
  /** Completion percent, 0-100. Emitted as `[label] is 50% complete`. */
  progress?: number;
}

export interface GanttDiagram {
  type: 'gantt';
  title?: string;
  projectStart?: string; // YYYY-MM-DD
  tasks: GanttTask[];
  /** YYYY-MM-DD dates that should be treated as closed (excluded from the
   *  project timeline). Emitted as `<date> is closed`. */
  holidays?: string[];
  /** When true, weekends are skipped (Saturday + Sunday). */
  skipWeekends?: boolean;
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
  if (
    /^\s*(participant|actor|boundary|control|entity|database|queue)\s+\w/m.test(source) ||
    /^\s*"?[\w ()]+"?\s*(->+|-->+|<-+|<--+|->|-->|->>|-->>)\s*"?[\w ()]+"?\s*:/m.test(source)
  ) return 'sequence';
  if (/^\s*(class|interface|abstract\s+class|enum)\s+\w/m.test(source)) return 'class';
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
