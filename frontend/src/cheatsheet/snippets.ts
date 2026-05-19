/**
 * The cheatsheet's snippet bank. Each entry has:
 *   - title:        short label shown in the panel
 *   - description:  one-line tooltip / expander text
 *   - code:         the raw text we paste into the editor
 *   - diagramType:  used by the panel to group + auto-highlight relevant
 *                   sections when the current source already declares
 *                   that type. 'any' = always visible.
 *   - kind:         'skeleton' = full @startuml…@enduml file you'd open
 *                   a new tab with. 'construct' = a small piece to paste
 *                   inside an existing diagram. 'stdlib' = brings its own
 *                   `!include <…>` along.
 *
 * Adding snippets: keep the `code` string ASCII-clean (no smart quotes!
 * the unicode normaliser would rewrite them at render but it's nicer to
 * keep the bank straightforward).
 */
export type DiagramKind =
  | 'sequence' | 'component' | 'class' | 'state' | 'activity'
  | 'usecase' | 'gantt' | 'mindmap' | 'erd' | 'wbs'
  | 'json' | 'yaml' | 'mermaid' | 'c4'
  | 'azure' | 'aws' | 'gcp' | 'k8s'
  | 'deployment' | 'timing' | 'salt' | 'network'
  | 'meta' | 'theme' | 'any';

export interface Snippet {
  id: string;
  title: string;
  description?: string;
  code: string;
  diagramType: DiagramKind;
  kind: 'skeleton' | 'construct' | 'stdlib';
  /** Optional sub-group label inside the diagram group. When two or more
   *  snippets in the same group share a subGroup, the panel collapses them
   *  under an expandable sub-header — eg. "Participants" expands to
   *  actor / participant / boundary / control / entity / database / queue
   *  / collections, each with its own description. */
  subGroup?: string;
}

export interface SnippetGroup {
  key: DiagramKind;
  label: string;
  hint?: string;
}

export const SNIPPET_GROUPS: SnippetGroup[] = [
  { key: 'sequence',   label: 'Sequence',         hint: 'Messages between actors over time' },
  { key: 'component',  label: 'Component',        hint: 'Boxes, packages, ports, hidden layout arrows' },
  { key: 'class',      label: 'Class',            hint: 'Classes, fields/methods, inheritance, composition' },
  { key: 'state',      label: 'State',            hint: 'States, transitions, fork/join, history' },
  { key: 'activity',   label: 'Activity',         hint: 'New-style activity (start/stop, if/then/else)' },
  { key: 'usecase',    label: 'Use case',         hint: 'Actors, use cases, include/extend' },
  { key: 'deployment', label: 'Deployment',       hint: 'Node + artifact + execution environment' },
  { key: 'timing',     label: 'Timing',           hint: 'Robust/concise/binary timing signals' },
  { key: 'gantt',      label: 'Gantt',            hint: 'Tasks with start/duration, deps, milestones' },
  { key: 'mindmap',    label: 'Mindmap / WBS',    hint: 'Hierarchical bullet trees' },
  { key: 'erd',        label: 'ER (entity)',      hint: 'Entities + cardinality relations' },
  { key: 'salt',       label: 'Salt (UI mock)',   hint: 'Lo-fi UI wireframes with widgets' },
  { key: 'network',    label: 'Network (nwdiag)', hint: 'Network segments + nodes' },
  { key: 'json',       label: 'JSON / YAML',      hint: 'Render a JSON or YAML object as a tree' },
  { key: 'c4',         label: 'C4 model',         hint: '<c4/C4_Container> macros for Person / System / Rel' },
  { key: 'azure',      label: 'Azure (stdlib)',   hint: '<azure/…> entity icons' },
  { key: 'aws',        label: 'AWS (stdlib)',     hint: '<awslib/…> entity icons' },
  { key: 'gcp',        label: 'GCP (stdlib)',     hint: '<gcp/…> Google Cloud icons' },
  { key: 'k8s',        label: 'Kubernetes',       hint: '<kubernetes/…> sprites' },
  { key: 'mermaid',    label: 'Mermaid',          hint: 'Native Mermaid v11 diagrams (no @startuml)' },
  { key: 'theme',      label: 'Themes & style',   hint: 'Built-in themes + modern <style> blocks' },
  { key: 'meta',       label: 'Meta',             hint: 'Title, header/footer, hidden arrows, sprites' },
];

