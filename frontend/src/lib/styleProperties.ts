export interface StyleProperties {
  global: {
    backgroundColor: string;
    fontName: string;
    fontSize: number;
    fontColor: string;
    arrowColor: string;
    arrowThickness: number;
    arrowFontColor: string;
    arrowFontSize: number;
    shadowing: boolean;
    lineType: 'ortho' | 'polyline' | '';
    roundCorner: number;
    padding: number;
    nodesep: number;
    ranksep: number;
    defaultBorderColor: string;
    titleFontColor: string;
    titleFontSize: number;
  };
  sequence: {
    participantBg: string;
    participantBorder: string;
    participantFontColor: string;
    actorBg: string;
    actorBorder: string;
    actorFontColor: string;
    arrowColor: string;
    arrowFontColor: string;
    arrowFontSize: number;
    lifelineBorder: string;
    lifelineBackground: string;
    groupBg: string;
    groupBorder: string;
    groupHeaderFontColor: string;
    dividerBg: string;
    dividerBorder: string;
    boxBg: string;
    boxBorder: string;
  };
  classdiagram: {
    classBg: string;
    classBorder: string;
    classFontColor: string;
    classHeaderBg: string;
    classAttributeFontSize: number;
    classAttributeFontColor: string;
    interfaceBg: string;
    interfaceBorder: string;
    abstractBg: string;
    abstractBorder: string;
    enumBg: string;
    enumBorder: string;
    arrowColor: string;
    arrowFontColor: string;
    stereotypeABg: string;
    stereotypeCBg: string;
    stereotypeEBg: string;
    stereotypeIBg: string;
    packageBg: string;
    packageBorder: string;
  };
  activity: {
    bg: string;
    border: string;
    fontColor: string;
    diamondBg: string;
    diamondBorder: string;
    diamondFontColor: string;
    startColor: string;
    endColor: string;
    barColor: string;
    arrowColor: string;
    arrowFontColor: string;
  };
  component: {
    componentBg: string;
    componentBorder: string;
    componentFontColor: string;
    packageBg: string;
    packageBorder: string;
    packageStyle: 'rectangle' | 'folder' | 'frame' | 'cloud' | 'node' | '';
    interfaceBg: string;
    interfaceBorder: string;
    databaseBg: string;
    databaseBorder: string;
    cloudBg: string;
    cloudBorder: string;
    nodeBg: string;
    nodeBorder: string;
  };
  state: {
    stateBg: string;
    stateBorder: string;
    stateFontColor: string;
    startColor: string;
    endColor: string;
    arrowColor: string;
  };
  usecase: {
    actorBg: string;
    actorBorder: string;
    usecaseBg: string;
    usecaseBorder: string;
    usecaseFontColor: string;
    arrowColor: string;
  };
  notes: {
    bg: string;
    border: string;
    fontColor: string;
    fontSize: number;
  };
}

