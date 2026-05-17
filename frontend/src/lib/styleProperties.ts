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

function q(value: string): string {
  return `"${value}"`;
}

/**
 * Modern CSS-style block. PlantUML 1.2025+ deprecated `skinparam padding`
 * (printed a yellow warning right on top of the rendered PNG) and recommends
 * the `<style>` block form documented at https://plantuml.com/style.
 *
 * We migrate the vast majority of color / font / spacing properties to the
 * new syntax and only fall back to skinparam for things that don't have a
 * CSS equivalent yet (linetype, Nodesep, Ranksep, packageStyle).
 */
export function generateStyleBlock(props: StyleProperties): string {
  const G = props.global;
  const S = props.sequence;
  const C = props.classdiagram;
  const A = props.activity;
  const Comp = props.component;
  const St = props.state;
  const U = props.usecase;
  const N = props.notes;

  // Indented child block helper.
  const block = (selector: string, body: string[]): string => {
    const inner = body.filter(Boolean).map(l => '    ' + l).join('\n');
    return `  ${selector} {\n${inner}\n  }`;
  };

  const parts: string[] = [];
  parts.push('<style>');

  // Global / root — picked up by everything that doesn't override.
  parts.push(`  root {`);
  parts.push(`    BackgroundColor ${G.backgroundColor}`);
  parts.push(`    FontName ${G.fontName}`);
  parts.push(`    FontSize ${G.fontSize}`);
  parts.push(`    FontColor ${G.fontColor}`);
  parts.push(`    LineColor ${G.defaultBorderColor}`);
  parts.push(`    RoundCorner ${G.roundCorner}`);
  parts.push(`    Padding ${G.padding}`);
  parts.push(`    Shadowing ${G.shadowing ? '2.0' : '0.0'}`);
  parts.push(`  }`);

  parts.push(block('title', [
    `FontColor ${G.titleFontColor}`,
    `FontSize ${G.titleFontSize}`,
    `FontStyle bold`,
  ]));

  parts.push(block('arrow', [
    `LineColor ${G.arrowColor}`,
    `LineThickness ${G.arrowThickness}`,
    `FontColor ${G.arrowFontColor}`,
    `FontSize ${G.arrowFontSize}`,
  ]));

  // Sequence
  parts.push('  sequenceDiagram {');
  parts.push(block('participant', [
    `BackgroundColor ${S.participantBg}`,
    `LineColor ${S.participantBorder}`,
    `FontColor ${S.participantFontColor}`,
  ]));
  parts.push(block('actor', [
    `BackgroundColor ${S.actorBg}`,
    `LineColor ${S.actorBorder}`,
    `FontColor ${S.actorFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${S.arrowColor}`,
    `FontColor ${S.arrowFontColor}`,
    `FontSize ${S.arrowFontSize}`,
  ]));
  parts.push(block('lifeLine', [
    `LineColor ${S.lifelineBorder}`,
    `BackgroundColor ${S.lifelineBackground}`,
  ]));
  parts.push(block('group', [
    `BackgroundColor ${S.groupBg}`,
    `LineColor ${S.groupBorder}`,
    `FontColor ${S.groupHeaderFontColor}`,
  ]));
  parts.push(block('divider', [
    `BackgroundColor ${S.dividerBg}`,
    `LineColor ${S.dividerBorder}`,
  ]));
  parts.push(block('box', [
    `BackgroundColor ${S.boxBg}`,
    `LineColor ${S.boxBorder}`,
  ]));
  parts.push('  }');

  // Class
  parts.push('  classDiagram {');
  parts.push(block('class', [
    `BackgroundColor ${C.classBg}`,
    `LineColor ${C.classBorder}`,
    `FontColor ${C.classFontColor}`,
    block('header', [`BackgroundColor ${C.classHeaderBg}`]),
    block('attribute', [
      `FontColor ${C.classAttributeFontColor}`,
      `FontSize ${C.classAttributeFontSize}`,
    ]),
  ]));
  parts.push(block('interface', [
    `BackgroundColor ${C.interfaceBg}`,
    `LineColor ${C.interfaceBorder}`,
  ]));
  parts.push(block('abstract', [
    `BackgroundColor ${C.abstractBg}`,
    `LineColor ${C.abstractBorder}`,
  ]));
  parts.push(block('enum', [
    `BackgroundColor ${C.enumBg}`,
    `LineColor ${C.enumBorder}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${C.arrowColor}`,
    `FontColor ${C.arrowFontColor}`,
  ]));
  parts.push(block('package', [
    `BackgroundColor ${C.packageBg}`,
    `LineColor ${C.packageBorder}`,
  ]));
  parts.push('  }');

  // Activity
  parts.push('  activityDiagram {');
  parts.push(block('activity', [
    `BackgroundColor ${A.bg}`,
    `LineColor ${A.border}`,
    `FontColor ${A.fontColor}`,
  ]));
  parts.push(block('diamond', [
    `BackgroundColor ${A.diamondBg}`,
    `LineColor ${A.diamondBorder}`,
    `FontColor ${A.diamondFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${A.arrowColor}`,
    `FontColor ${A.arrowFontColor}`,
  ]));
  parts.push(block('circle', [
    `BackgroundColor ${A.startColor}`,
  ]));
  parts.push('  }');

  // Component
  parts.push('  componentDiagram {');
  parts.push(block('component', [
    `BackgroundColor ${Comp.componentBg}`,
    `LineColor ${Comp.componentBorder}`,
    `FontColor ${Comp.componentFontColor}`,
  ]));
  parts.push(block('interface', [
    `BackgroundColor ${Comp.interfaceBg}`,
    `LineColor ${Comp.interfaceBorder}`,
  ]));
  parts.push(block('database', [
    `BackgroundColor ${Comp.databaseBg}`,
    `LineColor ${Comp.databaseBorder}`,
  ]));
  parts.push(block('cloud', [
    `BackgroundColor ${Comp.cloudBg}`,
    `LineColor ${Comp.cloudBorder}`,
  ]));
  parts.push(block('node', [
    `BackgroundColor ${Comp.nodeBg}`,
    `LineColor ${Comp.nodeBorder}`,
  ]));
  parts.push('  }');

  // State
  parts.push('  stateDiagram {');
  parts.push(block('state', [
    `BackgroundColor ${St.stateBg}`,
    `LineColor ${St.stateBorder}`,
    `FontColor ${St.stateFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${St.arrowColor}`,
  ]));
  parts.push('  }');

  // Use case
  parts.push('  useCaseDiagram {');
  parts.push(block('actor', [
    `BackgroundColor ${U.actorBg}`,
    `LineColor ${U.actorBorder}`,
  ]));
  parts.push(block('usecase', [
    `BackgroundColor ${U.usecaseBg}`,
    `LineColor ${U.usecaseBorder}`,
    `FontColor ${U.usecaseFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${U.arrowColor}`,
  ]));
  parts.push('  }');

  // Notes (applies wherever notes appear)
  parts.push(block('note', [
    `BackgroundColor ${N.bg}`,
    `LineColor ${N.border}`,
    `FontColor ${N.fontColor}`,
    `FontSize ${N.fontSize}`,
  ]));

  parts.push('</style>');

  // A handful of properties don't have CSS equivalents yet; keep them as
  // skinparam after the style block.
  const fallback: string[] = [];
  if (G.lineType) fallback.push(`skinparam linetype ${G.lineType}`);
  fallback.push(`skinparam Nodesep ${G.nodesep}`);
  fallback.push(`skinparam Ranksep ${G.ranksep}`);
  fallback.push(`skinparam defaultFontName ${q(G.fontName)}`);  // some renderers still honor this
  if (Comp.packageStyle) fallback.push(`skinparam PackageStyle ${Comp.packageStyle}`);

  return parts.join('\n') + '\n' + fallback.join('\n');
}