const seq: Snippet[] = [
  {
    id: 'seq-skeleton',
    title: 'Skeleton',
    description: 'Empty sequence diagram with two participants.',
    diagramType: 'sequence', kind: 'skeleton',
    code: `@startuml
actor User
participant "Web App" as App
database DB

User -> App: request
App -> DB: query
DB --> App: rows
App --> User: response
@enduml
`,
  },
  // Participants — one snippet per type, expandable as a sub-group.
  {
    id: 'seq-p-actor', title: 'actor',
    description: 'Human user. Stick figure icon.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `actor User
`,
  },
  {
    id: 'seq-p-participant', title: 'participant',
    description: 'Generic process or service. Default rectangle.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `participant App
`,
  },
  {
    id: 'seq-p-boundary', title: 'boundary',
    description: 'UI boundary — system\'s edge. Used in MVC / Robustness diagrams.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `boundary Web
`,
  },
  {
    id: 'seq-p-control', title: 'control',
    description: 'Controller / coordinator. Circle with arrow.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `control Controller
`,
  },
  {
    id: 'seq-p-entity', title: 'entity',
    description: 'Domain entity / business object. Underlined circle.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `entity Repository
`,
  },
  {
    id: 'seq-p-database', title: 'database',
    description: 'Storage. Cylinder icon.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `database DB
`,
  },
  {
    id: 'seq-p-collections', title: 'collections',
    description: 'Stacked rectangles — represents a set / cache / queue group.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `collections Cache
`,
  },
  {
    id: 'seq-p-queue', title: 'queue',
    description: 'Message queue. Open cylinder icon.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Participants',
    code: `queue MQ
`,
  },

  // Message kinds — one per arrow style, each expandable.
  {
    id: 'seq-m-sync', title: 'Sync message  (-&gt;)',
    description: 'Solid line, solid arrowhead. Caller blocks until callee returns.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `A -> B : sync message
`,
  },
  {
    id: 'seq-m-async', title: 'Async message  (-&gt;&gt;)',
    description: 'Open arrowhead. Caller continues without waiting.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `A ->> B : async message
`,
  },
  {
    id: 'seq-m-return', title: 'Return  (--&gt;)',
    description: 'Dashed line. Conventionally drawn for replies.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `B --> A : return value
`,
  },
  {
    id: 'seq-m-found', title: 'Found message  (-&gt;o)',
    description: 'Origin unknown — shown as a filled dot on the caller side.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `A ->o B : found message
`,
  },
  {
    id: 'seq-m-lost', title: 'Lost message  (o&lt;-)',
    description: 'Destination unknown — filled dot on the callee side.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `A o-> B : lost message
`,
  },
  {
    id: 'seq-m-self', title: 'Self-call',
    description: 'Loop back to the same lifeline — used for internal method calls.',
    diagramType: 'sequence', kind: 'construct', subGroup: 'Message kinds',
    code: `A -> A : self-call
`,
  },
  {
    id: 'seq-alt',
    title: 'alt / else',
    description: 'Branching with an alternative path.',
    diagramType: 'sequence', kind: 'construct',
    code: `alt success path
  A -> B: ok
else failure
  A -> B: retry
end
`,
  },
  {
    id: 'seq-opt',
    title: 'opt',
    description: 'Optional block (no else).',
    diagramType: 'sequence', kind: 'construct',
    code: `opt only when cache miss
  App -> DB: query
end
`,
  },
  {
    id: 'seq-loop',
    title: 'loop',
    description: 'Repeating section.',
    diagramType: 'sequence', kind: 'construct',
    code: `loop for each item
  App -> DB: insert(item)
end
`,
  },
  {
    id: 'seq-activate',
    title: 'activate / deactivate',
    description: 'Show a lifeline activation bar.',
    diagramType: 'sequence', kind: 'construct',
    code: `A -> B: call
activate B
B -> B: work
B --> A: result
deactivate B
`,
  },
  {
    id: 'seq-autonumber',
    title: 'autonumber',
    description: 'Number every message automatically.',
    diagramType: 'sequence', kind: 'construct',
    code: `autonumber
A -> B: first
A -> B: second
`,
  },
  {
    id: 'seq-group',
    title: 'group / ref',
    description: 'Label a chunk of interactions; or reference another diagram.',
    diagramType: 'sequence', kind: 'construct',
    code: `group Authentication
  User -> App: POST /login
  App --> User: 200 OK
end

ref over App, DB: see Login Detail
`,
  },
  {
    id: 'seq-note',
    title: 'note over',
    description: 'Annotate a lifeline or span.',
    diagramType: 'sequence', kind: 'construct',
    code: `note over App
  This block handles
  every request.
end note
`,
  },
  {
    id: 'seq-divider',
    title: 'divider',
    description: 'Horizontal section header inside the diagram.',
    diagramType: 'sequence', kind: 'construct',
    code: `== Phase 1: setup ==
A -> B: init
== Phase 2: work ==
A -> B: do stuff
`,
  },
];

const component: Snippet[] = [
  {
    id: 'cmp-skeleton',
    title: 'Skeleton',
    description: 'Minimal component diagram.',
    diagramType: 'component', kind: 'skeleton',
    code: `@startuml
skinparam linetype ortho

component "Web App" as Web
component "API"     as API
database  "Postgres" as DB

Web --> API
API --> DB
@enduml
`,
  },
  {
    id: 'cmp-component',
    title: 'Component',
    diagramType: 'component', kind: 'construct',
    code: `component "Service Name" as Svc
`,
  },
  {
    id: 'cmp-package',
    title: 'package',
    description: 'Group components inside a package.',
    diagramType: 'component', kind: 'construct',
    code: `package "Backend services" {
  component API
  component Worker
  database  DB
}
`,
  },
  {
    id: 'cmp-interface',
    title: 'interface + port',
    description: 'Lollipop interface declaration.',
    diagramType: 'component', kind: 'construct',
    code: `interface "REST" as IRest
[Web] - IRest
IRest -- [API]
`,
  },
  {
    id: 'cmp-hidden',
    title: 'Hidden arrow (layout hint)',
    description: 'Force one component to be placed beside another without drawing a line.',
    diagramType: 'component', kind: 'construct',
    code: `A -[hidden]right- B
`,
  },
  {
    id: 'cmp-stereotype',
    title: 'Stereotype',
    diagramType: 'component', kind: 'construct',
    code: `component "Cache" as Cache <<redis>>
`,
  },
  {
    id: 'cmp-database',
    title: 'database / queue / cloud',
    description: 'Specialised container shapes.',
    diagramType: 'component', kind: 'construct',
    code: `database "Primary" as Primary
queue    "Tasks"   as Q
cloud    "CDN"     as CDN
`,
  },
];

const cls: Snippet[] = [
  {
    id: 'class-skeleton',
    title: 'Skeleton',
    diagramType: 'class', kind: 'skeleton',
    code: `@startuml
class User {
  +id: int
  +email: string
  --
  +login(): bool
}

class Order {
  +id: int
  +total: decimal
}

User "1" --> "*" Order
@enduml
`,
  },
  {
    id: 'class-fields',
    title: 'Class with members',
    diagramType: 'class', kind: 'construct',
    code: `class ClassName {
  -privateField: int
  +publicField: string
  #protectedField: bool
  ~packageField: void
  --
  +method(): ReturnType
  -helper(): void
}
`,
  },
  {
    id: 'class-rel-inherit',
    title: 'Inheritance',
    diagramType: 'class', kind: 'construct',
    code: `Subclass --|> Superclass
`,
  },
  {
    id: 'class-rel-impl',
    title: 'Interface implementation',
    diagramType: 'class', kind: 'construct',
    code: `Concrete ..|> IInterface
`,
  },
  {
    id: 'class-rel-comp',
    title: 'Composition (filled diamond)',
    description: 'Whole owns its parts.',
    diagramType: 'class', kind: 'construct',
    code: `Whole *-- Part
`,
  },
  {
    id: 'class-rel-agg',
    title: 'Aggregation (hollow diamond)',
    description: 'Whole has parts that can live independently.',
    diagramType: 'class', kind: 'construct',
    code: `Whole o-- Part
`,
  },
  {
    id: 'class-rel-dep',
    title: 'Dependency',
    diagramType: 'class', kind: 'construct',
    code: `Client ..> Service
`,
  },
  {
    id: 'class-multiplicity',
    title: 'Multiplicity labels',
    diagramType: 'class', kind: 'construct',
    code: `User "1" --> "0..*" Order : places
`,
  },
  {
    id: 'class-enum',
    title: 'enum',
    diagramType: 'class', kind: 'construct',
    code: `enum Status {
  ACTIVE
  PAUSED
  ARCHIVED
}
`,
  },
  {
    id: 'class-interface',
    title: 'interface',
    diagramType: 'class', kind: 'construct',
    code: `interface Repository<T> {
  +find(id): T
  +save(t: T): void
}
`,
  },
];

const state: Snippet[] = [
  {
    id: 'state-skeleton',
    title: 'Skeleton',
    diagramType: 'state', kind: 'skeleton',
    code: `@startuml
[*] --> Idle
Idle --> Running : start
Running --> Done : finish
Running --> Idle  : cancel
Done --> [*]
@enduml
`,
  },
  {
    id: 'state-choice',
    title: 'Choice (decision)',
    diagramType: 'state', kind: 'construct',
    code: `state "Decision" as D <<choice>>
A --> D
D --> Yes : [ok]
D --> No  : [fail]
`,
  },
  {
    id: 'state-fork',
    title: 'Fork / join',
    diagramType: 'state', kind: 'construct',
    code: `state Fork <<fork>>
state Join <<join>>
A --> Fork
Fork --> B
Fork --> C
B --> Join
C --> Join
Join --> D
`,
  },
  {
    id: 'state-history',
    title: 'History state',
    diagramType: 'state', kind: 'construct',
    code: `state Composite {
  state History <<history>>
  [*] --> S1
  S1 --> S2
}
External --> History
`,
  },
  {
    id: 'state-nested',
    title: 'Nested states',
    diagramType: 'state', kind: 'construct',
    code: `state Composite {
  [*] --> Inner1
  Inner1 --> Inner2
  Inner2 --> [*]
}
`,
  },
  {
    id: 'state-region',
    title: 'Parallel regions',
    diagramType: 'state', kind: 'construct',
    code: `state Composite {
  state A {
    [*] --> a1
    a1 --> a2
  }
  --
  state B {
    [*] --> b1
    b1 --> b2
  }
}
`,
  },
];

const activity: Snippet[] = [
  {
    id: 'act-skeleton',
    title: 'Skeleton (beta)',
    description: 'PlantUML\'s new-style activity (preferred).',
    diagramType: 'activity', kind: 'skeleton',
    code: `@startuml
start
:Receive request;
if (cached?) then (yes)
  :Return cached;
else (no)
  :Fetch from DB;
  :Cache it;
  :Return fresh;
endif
stop
@enduml
`,
  },
  {
    id: 'act-while',
    title: 'while loop',
    diagramType: 'activity', kind: 'construct',
    code: `while (more items?) is (yes)
  :Process item;
endwhile (no)
`,
  },
  {
    id: 'act-repeat',
    title: 'repeat / until',
    diagramType: 'activity', kind: 'construct',
    code: `repeat
  :Try once;
repeat while (failed?) is (yes) not (no)
`,
  },
  {
    id: 'act-fork',
    title: 'Parallel branches',
    diagramType: 'activity', kind: 'construct',
    code: `fork
  :Branch A;
fork again
  :Branch B;
end fork
`,
  },
  {
    id: 'act-swimlane',
    title: 'Swimlanes',
    diagramType: 'activity', kind: 'construct',
    code: `|Client|
:Send request;
|Server|
:Handle request;
:Respond;
|Client|
:Render response;
`,
  },
];

const usecase: Snippet[] = [
  {
    id: 'uc-skeleton',
    title: 'Skeleton',
    diagramType: 'usecase', kind: 'skeleton',
    code: `@startuml
left to right direction
actor User
actor Admin

rectangle "Shop" {
  usecase "Browse"   as UC1
  usecase "Buy"      as UC2
  usecase "Refund"   as UC3
}

User --> UC1
User --> UC2
Admin --> UC3
@enduml
`,
  },
  {
    id: 'uc-include-extend',
    title: 'include / extend',
    diagramType: 'usecase', kind: 'construct',
    code: `(Buy) ..> (Pay)   : <<include>>
(Buy) <.. (Discount) : <<extend>>
`,
  },
];

const gantt: Snippet[] = [
  {
    id: 'gantt-skeleton',
    title: 'Skeleton',
    diagramType: 'gantt', kind: 'skeleton',
    code: `@startgantt
project starts 2026-01-06
[Design] lasts 5 days
[Build]  lasts 10 days
[Build] starts at [Design]'s end
[Test]   lasts 4 days
[Test]  starts at [Build]'s end
[Ship]   happens at [Test]'s end
@endgantt
`,
  },
  {
    id: 'gantt-deps',
    title: 'Dependencies + colour',
    diagramType: 'gantt', kind: 'construct',
    code: `[Spec]   lasts 3 days and is colored in LightBlue
[Build]  lasts 7 days and starts at [Spec]'s end
[Review] lasts 2 days and starts at [Build]'s end
`,
  },
  {
    id: 'gantt-milestone',
    title: 'Milestone + deadline',
    diagramType: 'gantt', kind: 'construct',
    code: `[Release] happens at 2026-03-01
2026-04-01 is colored in #ff6b6b
`,
  },
];

const mindmap: Snippet[] = [
  {
    id: 'mm-skeleton',
    title: 'Skeleton',
    diagramType: 'mindmap', kind: 'skeleton',
    code: `@startmindmap
* PlantPad
** Editor
*** CodeMirror
*** Visual mode
** Diagrams
*** PlantUML
*** Mermaid
** Collab
@endmindmap
`,
  },
  {
    id: 'wbs-skeleton',
    title: 'WBS skeleton',
    diagramType: 'mindmap', kind: 'skeleton',
    code: `@startwbs
* Project
** Phase 1
*** Task A
*** Task B
** Phase 2
*** Task C
@endwbs
`,
  },
];

const erd: Snippet[] = [
  {
    id: 'erd-skeleton',
    title: 'Skeleton',
    diagramType: 'erd', kind: 'skeleton',
    code: `@startuml
entity User {
  *id : int
  --
  email : varchar
  name  : varchar
}

entity Order {
  *id : int
  --
  user_id : int
  total   : decimal
}

User ||--o{ Order : places
@enduml
`,
  },
  {
    id: 'erd-one-one', title: 'one ↔ one  (||--||)',
    description: 'Both sides exactly one. Filled bar at each end.',
    diagramType: 'erd', kind: 'construct', subGroup: 'Cardinality',
    code: `A ||--|| B : one-to-one
`,
  },
  {
    id: 'erd-one-zeromany', title: 'one ↔ zero-or-many  (||--o{)',
    description: 'One A has zero-or-more Bs. Most common DB relation.',
    diagramType: 'erd', kind: 'construct', subGroup: 'Cardinality',
    code: `A ||--o{ B : one-to-many
`,
  },
  {
    id: 'erd-one-onemany', title: 'one ↔ one-or-many  (||--|{)',
    description: 'One A has at least one B (required).',
    diagramType: 'erd', kind: 'construct', subGroup: 'Cardinality',
    code: `A ||--|{ B : one-to-many (required)
`,
  },
  {
    id: 'erd-many-many', title: 'many ↔ many  (}o--o{)',
    description: 'Both sides zero-or-more — usually needs a join table.',
    diagramType: 'erd', kind: 'construct', subGroup: 'Cardinality',
    code: `A }o--o{ B : many-to-many
`,
  },
];

const json: Snippet[] = [
  {
    id: 'json-skeleton',
    title: 'JSON skeleton',
    diagramType: 'json', kind: 'skeleton',
    code: `@startjson
{
  "user": {
    "id": 42,
    "email": "alice@example.com",
    "roles": ["admin", "billing"]
  }
}
@endjson
`,
  },
  {
    id: 'yaml-skeleton',
    title: 'YAML skeleton',
    diagramType: 'json', kind: 'skeleton',
    code: `@startyaml
user:
  id: 42
  email: alice@example.com
  roles:
    - admin
    - billing
@endyaml
`,
  },
];

const c4: Snippet[] = [
  {
    id: 'c4-context',
    title: 'C4 Context skeleton',
    description: 'System landscape with Person + Systems + Rel.',
    diagramType: 'c4', kind: 'stdlib',
    code: `@startuml
!include <c4/C4_Container.puml>

Person(user, "End user", "Uses the product")
System(app, "Web App", "Customer-facing application")
System_Ext(stripe, "Stripe", "Payment processing")

Rel(user, app, "Uses", "HTTPS")
Rel(app, stripe, "Charges via", "REST")
@enduml
`,
  },
  {
    id: 'c4-container',
    title: 'C4 Container skeleton',
    diagramType: 'c4', kind: 'stdlib',
    code: `@startuml
!include <c4/C4_Container.puml>

Person(user, "Customer")
System_Boundary(c1, "Shop") {
  Container(web, "Web App", "React", "Serves the UI")
  Container(api, "API",     "FastAPI", "Business logic")
  ContainerDb(db, "DB",     "Postgres", "User + orders")
}

Rel(user, web, "Uses", "HTTPS")
Rel(web, api, "Calls", "JSON/HTTPS")
Rel(api, db,  "Reads / writes")
@enduml
`,
  },
  {
    id: 'c4-component',
    title: 'C4 Component skeleton',
    diagramType: 'c4', kind: 'stdlib',
    code: `@startuml
!include <c4/C4_Component.puml>

Container_Boundary(api, "API") {
  Component(ctrl,  "Controller", "FastAPI router")
  Component(svc,   "Service",    "Business rules")
  Component(repo,  "Repository", "DB access")
}

Rel(ctrl, svc, "Calls")
Rel(svc, repo, "Reads / writes via")
@enduml
`,
  },
  {
    id: 'c4-rel',
    title: 'Rel with direction',
    description: 'Rel_R / Rel_L / Rel_U / Rel_D to force layout direction.',
    diagramType: 'c4', kind: 'construct',
    code: `Rel_R(a, b, "calls")
Rel_D(b, c, "queries")
Rel_L(d, a, "publishes to")
`,
  },
];

const azure: Snippet[] = [
  {
    id: 'azure-skeleton',
    title: 'Azure cloud skeleton',
    diagramType: 'azure', kind: 'stdlib',
    code: `@startuml
!include <azure/AzureCommon.puml>
!include <azure/Compute/AzureAppService.puml>
!include <azure/Databases/AzureSqlDatabase.puml>
!include <azure/Storage/AzureBlobStorage.puml>

AzureAppService(web, "Web App", "App Service")
AzureSqlDatabase(db, "Primary DB", "SQL Database")
AzureBlobStorage(blob, "Assets", "Blob Storage")

web --> db
web --> blob
@enduml
`,
  },
  {
    id: 'azure-appservice',
    title: 'App Service',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Compute/AzureAppService.puml>
AzureAppService(svc, "Service", "App Service")
`,
  },
  {
    id: 'azure-sql',
    title: 'SQL Database',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Databases/AzureSqlDatabase.puml>
AzureSqlDatabase(db, "Database", "Azure SQL")
`,
  },
  {
    id: 'azure-storage',
    title: 'Blob Storage',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Storage/AzureBlobStorage.puml>
AzureBlobStorage(blob, "Assets", "Blob")
`,
  },
  {
    id: 'azure-functions',
    title: 'Azure Functions',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Compute/AzureFunction.puml>
AzureFunction(fn, "Worker", "Function App")
`,
  },
];

const aws: Snippet[] = [
  {
    id: 'aws-skeleton',
    title: 'AWS skeleton',
    diagramType: 'aws', kind: 'stdlib',
    code: `@startuml
!include <awslib/AWSCommon.puml>
!include <awslib/Compute/EC2.puml>
!include <awslib/Database/RDS.puml>
!include <awslib/Storage/SimpleStorageService.puml>

EC2(web, "Web tier", "t3.medium")
RDS(db,  "Primary DB", "PostgreSQL 16")
SimpleStorageService(s3, "Assets", "Standard")

web --> db
web --> s3
@enduml
`,
  },
  {
    id: 'aws-ec2',
    title: 'EC2',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/Compute/EC2.puml>
EC2(instance, "App server", "t3.micro")
`,
  },
  {
    id: 'aws-lambda',
    title: 'Lambda',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/Compute/Lambda.puml>
Lambda(handler, "Webhook", "Python 3.13")
`,
  },
  {
    id: 'aws-rds',
    title: 'RDS',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/Database/RDS.puml>
RDS(db, "Primary", "Postgres")
`,
  },
];

const k8s: Snippet[] = [
  {
    id: 'k8s-pod',
    title: 'Pod + Service',
    diagramType: 'k8s', kind: 'stdlib',
    code: `@startuml
!include <kubernetes/kubernetes_Common.puml>
!include <kubernetes/kubernetes_Context.puml>
!include <kubernetes/OSS/KubernetesPod.puml>
!include <kubernetes/OSS/KubernetesSvc.puml>

KubernetesPod(pod, "web-pod", "")
KubernetesSvc(svc, "web-svc", "ClusterIP")
svc --> pod
@enduml
`,
  },
];

const mermaid: Snippet[] = [
  {
    id: 'mer-flow',
    title: 'Flowchart',
    description: 'Native Mermaid v11 — no @startuml.',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `flowchart LR
  A[Start] --> B{Decide}
  B -- yes --> C[Do thing]
  B -- no  --> D[Skip]
  C --> E[End]
  D --> E
`,
  },
  {
    id: 'mer-seq',
    title: 'Sequence',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `sequenceDiagram
  actor User
  participant Web
  participant API
  User->>Web: GET /
  Web->>API: fetch()
  API-->>Web: 200 OK
  Web-->>User: render
`,
  },
  {
    id: 'mer-class',
    title: 'Class',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `classDiagram
  class User {
    +int id
    +string email
    +login() bool
  }
  class Order {
    +int id
  }
  User "1" --> "*" Order
`,
  },
  {
    id: 'mer-gantt',
    title: 'Gantt',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `gantt
  title Roadmap
  dateFormat YYYY-MM-DD
  section Phase 1
  Design     :a1, 2026-01-06, 5d
  Build      :a2, after a1, 10d
  Test       :a3, after a2, 4d
`,
  },
  {
    id: 'mer-pie',
    title: 'Pie chart',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `pie title Traffic share
  "Direct"    : 35
  "Search"    : 50
  "Referral"  : 15
`,
  },
];

const meta: Snippet[] = [
  {
    id: 'meta-title',
    title: 'Title + caption',
    diagramType: 'meta', kind: 'construct',
    code: `title My Diagram
caption Generated 2026-05-18
`,
  },
  {
    id: 'meta-header-footer',
    title: 'Header / footer',
    diagramType: 'meta', kind: 'construct',
    code: `header
  CONFIDENTIAL
endheader
footer
  Page %page% / %lastpage%
endfooter
`,
  },
  {
    id: 'meta-style-block',
    title: 'Modern <style> block',
    description: 'Preferred over deprecated skinparam.',
    diagramType: 'meta', kind: 'construct',
    code: `<style>
root {
  BackgroundColor #F8F4EA
  FontName Inter, system-ui, sans-serif
  FontSize 13
}
arrow { LineColor #4a4a4a }
node, rectangle, component { BackgroundColor #ffffff; LineColor #888 }
</style>
`,
  },
  {
    id: 'meta-direction',
    title: 'Direction',
    diagramType: 'meta', kind: 'construct',
    code: `left to right direction
'top to bottom direction
`,
  },
  {
    id: 'meta-include-stdlib',
    title: 'stdlib include',
    description: 'Pull a bundled library like azure / awslib / c4.',
    diagramType: 'meta', kind: 'construct',
    code: `!include <library/path>
`,
  },
  {
    id: 'meta-hidden-arrow',
    title: 'Hidden arrow (layout)',
    diagramType: 'meta', kind: 'construct',
    code: `A -[hidden]right- B
`,
  },
  {
    id: 'meta-note',
    title: 'Floating note',
    diagramType: 'meta', kind: 'construct',
    code: `note as N1
  Free-floating annotation.
end note
`,
  },
  {
    id: 'meta-skin',
    title: 'skinparam: handwritten',
    description: 'Sketch-style render.',
    diagramType: 'meta', kind: 'construct',
    code: `!option handwritten true
`,
  },
];

// ── Extra entries appended in the cheatsheet v2 expansion ──────────────

const seqExtra: Snippet[] = [
  {
    id: 'seq-hide-footbox', title: 'Hide footbox',
    description: 'Remove the participant boxes at the bottom of the diagram.',
    diagramType: 'sequence', kind: 'construct',
    code: `hide footbox
`,
  },
  {
    id: 'seq-create-destroy', title: 'create / destroy lifeline',
    description: 'Show a participant being created and destroyed mid-sequence.',
    diagramType: 'sequence', kind: 'construct',
    code: `create participant Worker
Boss -> Worker: spawn
Worker -> Worker: do task
Worker --> Boss: done
destroy Worker
`,
  },
  {
    id: 'seq-mainframe', title: 'Mainframe header',
    description: 'Big titled banner that surrounds the whole sequence.',
    diagramType: 'sequence', kind: 'construct',
    code: `mainframe Order processing flow
Customer -> Cart: add item
Cart -> Stock: reserve
`,
  },
  {
    id: 'seq-ref-detail', title: 'ref over (sub-diagram pointer)',
    diagramType: 'sequence', kind: 'construct',
    code: `ref over A, B
  See "Auth handshake" diagram
end ref
`,
  },
];

const componentExtra: Snippet[] = [
  {
    id: 'cmp-port', title: 'port / portin / portout',
    description: 'Typed connection points on a component boundary.',
    diagramType: 'component', kind: 'construct',
    code: `component Engine {
  portin  in1
  portout out1
}
`,
  },
  {
    id: 'cmp-frame', title: 'frame group',
    diagramType: 'component', kind: 'construct',
    code: `frame "Subsystem A" {
  component Foo
  component Bar
  Foo --> Bar
}
`,
  },
  {
    id: 'cmp-cloud', title: 'cloud + node',
    diagramType: 'component', kind: 'construct',
    code: `cloud Internet
node "Web Server" {
  component nginx
  component app
}
Internet --> nginx
`,
  },
];

const classExtra: Snippet[] = [
  {
    id: 'class-abstract', title: 'abstract class',
    diagramType: 'class', kind: 'construct',
    code: `abstract class Shape {
  +{abstract} area(): double
  +describe(): string
}
class Circle extends Shape {
  +radius: double
  +area(): double
}
`,
  },
  {
    id: 'class-generic', title: 'Generics',
    diagramType: 'class', kind: 'construct',
    code: `class Repository<T> {
  +find(id: int): T
  +save(entity: T): void
}
`,
  },
  {
    id: 'class-static', title: 'static / abstract members',
    description: 'Use `{static}` and `{abstract}` keyword modifiers.',
    diagramType: 'class', kind: 'construct',
    code: `class Logger {
  -{static} instance: Logger
  +{static} getInstance(): Logger
  +{abstract} write(msg: string): void
}
`,
  },
];

const stateExtra: Snippet[] = [
  {
    id: 'state-entry-exit', title: 'entry / exit actions',
    description: 'Actions that fire on entering / leaving a state.',
    diagramType: 'state', kind: 'construct',
    code: `state Running {
  Running : entry / startTimer()
  Running : exit  / stopTimer()
  Running : do    / pollSensors()
}
`,
  },
  {
    id: 'state-conditional', title: 'Conditional transition',
    diagramType: 'state', kind: 'construct',
    code: `A --> B : event [guard?] / action
`,
  },
];

const activityExtra: Snippet[] = [
  {
    id: 'act-partition', title: 'partition (group)',
    diagramType: 'activity', kind: 'construct',
    code: `partition "Backend" {
  :Validate;
  :Save;
}
partition "Frontend" {
  :Confirm to user;
}
`,
  },
  {
    id: 'act-detach', title: 'detach (fire-and-forget)',
    description: 'Branch that ends without joining back.',
    diagramType: 'activity', kind: 'construct',
    code: `:Send email;
detach
`,
  },
  {
    id: 'act-color', title: 'Coloured action',
    diagramType: 'activity', kind: 'construct',
    code: `#palegreen:OK path;
#lightcoral:Error path;
`,
  },
  {
    id: 'act-arrows', title: 'Backward / labelled arrow',
    diagramType: 'activity', kind: 'construct',
    code: `:Step 1;
->yes;
:Step 2;
->retry;
:Step 1;
`,
  },
];

const usecaseExtra: Snippet[] = [
  {
    id: 'uc-inherit', title: 'Actor inheritance',
    diagramType: 'usecase', kind: 'construct',
    code: `actor Customer
actor "Premium customer" as Premium
Premium --|> Customer
`,
  },
  {
    id: 'uc-package', title: 'package boundary',
    diagramType: 'usecase', kind: 'construct',
    code: `package "Auth" {
  usecase Login
  usecase Logout
  usecase "Reset password" as Reset
}
`,
  },
];

const ganttExtra: Snippet[] = [
  {
    id: 'gantt-pause', title: 'Pause / holidays',
    diagramType: 'gantt', kind: 'construct',
    code: `2026-02-09 to 2026-02-13 is closed
saturday is closed
sunday is closed
`,
  },
  {
    id: 'gantt-language', title: 'Language / date format',
    diagramType: 'gantt', kind: 'construct',
    code: `language en
printscale weekly zoom 1.5
`,
  },
];

const deployment: Snippet[] = [
  {
    id: 'deploy-skeleton', title: 'Deployment skeleton',
    description: 'Nodes, artifacts, and execution environments.',
    diagramType: 'deployment', kind: 'skeleton',
    code: `@startuml
node "Web tier" {
  artifact "frontend.tar.gz"
}
node "App tier" {
  artifact "api.jar"
}
database "Primary" as DB
"Web tier" --> "App tier"
"App tier" --> DB
@enduml
`,
  },
  {
    id: 'deploy-stereo', title: 'Node with stereotype',
    diagramType: 'deployment', kind: 'construct',
    code: `node "Server" <<EC2>> {
  artifact app.jar
}
`,
  },
];

const timing: Snippet[] = [
  {
    id: 'timing-skeleton', title: 'Timing skeleton',
    description: 'Robust / concise / binary participants with @time markers.',
    diagramType: 'timing', kind: 'skeleton',
    code: `@startuml
robust  "Web client" as W
concise "Server"     as S
binary  "Heartbeat"  as H

@0
W is idle
S is listening
H is low

@100
W -> S : request
W is busy
H is high

@200
S -> W : response
W is idle
H is low
@enduml
`,
  },
];

const salt: Snippet[] = [
  {
    id: 'salt-form', title: 'Login form mock',
    description: 'Salt UI mockup syntax (lo-fi wireframes).',
    diagramType: 'salt', kind: 'skeleton',
    code: `@startsalt
{
  Sign in
  --
  Email     | "your@email.com"
  Password  | "********"
  [Cancel]  | [  Sign in  ]
  --
  <i>Forgot your password?</i>
}
@endsalt
`,
  },
  {
    id: 'salt-tree', title: 'Tree picker',
    diagramType: 'salt', kind: 'construct',
    code: `@startsalt
{T
+ Project
++ src
+++ App.tsx
+++ main.tsx
++ public
}
@endsalt
`,
  },
];

const network: Snippet[] = [
  {
    id: 'net-skeleton', title: 'nwdiag skeleton',
    description: 'Network segments and nodes (PlantUML uses nwdiag syntax).',
    diagramType: 'network', kind: 'skeleton',
    code: `@startuml
nwdiag {
  network dmz {
    address = "10.0.1.0/24"
    web01 [address = "10.0.1.10"]
    web02 [address = "10.0.1.11"]
  }
  network internal {
    address = "10.0.2.0/24"
    app01 [address = "10.0.2.10"]
    db01  [address = "10.0.2.20"]
  }
}
@enduml
`,
  },
];

const c4Extra: Snippet[] = [
  {
    id: 'c4-system-context', title: 'System context (top-level)',
    diagramType: 'c4', kind: 'stdlib',
    code: `@startuml
!include <c4/C4_Context.puml>
Person(user, "User")
System(app, "Our system")
System_Ext(ext, "Payment gateway")
Rel(user, app, "Uses")
Rel(app, ext, "Charges via")
@enduml
`,
  },
  {
    id: 'c4-deployment', title: 'C4 Deployment',
    diagramType: 'c4', kind: 'stdlib',
    code: `@startuml
!include <c4/C4_Deployment.puml>
Deployment_Node(prod, "Production VPC", "AWS") {
  Deployment_Node(ecs, "ECS cluster") {
    Container(api, "API", "FastAPI")
  }
  ContainerDb(db, "DB", "RDS Postgres")
}
Rel(api, db, "reads / writes")
@enduml
`,
  },
  {
    id: 'c4-boundary', title: 'Boundary group',
    diagramType: 'c4', kind: 'construct',
    code: `System_Boundary(b1, "Shopping subsystem") {
  Container(web, "Web App")
  Container(api, "API")
}
`,
  },
  {
    id: 'c4-legend', title: 'SHOW_LEGEND',
    description: 'Render a legend with C4 colour key.',
    diagramType: 'c4', kind: 'construct',
    code: `SHOW_LEGEND()
`,
  },
  {
    id: 'c4-tag', title: 'AddElementTag + tag a container',
    description: 'Custom tag with its own colour, applied to a container.',
    diagramType: 'c4', kind: 'construct',
    code: `AddElementTag("critical", $bgColor="#c8102e", $fontColor="white")
Container(payment, "Payment Service", "Go", "Handles billing", $tags="critical")
`,
  },
  {
    id: 'c4-layout', title: 'Force layout direction',
    diagramType: 'c4', kind: 'construct',
    code: `LAYOUT_LEFT_RIGHT()
'LAYOUT_TOP_DOWN()
'LAYOUT_WITH_LEGEND()
'LAYOUT_AS_SKETCH()
`,
  },
];

const azureExtra: Snippet[] = [
  {
    id: 'azure-cosmos', title: 'Cosmos DB',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Databases/AzureCosmosDb.puml>
AzureCosmosDb(cosmos, "Global DB", "Cosmos DB")
`,
  },
  {
    id: 'azure-aks', title: 'AKS (Kubernetes Service)',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Containers/AzureKubernetesService.puml>
AzureKubernetesService(aks, "Cluster", "AKS")
`,
  },
  {
    id: 'azure-servicebus', title: 'Service Bus',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Integration/AzureServiceBus.puml>
AzureServiceBus(bus, "Event bus", "Service Bus")
`,
  },
  {
    id: 'azure-keyvault', title: 'Key Vault',
    diagramType: 'azure', kind: 'stdlib',
    code: `!include <azure/Security/AzureKeyVault.puml>
AzureKeyVault(kv, "Secrets", "Key Vault")
`,
  },
];

const awsExtra: Snippet[] = [
  {
    id: 'aws-s3', title: 'S3',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/Storage/SimpleStorageService.puml>
SimpleStorageService(bucket, "Static assets", "S3")
`,
  },
  {
    id: 'aws-dynamodb', title: 'DynamoDB',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/Database/DynamoDB.puml>
DynamoDB(table, "Sessions", "DynamoDB")
`,
  },
  {
    id: 'aws-apigw', title: 'API Gateway',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/ApplicationIntegration/APIGateway.puml>
APIGateway(api, "Public API", "REST")
`,
  },
  {
    id: 'aws-sqs', title: 'SQS queue',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/ApplicationIntegration/SimpleQueueService.puml>
SimpleQueueService(q, "Work queue", "SQS")
`,
  },
  {
    id: 'aws-sns', title: 'SNS topic',
    diagramType: 'aws', kind: 'stdlib',
    code: `!include <awslib/ApplicationIntegration/SimpleNotificationService.puml>
SimpleNotificationService(topic, "Alerts", "SNS")
`,
  },
];

const gcp: Snippet[] = [
  {
    id: 'gcp-skeleton', title: 'GCP cloud skeleton',
    diagramType: 'gcp', kind: 'stdlib',
    code: `@startuml
!include <gcp/GCPCommon.puml>
!include <gcp/Compute/CloudRun.puml>
!include <gcp/Databases/CloudSQL.puml>
!include <gcp/Storage/CloudStorage.puml>

CloudRun(svc, "API", "Cloud Run")
CloudSQL(db, "Primary", "Cloud SQL")
CloudStorage(bucket, "Assets", "Cloud Storage")

svc --> db
svc --> bucket
@enduml
`,
  },
  {
    id: 'gcp-gke', title: 'GKE cluster',
    diagramType: 'gcp', kind: 'stdlib',
    code: `!include <gcp/Compute/GKEonGCP.puml>
GKEonGCP(cluster, "Workloads", "GKE")
`,
  },
  {
    id: 'gcp-pubsub', title: 'Pub/Sub',
    diagramType: 'gcp', kind: 'stdlib',
    code: `!include <gcp/DataAnalytics/PubSub.puml>
PubSub(topic, "Events", "Pub/Sub")
`,
  },
];

const k8sExtra: Snippet[] = [
  {
    id: 'k8s-deployment', title: 'Deployment + Pods',
    diagramType: 'k8s', kind: 'stdlib',
    code: `@startuml
!include <kubernetes/kubernetes_Common.puml>
!include <kubernetes/kubernetes_Context.puml>
!include <kubernetes/OSS/KubernetesDeploy.puml>
!include <kubernetes/OSS/KubernetesRs.puml>
!include <kubernetes/OSS/KubernetesPod.puml>

KubernetesDeploy(deploy, "frontend-deploy", "")
KubernetesRs(rs, "rs-1", "replicas=2")
KubernetesPod(p1, "pod-1", "")
KubernetesPod(p2, "pod-2", "")

deploy --> rs
rs --> p1
rs --> p2
@enduml
`,
  },
];

const mermaidExtra: Snippet[] = [
  {
    id: 'mer-state', title: 'State diagram',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `stateDiagram-v2
  [*] --> Idle
  Idle --> Running : start
  Running --> Done : finish
  Done --> [*]
`,
  },
  {
    id: 'mer-er', title: 'ER diagram',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE-ITEM : contains
  CUSTOMER }|..|{ DELIVERY-ADDRESS : uses
`,
  },
  {
    id: 'mer-journey', title: 'User journey',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `journey
  title Sign up flow
  section Discover
    Land on page: 5: User
  section Convert
    Fill form: 4: User
    Submit: 3: User
  section Activate
    Verify email: 2: User
    First task: 5: User
`,
  },
  {
    id: 'mer-quadrant', title: 'Quadrant chart',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `quadrantChart
  title Reach vs Difficulty
  x-axis Low Reach --> High Reach
  y-axis Low Difficulty --> High Difficulty
  quadrant-1 Ship now
  quadrant-2 Schedule
  quadrant-3 Skip
  quadrant-4 Pet project
  Feature A: [0.8, 0.2]
  Feature B: [0.4, 0.7]
`,
  },
  {
    id: 'mer-timeline', title: 'Timeline',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `timeline
  title Product history
  2024 : v0.1 — internal
       : v0.2 — closed beta
  2025 : v1.0 — public launch
       : v1.5 — collab + billing
  2026 : v2.0 — real-time edits
`,
  },
  {
    id: 'mer-mindmap', title: 'Mindmap',
    diagramType: 'mermaid', kind: 'skeleton',
    code: `mindmap
  root((PlantPad))
    Edit
      CodeMirror
      Visual mode
    Render
      PlantUML
      Mermaid
    Collab
      Y.js
      WebSocket
`,
  },
];

const themes: Snippet[] = [
  {
    id: 'theme-cerulean', title: '!theme cerulean',
    description: 'Built-in PlantUML theme (cool blue).',
    diagramType: 'theme', kind: 'construct',
    code: `!theme cerulean
`,
  },
  {
    id: 'theme-bluegray', title: '!theme bluegray',
    diagramType: 'theme', kind: 'construct',
    code: `!theme bluegray
`,
  },
  {
    id: 'theme-vibrant', title: '!theme vibrant',
    diagramType: 'theme', kind: 'construct',
    code: `!theme vibrant
`,
  },
  {
    id: 'theme-sketchy', title: '!theme sketchy-outline',
    description: 'Hand-drawn looking outlines.',
    diagramType: 'theme', kind: 'construct',
    code: `!theme sketchy-outline
`,
  },
  {
    id: 'theme-style-full', title: 'Full <style> block',
    description: 'Modern per-element styling — preferred over skinparam.',
    diagramType: 'theme', kind: 'construct',
    code: `<style>
root {
  BackgroundColor #F8F4EA
  FontName Inter, system-ui, sans-serif
  FontSize 13
  FontColor #1f1f1f
}
arrow, separator, note { LineColor #4a4a4a }
node, rectangle, component, database, queue, cloud, frame, folder {
  BackgroundColor #ffffff
  LineColor #888
  LineThickness 1.2
  RoundCorner 6
}
title { FontSize 16; FontStyle bold }
</style>
`,
  },
  {
    id: 'theme-monochrome', title: 'skinparam monochrome',
    description: 'Black & white render — print-friendly.',
    diagramType: 'theme', kind: 'construct',
    code: `skinparam monochrome true
`,
  },
];

const metaExtra: Snippet[] = [
  {
    id: 'meta-legend', title: 'Legend block',
    diagramType: 'meta', kind: 'construct',
    code: `legend right
  | Symbol | Meaning |
  | <$ok>  | success |
  | <$x>   | error   |
endlegend
`,
  },
  {
    id: 'meta-scale', title: 'scale (zoom)',
    diagramType: 'meta', kind: 'construct',
    code: `scale 1.5
'scale 800 width
'scale 600 height
'scale max 1024 width
`,
  },
  {
    id: 'meta-pagebreak', title: 'page break',
    description: 'Split into multiple pages on PDF / printed export.',
    diagramType: 'meta', kind: 'construct',
    code: `page 2x2
'newpage to start a new page block
`,
  },
  {
    id: 'meta-link', title: 'Clickable link',
    diagramType: 'meta', kind: 'construct',
    code: `class User [[https://example.com/docs/User]]
`,
  },
  {
    id: 'meta-define', title: '!define alias',
    description: 'Reusable expansion for long names.',
    diagramType: 'meta', kind: 'construct',
    code: `!define RED  #c8102e
!define BLUE #1a73e8
component Web #BLUE
component DB  #RED
`,
  },
];

export const SNIPPETS: Snippet[] = [
  ...seq, ...seqExtra,
  ...component, ...componentExtra,
  ...cls, ...classExtra,
  ...state, ...stateExtra,
  ...activity, ...activityExtra,
  ...usecase, ...usecaseExtra,
  ...deployment, ...timing, ...salt, ...network,
  ...gantt, ...ganttExtra,
  ...mindmap, ...erd, ...json,
  ...c4, ...c4Extra,
  ...azure, ...azureExtra,
  ...aws, ...awsExtra,
  ...gcp,
  ...k8s, ...k8sExtra,
  ...mermaid, ...mermaidExtra,
  ...themes,
  ...meta, ...metaExtra,
];

/** Detect the diagram type of the current source so the panel can
 *  highlight the relevant section. Mirrors `lib/diagramFormat.ts` but
 *  finer-grained — we want to know `sequence` vs `class` not just
 *  `plantuml`. Returns 'any' when nothing obvious is detected. */
export function detectDiagramKind(source: string): DiagramKind {
  if (!source.trim()) return 'any';
  const head = source.slice(0, 4096);
  // Mermaid first — its starters are unambiguous.
  if (/^\s*flowchart\b|^\s*graph\b/im.test(head)) return 'mermaid';
  if (/^\s*sequenceDiagram\b/im.test(head)) return 'mermaid';
  if (/^\s*classDiagram\b/im.test(head)) return 'mermaid';
  if (/^\s*stateDiagram\b/im.test(head)) return 'mermaid';
  if (/^\s*erDiagram\b/im.test(head)) return 'mermaid';
  if (/^\s*gantt\b/im.test(head)) return 'mermaid';
  if (/^\s*pie\b|^\s*journey\b|^\s*mindmap\b|^\s*timeline\b/im.test(head)) return 'mermaid';

  // PlantUML — check the @startXXX directive + content hints.
  if (/@startmindmap\b|@startwbs\b/i.test(head)) return 'mindmap';
  if (/@startgantt\b/i.test(head)) return 'gantt';
  if (/@startjson\b|@startyaml\b/i.test(head)) return 'json';

  if (/<c4\/C4_/.test(head) || /\bPerson\s*\(|\bSystem\s*\(|\bContainer\s*\(/.test(head)) return 'c4';
  if (/<azure\//.test(head)) return 'azure';
  if (/<awslib\/|<aws\//.test(head)) return 'aws';
  if (/<kubernetes\/|<k8s\//.test(head)) return 'k8s';

  if (/^\s*(actor|participant|boundary|control|entity|database|collections|queue)\b/im.test(head)) return 'sequence';
  if (/^\s*\[\*\]|<<choice>>|<<fork>>|<<history>>/im.test(head)) return 'state';
  if (/^\s*(class|interface|enum|abstract)\s+\w/im.test(head)) return 'class';
  if (/^\s*(component|node|database|rectangle|frame|cloud|folder|file|storage|agent|hexagon|card|package|namespace)\b/im.test(head)) return 'component';
  if (/^\s*usecase\b|^\s*\([\w ]+\)\s*$/im.test(head)) return 'usecase';
  if (/^\s*start\s*$|^\s*:\w.+;\s*$/im.test(head)) return 'activity';

  return 'any';
}