export const DEFAULT_PROPERTIES: StyleProperties = {
  global: {
    backgroundColor: '#FFFFFF',
    fontName: 'Arial',
    fontSize: 13,
    fontColor: '#1F2937',
    arrowColor: '#374151',
    arrowThickness: 1,
    arrowFontColor: '#374151',
    arrowFontSize: 11,
    shadowing: false,
    lineType: '',
    roundCorner: 8,
    padding: 4,
    nodesep: 40,
    ranksep: 40,
    defaultBorderColor: '#CBD5E1',
    titleFontColor: '#0F172A',
    titleFontSize: 18,
  },
  sequence: {
    participantBg: '#E8F4FF',
    participantBorder: '#5B9BD5',
    participantFontColor: '#0F172A',
    actorBg: '#FFF3E0',
    actorBorder: '#D97706',
    actorFontColor: '#0F172A',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
    arrowFontSize: 11,
    lifelineBorder: '#9CA3AF',
    lifelineBackground: '#F3F4F6',
    groupBg: '#F3F4F6',
    groupBorder: '#9CA3AF',
    groupHeaderFontColor: '#0F172A',
    dividerBg: '#E5E7EB',
    dividerBorder: '#9CA3AF',
    boxBg: '#FFFFFF',
    boxBorder: '#D1D5DB',
  },
  classdiagram: {
    classBg: '#FFFFF0',
    classBorder: '#94A3B8',
    classFontColor: '#0F172A',
    classHeaderBg: '#E8E8FF',
    classAttributeFontSize: 12,
    classAttributeFontColor: '#374151',
    interfaceBg: '#F0FFF0',
    interfaceBorder: '#10B981',
    abstractBg: '#FFF0F0',
    abstractBorder: '#94A3B8',
    enumBg: '#F0F9FF',
    enumBorder: '#94A3B8',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
    stereotypeABg: '#FFE0B2',
    stereotypeCBg: '#FFFFE0',
    stereotypeEBg: '#FFE4E1',
    stereotypeIBg: '#E0F7FA',
    packageBg: '#FAFAFA',
    packageBorder: '#94A3B8',
  },
  activity: {
    bg: '#E8F4FF',
    border: '#5B9BD5',
    fontColor: '#0F172A',
    diamondBg: '#FFF3E0',
    diamondBorder: '#D97706',
    diamondFontColor: '#0F172A',
    startColor: '#22C55E',
    endColor: '#EF4444',
    barColor: '#374151',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
  },
  component: {
    componentBg: '#FFFFFF',
    componentBorder: '#5B9BD5',
    componentFontColor: '#0F172A',
    packageBg: '#FAFAFA',
    packageBorder: '#94A3B8',
    packageStyle: '',
    interfaceBg: '#F0FFF0',
    interfaceBorder: '#10B981',
    databaseBg: '#FEF3C7',
    databaseBorder: '#D97706',
    cloudBg: '#F3F4F6',
    cloudBorder: '#9CA3AF',
    nodeBg: '#E0E7FF',
    nodeBorder: '#6366F1',
  },
  state: {
    stateBg: '#F0F9FF',
    stateBorder: '#0EA5E9',
    stateFontColor: '#0F172A',
    startColor: '#22C55E',
    endColor: '#EF4444',
    arrowColor: '#374151',
  },
  usecase: {
    actorBg: '#FFF3E0',
    actorBorder: '#D97706',
    usecaseBg: '#E8F4FF',
    usecaseBorder: '#5B9BD5',
    usecaseFontColor: '#0F172A',
    arrowColor: '#374151',
  },
  notes: {
    bg: '#FFFFE0',
    border: '#CA8A04',
    fontColor: '#374151',
    fontSize: 11,
  },
};

const FONT_OPTIONS = [
  'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana',
  'Trebuchet MS', 'IBM Plex Sans', 'Inter', 'Roboto', 'monospace',
];
export { FONT_OPTIONS };

type SkinparamMapping = { action: 'port' | 'keep' | 'drop'; rules: string[] };

