// Canonical in-memory model for all diagram types and languages.
//
// Design goals:
//   - Language-neutral: plantuml and mermaid share the same Node/Edge shapes.
//   - Kind-neutral: all diagram types (sequence, class, …) live in one model.
//   - Round-trip safe: lines the parser can't map are preserved in `passthrough`
//     and emitted verbatim so the user never loses work on a visual roundtrip.
//   - Migration-compatible: union member names match visualModel.ts where
//     possible so porting existing canvases is mostly import-rewriting.
//
// Phase notes (see MIGRATION_PLAN.md):
//   - Item B (this file): types only, zero behaviour.
//   - Item C: SequenceCanvas migrated to DiagramModel.
//   - Item D: Mermaid parse/emit.
//   - Item E+: remaining canvases.

// ─────────────────────────────────────────────────────────────────────────────
// Top-level model
// ─────────────────────────────────────────────────────────────────────────────

export type Language = 'plantuml' | 'mermaid';

export type DiagramKind =
  | 'sequence'
  | 'class'
  | 'component'
  | 'state'
  | 'activity'
  | 'usecase'
  | 'gantt'
  | 'mindmap'
  | 'erd'
  | 'flowchart'
  | 'unknown';

export interface DiagramModel {
  language: Language;
  kind: DiagramKind;
  title?: string;
  nodes: Node[];
  edges: Edge[];
  notes: Note[];
  /** Lines the parser couldn't map to the typed model. Emitted verbatim in
   *  original order so the user's source survives a visual round-trip. */
  passthrough: PassthroughLine[];
  /** Diagram-type-specific metadata that doesn't fit the generic Node/Edge
   *  shape. Stored as a JSON-serialisable bag — e.g. swimlane order for
   *  activity diagrams, date format for gantt, direction for flowchart. */
  meta: Record<string, unknown>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Nodes
// ─────────────────────────────────────────────────────────────────────────────

export type NodeKind =
  // Sequence participants (plantuml + mermaid)
  | 'participant' | 'actor' | 'boundary' | 'control' | 'entity' | 'database'
  | 'queue' | 'collections'
  // Class diagram elements
  | 'class' | 'abstract' | 'interface' | 'enum'
  // Component / deployment diagram elements
  | 'component' | 'cloud' | 'node' | 'package'
  | 'artifact' | 'executable' | 'folder' | 'frame' | 'rectangle' | 'storage'
  // C4 model
  | 'person' | 'system' | 'container'
  // Activity diagram
  | 'start' | 'stop' | 'action' | 'decision' | 'merge' | 'fork' | 'join'
  // State diagram
  | 'state' | 'choice'
  // Use-case diagram
  | 'usecase'
  // Gantt
  | 'task' | 'milestone'
  // Mindmap
  | 'mindmap-root' | 'mindmap-node'
  // Shared / generic
  | 'note'
  | 'unknown';

export interface Node {
  /** Stable identifier — survives source reformatting. */
  id: string;
  kind: NodeKind;
  /** Human-readable display label. */
  label: string;
  /** User-authored alias (e.g. `A` in `participant App as A`). */
  alias?: string;
  /** Stereotype text without angle brackets, e.g. `service` from `<<service>>`. */
  stereotype?: string;
  /** Flexible property bag: visual x/y position, color, icon, etc.
   *  Keys that the emitter understands are listed in each language's emit.ts;
   *  everything else is passed through as a comment to avoid data loss. */
  attributes?: Record<string, string>;
  /** Child nodes for nested constructs: package contents, class members,
   *  composite states, mindmap subtrees, etc. */
  children?: Node[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Edges
// ─────────────────────────────────────────────────────────────────────────────

export type EdgeKind =
  // Sequence message arrow styles (plantuml + mermaid)
  | 'sync'          // ->   (solid filled)
  | 'async'         // ->>  (solid open)
  | 'return'        // -->  (dashed)
  | 'return-async'  // -->> (dashed open)
  | 'create'        // ->o  (create lifecycle)
  | 'destroy'       // ->x
  | 'bidirectional' // <->
  | 'lost'          // ->]
  | 'found'         // [->
  // Class diagram relationships
  | 'extends'       // <|--
  | 'implements'    // <|..
  | 'composition'   // *--
  | 'aggregation'   // o--
  | 'association'   // -->
  | 'dependency'    // ..>
  | 'realization'   // ..|>
  // Component / deployment links
  | 'link'          // -->
  | 'dashed-link'   // ..>
  // Activity / flowchart flow
  | 'flow'          // plain transition
  // State transitions
  | 'transition'    // [event [guard] / action]
  // Use-case
  | 'include'       // <<include>>
  | 'extend'        // <<extend>>
  | 'generalization'
  // Generic
  | 'unknown';

export interface Edge {
  /** Stable identifier. */
  id: string;
  /** Source node id. */
  from: string;
  /** Target node id. */
  to: string;
  kind: EdgeKind;
  /** Arrow / link label text. */
  label?: string;
  /** Multiplicity at the source end (class diagrams). */
  fromMultiplicity?: string;
  /** Multiplicity at the target end (class diagrams). */
  toMultiplicity?: string;
  /** Flexible extras: activation flag, async flag, colour, etc. */
  attributes?: Record<string, string>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Notes
// ─────────────────────────────────────────────────────────────────────────────

export type NoteSide = 'left' | 'right' | 'over';

export interface Note {
  id: string;
  text: string;
  /** Which side of the attached node(s) the note appears on. */
  side?: NoteSide;
  /** Node ids this note is attached to. Multiple ids for an `over` note that
   *  spans several participants. */
  nodeIds?: string[];
  color?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Passthrough
// ─────────────────────────────────────────────────────────────────────────────

export interface PassthroughLine {
  /** Zero-based line index in the original source. Parsers use this to
   *  re-insert lines in the correct position on emit. */
  lineIndex: number;
  /** Verbatim source line including any trailing whitespace or comment. */
  text: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Lightweight unique-id generator for newly created nodes / edges. */
export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Empty-model factory — the canonical starting point for all parsers. */
export function emptyDiagramModel(language: Language, kind: DiagramKind): DiagramModel {
  return { language, kind, nodes: [], edges: [], notes: [], passthrough: [], meta: {} };
}
