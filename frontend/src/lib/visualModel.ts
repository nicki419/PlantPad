// packages/plantpad/frontend/src/lib/visualModel.ts

export type DiagramType = 'sequence' | 'class' | 'unknown';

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

export interface SequenceDiagram {
  type: 'sequence';
  title?: string;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
  groups: SequenceGroup[];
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
}

// ─── Union ───────────────────────────────────────────────────────────────

export type VisualDiagram = SequenceDiagram | ClassDiagram;

export function emptySequenceDiagram(): SequenceDiagram {
  return { type: 'sequence', participants: [], messages: [], groups: [] };
}

export function emptyClassDiagram(): ClassDiagram {
  return { type: 'class', classes: [], relationships: [] };
}

export function detectDiagramType(source: string): DiagramType {
  if (
    /^\s*(participant|actor|boundary|control|entity|database|queue)\s/m.test(source) ||
    /^\s*"?[\w ()]+"?\s*(->+|-->+|<-+|<--+|->|-->|->>|-->>)\s*"?[\w ()]+"?/m.test(source)
  ) return 'sequence';
  if (/^\s*(class|interface|abstract\s+class|enum)\s+\w/m.test(source)) return 'class';
  return 'unknown';
}

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}