// PlantUML widget mappings from docs/skinparam-to-css-mapping.md §6.
// Render diffs on PlantUML 1.2026.3 show CSS equivalents of defaultFont*
// miss class stereotype labels and ArrowThickness misses dashed arrows.
// Keep ClassStereotypeFontColor automatic to pin the class stereotype label
// to PlantUML's automatic black instead of inheriting defaultFontColor.
export const SKINPARAM_TO_CSS = {
  shadowing: { action: 'port', rules: ['root { Shadowing {value} }'] },
  backgroundColor: { action: 'port', rules: ['document { BackGroundColor {value} }'] },
  defaultFontName: { action: 'keep', rules: ['skinparam defaultFontName {value}'] },
  defaultFontSize: { action: 'keep', rules: ['skinparam defaultFontSize {value}'] },
  defaultFontColor: { action: 'keep', rules: ['skinparam defaultFontColor {value}'] },
  ArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  ArrowThickness: { action: 'keep', rules: ['skinparam ArrowThickness {value}'] },
  ArrowFontColor: { action: 'port', rules: ['arrow { FontColor {value} }'] },
  ArrowFontSize: { action: 'port', rules: ['arrow { FontSize {value} }'] },
  roundCorner: { action: 'keep', rules: ['skinparam roundCorner {value}'] },
  padding: { action: 'keep', rules: ['skinparam padding {value}'] },
  Nodesep: { action: 'keep', rules: ['skinparam Nodesep {value}'] },
  Ranksep: { action: 'keep', rules: ['skinparam Ranksep {value}'] },
  DefaultBorderColor: { action: 'drop', rules: [] },
  TitleFontColor: { action: 'port', rules: ['document { title { FontColor {value} } }'] },
  TitleFontSize: { action: 'port', rules: ['document { title { FontSize {value} } }'] },
  linetype: { action: 'keep', rules: ['skinparam linetype {value}'] },
  SequenceParticipantBackgroundColor: { action: 'port', rules: ['participant { BackGroundColor {value} }'] },
  SequenceParticipantBorderColor: { action: 'port', rules: ['participant { LineColor {value} }'] },
  SequenceParticipantFontColor: { action: 'port', rules: ['participant { FontColor {value} }'] },
  SequenceActorBackgroundColor: { action: 'port', rules: ['actor { BackGroundColor {value} }'] },
  SequenceActorBorderColor: { action: 'port', rules: ['actor { LineColor {value} }'] },
  SequenceActorFontColor: { action: 'port', rules: ['actor { FontColor {value} }'] },
  SequenceArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  SequenceArrowFontColor: { action: 'port', rules: ['arrow { FontColor {value} }'] },
  SequenceArrowFontSize: { action: 'port', rules: ['arrow { FontSize {value} }'] },
  SequenceLifeLineBorderColor: { action: 'port', rules: ['lifeline { LineColor {value} }'] },
  SequenceLifeLineBackgroundColor: { action: 'port', rules: ['activationBox { BackGroundColor {value} }'] },
  SequenceGroupBackgroundColor: { action: 'port', rules: ['groupHeader { BackGroundColor {value} }'] },
  SequenceGroupBorderColor: { action: 'port', rules: ['group { LineColor {value} }', 'groupHeader { LineColor {value} }'] },
  SequenceGroupHeaderFontColor: { action: 'port', rules: ['groupHeader { FontColor {value} }'] },
  SequenceDividerBackgroundColor: { action: 'port', rules: ['separator { BackGroundColor {value} }'] },
  SequenceDividerBorderColor: { action: 'port', rules: ['separator { LineColor {value} }'] },
  SequenceBoxBackgroundColor: { action: 'port', rules: ['box { BackGroundColor {value} }'] },
  SequenceBoxBorderColor: { action: 'port', rules: ['box { LineColor {value} }'] },
  ClassBackgroundColor: { action: 'port', rules: ['element { class { BackGroundColor {value} } }'] },
  ClassBorderColor: { action: 'port', rules: ['element { class { LineColor {value} } }'] },
  ClassFontColor: { action: 'port', rules: ['element { class { header { FontColor {value} } } }'] },
  ClassHeaderBackgroundColor: { action: 'port', rules: ['element { class { header { BackGroundColor {value} } } }'] },
  ClassAttributeFontSize: { action: 'port', rules: ['element { class { FontSize {value} } }'] },
  ClassAttributeFontColor: { action: 'port', rules: ['element { class { FontColor {value} } }'] },
  InterfaceBackgroundColor: { action: 'port', rules: ['interface { BackGroundColor {value} }'] },
  InterfaceBorderColor: { action: 'port', rules: ['interface { LineColor {value} }'] },
  AbstractClassBackgroundColor: { action: 'drop', rules: [] },
  AbstractClassBorderColor: { action: 'drop', rules: [] },
  EnumBackgroundColor: { action: 'drop', rules: [] },
  EnumBorderColor: { action: 'drop', rules: [] },
  ClassArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  ClassArrowFontColor: { action: 'port', rules: ['arrow { FontColor {value} }'] },
  ClassStereotypeFontColor: { action: 'keep', rules: ['skinparam ClassStereotypeFontColor automatic'] },
  StereotypeABackgroundColor: { action: 'port', rules: ['spotAbstractClass { BackGroundColor {value} }'] },
  StereotypeCBackgroundColor: { action: 'port', rules: ['spotClass { BackGroundColor {value} }'] },
  StereotypeEBackgroundColor: { action: 'port', rules: ['spotEnum { BackGroundColor {value} }'] },
  StereotypeIBackgroundColor: { action: 'port', rules: ['spotInterface { BackGroundColor {value} }'] },
  PackageBackgroundColor: { action: 'port', rules: ['group { BackGroundColor {value} }'] },
  PackageBorderColor: { action: 'port', rules: ['group { LineColor {value} }'] },
  ActivityBackgroundColor: { action: 'port', rules: ['activity { BackGroundColor {value} }'] },
  ActivityBorderColor: { action: 'port', rules: ['activity { LineColor {value} }'] },
  ActivityFontColor: { action: 'port', rules: ['activity { FontColor {value} }'] },
  ActivityDiamondBackgroundColor: { action: 'port', rules: ['diamond { BackGroundColor {value} }'] },
  ActivityDiamondBorderColor: { action: 'port', rules: ['diamond { LineColor {value} }'] },
  ActivityDiamondFontColor: { action: 'port', rules: ['diamond { FontColor {value} }'] },
  ActivityStartColor: { action: 'port', rules: ['circle { start { BackGroundColor {value} } }'] },
  ActivityEndColor: { action: 'port', rules: ['circle { end { LineColor {value} } }'] },
  ActivityBarColor: { action: 'port', rules: ['activityBar { BackGroundColor {value} }'] },
  ActivityArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  ActivityArrowFontColor: { action: 'port', rules: ['arrow { FontColor {value} }'] },
  ComponentBackgroundColor: { action: 'port', rules: ['component { BackGroundColor {value} }'] },
  ComponentBorderColor: { action: 'port', rules: ['component { LineColor {value} }'] },
  ComponentFontColor: { action: 'port', rules: ['component { FontColor {value} }'] },
  ComponentInterfaceBackgroundColor: { action: 'drop', rules: [] },
  ComponentInterfaceBorderColor: { action: 'drop', rules: [] },
  DatabaseBackgroundColor: { action: 'port', rules: ['database { BackGroundColor {value} }'] },
  DatabaseBorderColor: { action: 'port', rules: ['database { LineColor {value} }'] },
  CloudBackgroundColor: { action: 'port', rules: ['cloud { BackGroundColor {value} }'] },
  CloudBorderColor: { action: 'port', rules: ['cloud { LineColor {value} }'] },
  NodeBackgroundColor: { action: 'port', rules: ['node { BackGroundColor {value} }'] },
  NodeBorderColor: { action: 'port', rules: ['node { LineColor {value} }'] },
  PackageStyle: { action: 'keep', rules: ['skinparam PackageStyle {value}'] },
  StateBackgroundColor: { action: 'port', rules: ['state { BackGroundColor {value} }'] },
  StateBorderColor: { action: 'port', rules: ['state { LineColor {value} }'] },
  StateFontColor: { action: 'port', rules: ['state { FontColor {value} }'] },
  StateStartColor: { action: 'drop', rules: [] },
  StateEndColor: { action: 'drop', rules: [] },
  StateArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  UsecaseActorBackgroundColor: { action: 'drop', rules: [] },
  UsecaseActorBorderColor: { action: 'drop', rules: [] },
  UsecaseBackgroundColor: { action: 'port', rules: ['usecase { BackGroundColor {value} }'] },
  UsecaseBorderColor: { action: 'port', rules: ['usecase { LineColor {value} }'] },
  UsecaseFontColor: { action: 'port', rules: ['usecase { FontColor {value} }'] },
  UsecaseArrowColor: { action: 'port', rules: ['arrow { LineColor {value} }'] },
  NoteBackgroundColor: { action: 'port', rules: ['note { BackGroundColor {value} }'] },
  NoteBorderColor: { action: 'port', rules: ['note { LineColor {value} }'] },
  NoteFontColor: { action: 'port', rules: ['note { FontColor {value} }'] },
  NoteFontSize: { action: 'port', rules: ['note { FontSize {value} }'] },
} satisfies Record<string, SkinparamMapping>;