export function generateSkinparams(props: StyleProperties): string {
  const lines: string[] = [];
  const G = props.global;
  const S = props.sequence;
  const C = props.classdiagram;
  const A = props.activity;
  const Comp = props.component;
  const St = props.state;
  const U = props.usecase;
  const N = props.notes;

  // Global (apply broadly)
  lines.push(`skinparam shadowing ${G.shadowing ? 'true' : 'false'}`);
  lines.push(`skinparam backgroundColor ${G.backgroundColor}`);
  lines.push(`skinparam defaultFontName ${q(G.fontName)}`);
  lines.push(`skinparam defaultFontSize ${G.fontSize}`);
  lines.push(`skinparam defaultFontColor ${G.fontColor}`);
  lines.push(`skinparam ArrowColor ${G.arrowColor}`);
  lines.push(`skinparam ArrowThickness ${G.arrowThickness}`);
  lines.push(`skinparam ArrowFontColor ${G.arrowFontColor}`);
  lines.push(`skinparam ArrowFontSize ${G.arrowFontSize}`);
  lines.push(`skinparam roundCorner ${G.roundCorner}`);
  lines.push(`skinparam padding ${G.padding}`);
  lines.push(`skinparam Nodesep ${G.nodesep}`);
  lines.push(`skinparam Ranksep ${G.ranksep}`);
  lines.push(`skinparam DefaultBorderColor ${G.defaultBorderColor}`);
  lines.push(`skinparam TitleFontColor ${G.titleFontColor}`);
  lines.push(`skinparam TitleFontSize ${G.titleFontSize}`);
  if (G.lineType) lines.push(`skinparam linetype ${G.lineType}`);

  // Sequence
  lines.push(`skinparam SequenceParticipantBackgroundColor ${S.participantBg}`);
  lines.push(`skinparam SequenceParticipantBorderColor ${S.participantBorder}`);
  lines.push(`skinparam SequenceParticipantFontColor ${S.participantFontColor}`);
  lines.push(`skinparam SequenceActorBackgroundColor ${S.actorBg}`);
  lines.push(`skinparam SequenceActorBorderColor ${S.actorBorder}`);
  lines.push(`skinparam SequenceActorFontColor ${S.actorFontColor}`);
  lines.push(`skinparam SequenceArrowColor ${S.arrowColor}`);
  lines.push(`skinparam SequenceArrowFontColor ${S.arrowFontColor}`);
  lines.push(`skinparam SequenceArrowFontSize ${S.arrowFontSize}`);
  lines.push(`skinparam SequenceLifeLineBorderColor ${S.lifelineBorder}`);
  lines.push(`skinparam SequenceLifeLineBackgroundColor ${S.lifelineBackground}`);
  lines.push(`skinparam SequenceGroupBackgroundColor ${S.groupBg}`);
  lines.push(`skinparam SequenceGroupBorderColor ${S.groupBorder}`);
  lines.push(`skinparam SequenceGroupHeaderFontColor ${S.groupHeaderFontColor}`);
  lines.push(`skinparam SequenceDividerBackgroundColor ${S.dividerBg}`);
  lines.push(`skinparam SequenceDividerBorderColor ${S.dividerBorder}`);
  lines.push(`skinparam SequenceBoxBackgroundColor ${S.boxBg}`);
  lines.push(`skinparam SequenceBoxBorderColor ${S.boxBorder}`);

  // Class
  lines.push(`skinparam ClassBackgroundColor ${C.classBg}`);
  lines.push(`skinparam ClassBorderColor ${C.classBorder}`);
  lines.push(`skinparam ClassFontColor ${C.classFontColor}`);
  lines.push(`skinparam ClassHeaderBackgroundColor ${C.classHeaderBg}`);
  lines.push(`skinparam ClassAttributeFontSize ${C.classAttributeFontSize}`);
  lines.push(`skinparam ClassAttributeFontColor ${C.classAttributeFontColor}`);
  lines.push(`skinparam InterfaceBackgroundColor ${C.interfaceBg}`);
  lines.push(`skinparam InterfaceBorderColor ${C.interfaceBorder}`);
  lines.push(`skinparam AbstractClassBackgroundColor ${C.abstractBg}`);
  lines.push(`skinparam AbstractClassBorderColor ${C.abstractBorder}`);
  lines.push(`skinparam EnumBackgroundColor ${C.enumBg}`);
  lines.push(`skinparam EnumBorderColor ${C.enumBorder}`);
  lines.push(`skinparam ClassArrowColor ${C.arrowColor}`);
  lines.push(`skinparam ClassArrowFontColor ${C.arrowFontColor}`);
  lines.push(`skinparam ClassStereotypeFontColor automatic`);
  lines.push(`skinparam StereotypeABackgroundColor ${C.stereotypeABg}`);
  lines.push(`skinparam StereotypeCBackgroundColor ${C.stereotypeCBg}`);
  lines.push(`skinparam StereotypeEBackgroundColor ${C.stereotypeEBg}`);
  lines.push(`skinparam StereotypeIBackgroundColor ${C.stereotypeIBg}`);
  lines.push(`skinparam PackageBackgroundColor ${C.packageBg}`);
  lines.push(`skinparam PackageBorderColor ${C.packageBorder}`);

  // Activity
  lines.push(`skinparam ActivityBackgroundColor ${A.bg}`);
  lines.push(`skinparam ActivityBorderColor ${A.border}`);
  lines.push(`skinparam ActivityFontColor ${A.fontColor}`);
  lines.push(`skinparam ActivityDiamondBackgroundColor ${A.diamondBg}`);
  lines.push(`skinparam ActivityDiamondBorderColor ${A.diamondBorder}`);
  lines.push(`skinparam ActivityDiamondFontColor ${A.diamondFontColor}`);
  lines.push(`skinparam ActivityStartColor ${A.startColor}`);
  lines.push(`skinparam ActivityEndColor ${A.endColor}`);
  lines.push(`skinparam ActivityBarColor ${A.barColor}`);
  lines.push(`skinparam ActivityArrowColor ${A.arrowColor}`);
  lines.push(`skinparam ActivityArrowFontColor ${A.arrowFontColor}`);

  // Component
  lines.push(`skinparam ComponentBackgroundColor ${Comp.componentBg}`);
  lines.push(`skinparam ComponentBorderColor ${Comp.componentBorder}`);
  lines.push(`skinparam ComponentFontColor ${Comp.componentFontColor}`);
  lines.push(`skinparam ComponentInterfaceBackgroundColor ${Comp.interfaceBg}`);
  lines.push(`skinparam ComponentInterfaceBorderColor ${Comp.interfaceBorder}`);
  lines.push(`skinparam DatabaseBackgroundColor ${Comp.databaseBg}`);
  lines.push(`skinparam DatabaseBorderColor ${Comp.databaseBorder}`);
  lines.push(`skinparam CloudBackgroundColor ${Comp.cloudBg}`);
  lines.push(`skinparam CloudBorderColor ${Comp.cloudBorder}`);
  lines.push(`skinparam NodeBackgroundColor ${Comp.nodeBg}`);
  lines.push(`skinparam NodeBorderColor ${Comp.nodeBorder}`);
  if (Comp.packageStyle) lines.push(`skinparam PackageStyle ${Comp.packageStyle}`);

  // State
  lines.push(`skinparam StateBackgroundColor ${St.stateBg}`);
  lines.push(`skinparam StateBorderColor ${St.stateBorder}`);
  lines.push(`skinparam StateFontColor ${St.stateFontColor}`);
  lines.push(`skinparam StateStartColor ${St.startColor}`);
  lines.push(`skinparam StateEndColor ${St.endColor}`);
  lines.push(`skinparam StateArrowColor ${St.arrowColor}`);

  // Use Case
  lines.push(`skinparam UsecaseActorBackgroundColor ${U.actorBg}`);
  lines.push(`skinparam UsecaseActorBorderColor ${U.actorBorder}`);
  lines.push(`skinparam UsecaseBackgroundColor ${U.usecaseBg}`);
  lines.push(`skinparam UsecaseBorderColor ${U.usecaseBorder}`);
  lines.push(`skinparam UsecaseFontColor ${U.usecaseFontColor}`);
  lines.push(`skinparam UsecaseArrowColor ${U.arrowColor}`);

  // Notes
  lines.push(`skinparam NoteBackgroundColor ${N.bg}`);
  lines.push(`skinparam NoteBorderColor ${N.border}`);
  lines.push(`skinparam NoteFontColor ${N.fontColor}`);
  lines.push(`skinparam NoteFontSize ${N.fontSize}`);

  // Gantt — derived from global properties so the global style affects gantt
  // diagrams too. PlantUML's gantt supports a limited skinparam set; we cover
  // task bar, border, font, and progress bar.
  lines.push(`skinparam TaskBackgroundColor ${C.classBg}`);
  lines.push(`skinparam TaskBorderColor ${C.classBorder}`);
  lines.push(`skinparam TaskFontName ${q(G.fontName)}`);
  lines.push(`skinparam TaskFontSize ${G.fontSize}`);
  lines.push(`skinparam TaskFontColor ${G.fontColor}`);
  lines.push(`skinparam TaskBarColor ${G.arrowColor}`);
  lines.push(`skinparam ProgressBarColor ${G.arrowColor}`);
  lines.push(`skinparam ProgressBarBackgroundColor ${G.backgroundColor}`);
  lines.push(`skinparam ProgressBarBorderColor ${G.defaultBorderColor}`);

  return lines.join('\n');
}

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
