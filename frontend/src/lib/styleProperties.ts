export interface StyleProperties {
  global: {
    backgroundColor: string;
    fontName: string;
    fontSize: number;
    shadowing: boolean;
    arrowColor: string;
    arrowThickness: number;
    lineType: 'ortho' | 'polyline' | '';
  };
  sequence: {
    participantBg: string;
    participantBorder: string;
    actorBg: string;
    arrowColor: string;
    lifelineBorder: string;
    dividerBg: string;
  };
  classdiagram: {
    classBg: string;
    classBorder: string;
    classHeaderBg: string;
    interfaceBg: string;
    abstractBg: string;
  };
  notes: {
    noteBg: string;
    noteBorder: string;
  };
}

export const DEFAULT_PROPERTIES: StyleProperties = {
  global: {
    backgroundColor: '#FFFFFF',
    fontName: 'Arial',
    fontSize: 12,
    shadowing: false,
    arrowColor: '#333333',
    arrowThickness: 1,
    lineType: '',
  },
  sequence: {
    participantBg: '#E8F4FF',
    participantBorder: '#5B9BD5',
    actorBg: '#FFF3E0',
    arrowColor: '#333333',
    lifelineBorder: '#AAAAAA',
    dividerBg: '#EEEEEE',
  },
  classdiagram: {
    classBg: '#FFFFF0',
    classBorder: '#888888',
    classHeaderBg: '#E8E8FF',
    interfaceBg: '#F0FFF0',
    abstractBg: '#FFF0F0',
  },
  notes: {
    noteBg: '#FFFFE0',
    noteBorder: '#CCCC88',
  },
};

const FONT_OPTIONS = ['Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'monospace'];
export { FONT_OPTIONS };

export function generateSkinparams(props: StyleProperties): string {
  const lines: string[] = [];
  lines.push(`skinparam shadowing ${props.global.shadowing ? 'true' : 'false'}`);
  lines.push(`skinparam backgroundColor ${props.global.backgroundColor}`);
  lines.push(`skinparam defaultFontName "${props.global.fontName}"`);
  lines.push(`skinparam defaultFontSize ${props.global.fontSize}`);
  lines.push(`skinparam ArrowColor ${props.global.arrowColor}`);
  lines.push(`skinparam ArrowThickness ${props.global.arrowThickness}`);
  if (props.global.lineType) lines.push(`skinparam linetype ${props.global.lineType}`);

  lines.push(`skinparam SequenceParticipantBackgroundColor ${props.sequence.participantBg}`);
  lines.push(`skinparam SequenceParticipantBorderColor ${props.sequence.participantBorder}`);
  lines.push(`skinparam SequenceActorBackgroundColor ${props.sequence.actorBg}`);
  lines.push(`skinparam SequenceArrowColor ${props.sequence.arrowColor}`);
  lines.push(`skinparam SequenceLifeLineBorderColor ${props.sequence.lifelineBorder}`);
  lines.push(`skinparam SequenceDividerBackgroundColor ${props.sequence.dividerBg}`);

  lines.push(`skinparam ClassBackgroundColor ${props.classdiagram.classBg}`);
  lines.push(`skinparam ClassBorderColor ${props.classdiagram.classBorder}`);
  lines.push(`skinparam ClassHeaderBackgroundColor ${props.classdiagram.classHeaderBg}`);
  lines.push(`skinparam InterfaceBackgroundColor ${props.classdiagram.interfaceBg}`);
  lines.push(`skinparam AbstractClassBackgroundColor ${props.classdiagram.abstractBg}`);

  lines.push(`skinparam NoteBackgroundColor ${props.notes.noteBg}`);
  lines.push(`skinparam NoteBorderColor ${props.notes.noteBorder}`);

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