export function generateStyleSheet(props: StyleProperties): string {
  const kept: string[] = [];
  const rules: string[] = [];
  const emit = (key: keyof typeof SKINPARAM_TO_CSS, value: string | number) => {
    const mapping = SKINPARAM_TO_CSS[key];
    if (mapping.action === 'drop') return;
    const output = mapping.action === 'keep' ? kept : rules;
    for (const rule of mapping.rules) output.push(rule.replace('{value}', () => String(value)));
  };
  const G = props.global;
  const S = props.sequence;
  const C = props.classdiagram;
  const A = props.activity;
  const Comp = props.component;
  const St = props.state;
  const U = props.usecase;
  const N = props.notes;

  // Global (apply broadly)
  emit('shadowing', G.shadowing ? 3 : 0);
  emit('backgroundColor', G.backgroundColor);
  emit('defaultFontName', `"${G.fontName}"`);
  emit('defaultFontSize', G.fontSize);
  emit('defaultFontColor', G.fontColor);
  emit('ArrowColor', G.arrowColor);
  emit('ArrowThickness', G.arrowThickness);
  emit('ArrowFontColor', G.arrowFontColor);
  emit('ArrowFontSize', G.arrowFontSize);
  emit('roundCorner', G.roundCorner);
  emit('padding', G.padding);
  emit('Nodesep', G.nodesep);
  emit('Ranksep', G.ranksep);
  emit('TitleFontColor', G.titleFontColor);
  emit('TitleFontSize', G.titleFontSize);
  if (G.lineType) emit('linetype', G.lineType);

  // Sequence
  emit('SequenceParticipantBackgroundColor', S.participantBg);
  emit('SequenceParticipantBorderColor', S.participantBorder);
  emit('SequenceParticipantFontColor', S.participantFontColor);
  emit('SequenceActorBackgroundColor', S.actorBg);
  emit('SequenceActorBorderColor', S.actorBorder);
  emit('SequenceActorFontColor', S.actorFontColor);
  emit('SequenceArrowColor', S.arrowColor);
  emit('SequenceArrowFontColor', S.arrowFontColor);
  emit('SequenceArrowFontSize', S.arrowFontSize);
  emit('SequenceLifeLineBorderColor', S.lifelineBorder);
  emit('SequenceLifeLineBackgroundColor', S.lifelineBackground);
  emit('SequenceGroupBackgroundColor', S.groupBg);
  emit('SequenceGroupBorderColor', S.groupBorder);
  emit('SequenceGroupHeaderFontColor', S.groupHeaderFontColor);
  emit('SequenceDividerBackgroundColor', S.dividerBg);
  emit('SequenceDividerBorderColor', S.dividerBorder);
  emit('SequenceBoxBackgroundColor', S.boxBg);
  emit('SequenceBoxBorderColor', S.boxBorder);

  // Class
  emit('ClassBackgroundColor', C.classBg);
  emit('ClassBorderColor', C.classBorder);
  emit('ClassFontColor', C.classFontColor);
  emit('ClassHeaderBackgroundColor', C.classHeaderBg);
  emit('ClassAttributeFontSize', C.classAttributeFontSize);
  emit('ClassAttributeFontColor', C.classAttributeFontColor);
  emit('InterfaceBackgroundColor', C.interfaceBg);
  emit('InterfaceBorderColor', C.interfaceBorder);
  emit('ClassArrowColor', C.arrowColor);
  emit('ClassArrowFontColor', C.arrowFontColor);
  emit('ClassStereotypeFontColor', 'automatic');
  emit('StereotypeABackgroundColor', C.stereotypeABg);
  emit('StereotypeCBackgroundColor', C.stereotypeCBg);
  emit('StereotypeEBackgroundColor', C.stereotypeEBg);
  emit('StereotypeIBackgroundColor', C.stereotypeIBg);
  emit('PackageBackgroundColor', C.packageBg);
  emit('PackageBorderColor', C.packageBorder);

  // Activity
  emit('ActivityBackgroundColor', A.bg);
  emit('ActivityBorderColor', A.border);
  emit('ActivityFontColor', A.fontColor);
  emit('ActivityDiamondBackgroundColor', A.diamondBg);
  emit('ActivityDiamondBorderColor', A.diamondBorder);
  emit('ActivityDiamondFontColor', A.diamondFontColor);
  emit('ActivityStartColor', A.startColor);
  emit('ActivityEndColor', A.endColor);
  emit('ActivityBarColor', A.barColor);
  emit('ActivityArrowColor', A.arrowColor);
  emit('ActivityArrowFontColor', A.arrowFontColor);

  // Component
  emit('ComponentBackgroundColor', Comp.componentBg);
  emit('ComponentBorderColor', Comp.componentBorder);
  emit('ComponentFontColor', Comp.componentFontColor);
  emit('DatabaseBackgroundColor', Comp.databaseBg);
  emit('DatabaseBorderColor', Comp.databaseBorder);
  emit('CloudBackgroundColor', Comp.cloudBg);
  emit('CloudBorderColor', Comp.cloudBorder);
  emit('NodeBackgroundColor', Comp.nodeBg);
  emit('NodeBorderColor', Comp.nodeBorder);
  if (Comp.packageStyle) emit('PackageStyle', Comp.packageStyle);

  // State
  emit('StateBackgroundColor', St.stateBg);
  emit('StateBorderColor', St.stateBorder);
  emit('StateFontColor', St.stateFontColor);
  emit('StateArrowColor', St.arrowColor);

  // Use Case
  emit('UsecaseBackgroundColor', U.usecaseBg);
  emit('UsecaseBorderColor', U.usecaseBorder);
  emit('UsecaseFontColor', U.usecaseFontColor);
  emit('UsecaseArrowColor', U.arrowColor);

  // Notes
  emit('NoteBackgroundColor', N.bg);
  emit('NoteBorderColor', N.border);
  emit('NoteFontColor', N.fontColor);
  emit('NoteFontSize', N.fontSize);

  return [
    "' PlantPad generated style: START",
    ...kept,
    '<style>',
    ...rules,
    '</style>',
    "' PlantPad generated style: END",
  ].join('\n');
}

// Legacy-only parser; the visual style editor starts from DEFAULT_PROPERTIES.
export function parseSkinparams(source: string): Partial<StyleProperties> {
  const result: Partial<StyleProperties> = {};
  const get = (key: string): string | undefined => {
    const m = source.match(new RegExp(`skinparam\\s+${key}\\s+([^\\n]+)`, 'i'));
    return m?.[1]?.trim().replace(/^"(.*)"$/, '$1');
  };
  const bg = get('backgroundColor');
  if (bg) result.global = { ...DEFAULT_PROPERTIES.global, backgroundColor: bg };
  return result;
}

export const PREVIEW_TEMPLATES: Record<string, { label: string; source: string }> = {
  sequence: {
    label: 'Sequence',
    source: `@startuml
participant Client
participant "API Server" as api
participant Database

Client -> api: POST /login
activate api
api -> Database: SELECT user WHERE email=?
Database --> api: user row
api --> Client: 200 OK { token }
deactivate api

Client -> api: GET /data
activate api
api --> Client: 200 OK { items }
deactivate api
@enduml`,
  },
  classdiagram: {
    label: 'Class',
    source: `@startuml
abstract class Animal {
  +name: String
  +age: int
  +{abstract} speak(): void
}

class Dog extends Animal {
  +breed: String
  +fetch(): void
  +speak(): void
}

interface Serializable {
  +serialize(): String
}

class Cat extends Animal implements Serializable {
  -indoor: boolean
  +purr(): void
  +speak(): void
  +serialize(): String
}

Animal <|-- Dog
Animal <|-- Cat
Cat ..|> Serializable
@enduml`,
  },
  component: {
    label: 'Component',
    source: `@startuml
package "Frontend" {
  [React App] as ui
  [API Client] as apiclient
}

package "Backend" {
  [FastAPI] as api
  database "SQLite" as db
  [Renderer] as renderer
}

cloud "PlantUML" as plantuml

[Browser] --> ui
ui --> apiclient
apiclient --> api : HTTP
api --> db
api --> renderer
renderer --> plantuml
@enduml`,
  },
  activity: {
    label: 'Activity',
    source: `@startuml
start
:User submits diagram;

if (Source valid?) then (yes)
  :Send to renderer;
  if (Render OK?) then (yes)
    :Return SVG;
    :Display in preview;
  else (error)
    :Show error with line number;
  endif
else (no)
  :Show validation error;
endif

stop
@enduml`,
  },
  state: {
    label: 'State',
    source: `@startuml
[*] --> Idle
Idle --> Loading : fetch()
Loading --> Ready : success
Loading --> Error : failure
Ready --> Idle : reset()
Error --> Idle : retry()
Ready --> [*]
@enduml`,
  },
  usecase: {
    label: 'Use Case',
    source: `@startuml
left to right direction
actor User
actor Admin

rectangle PlantPad {
  User --> (Create diagram)
  User --> (Edit diagram)
  User --> (Export diagram)
  User --> (Apply style)
  Admin --> (Invite user)
  Admin --> (Manage styles)
  (Apply style) .> (Load from server) : extends
}
@enduml`,
  },
};
