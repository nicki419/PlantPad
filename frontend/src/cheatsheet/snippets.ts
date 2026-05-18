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
  | 'azure' | 'aws' | 'k8s'
  | 'meta' | 'any';

export interface Snippet {
  id: string;
  title: string;
  description?: string;
  code: string;
  diagramType: DiagramKind;
  kind: 'skeleton' | 'construct' | 'stdlib';
}

export interface SnippetGroup {
  key: DiagramKind;
  label: string;
  hint?: string;
}

export const SNIPPET_GROUPS: SnippetGroup[] = [
  { key: 'sequence',  label: 'Sequence',        hint: 'Messages between actors over time' },
  { key: 'component', label: 'Component',       hint: 'Boxes, packages, ports, hidden layout arrows' },
  { key: 'class',     label: 'Class',           hint: 'Classes, fields/methods, inheritance, composition' },
  { key: 'state',     label: 'State',           hint: 'States, transitions, fork/join, history' },
  { key: 'activity',  label: 'Activity',        hint: 'New-style activity (start/stop, if/then/else)' },
  { key: 'usecase',   label: 'Use case',        hint: 'Actors, use cases, include/extend' },
  { key: 'gantt',     label: 'Gantt',           hint: 'Tasks with start/duration, deps, milestones' },
  { key: 'mindmap',   label: 'Mindmap / WBS',   hint: 'Hierarchical bullet trees' },
  { key: 'erd',       label: 'ER (entity)',     hint: 'Entities + cardinality relations' },
  { key: 'json',      label: 'JSON / YAML',     hint: 'Render a JSON or YAML object as a tree' },
  { key: 'c4',        label: 'C4 model',        hint: '<c4/C4_Container> macros for Person / System / Rel' },
  { key: 'azure',     label: 'Azure (stdlib)',  hint: '<azure/…> entity icons' },
  { key: 'aws',       label: 'AWS (stdlib)',    hint: '<awslib/…> entity icons' },
  { key: 'k8s',       label: 'Kubernetes',      hint: '<kubernetes/…> sprites' },
  { key: 'mermaid',   label: 'Mermaid',         hint: 'Native Mermaid v11 diagrams (no @startuml)' },
  { key: 'meta',      label: 'Meta',            hint: 'Title, header/footer, theme, hidden arrows' },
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
  {
    id: 'seq-participant',
    title: 'Participants',
    description: 'Declare all the kinds of actors a sequence can have.',
    diagramType: 'sequence', kind: 'construct',
    code: `actor       User
participant App
boundary    Web
control     Controller
entity      Repository
database    DB
collections Cache
queue       MQ
`,
  },
  {
    id: 'seq-msg',
    title: 'Message kinds',
    description: 'Sync, async, return, lost, found, self.',
    diagramType: 'sequence', kind: 'construct',
    code: `A -> B  : sync message
A ->> B : async message
B --> A : return
A ->o B : found message
A o-> B : lost message
A -> A  : self-call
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
    id: 'erd-cardinality',
    title: 'Cardinality cheat',
    description: '|o, ||, }o, }| — combine for one/zero/many/exactly-one.',
    diagramType: 'erd', kind: 'construct',
    code: `A ||--|| B : one-to-one (exactly)
A ||--o{ B : one-to-many (zero or more)
A }o--o{ B : many-to-many (zero or more on both sides)
A ||--|{ B : one-to-many (at least one)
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
!include <awslib/Storage/SimpleStorageServiceS3.puml>

EC2(web, "Web tier", "t3.medium")
RDS(db,  "Primary DB", "PostgreSQL 16")
SimpleStorageServiceS3(s3, "Assets", "Standard")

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
!include <kubernetes/k8s-sprites-unlabeled-25pct.iuml>
skinparam linetype ortho

rectangle "<$pod>\\nweb-pod" as pod
rectangle "<$svc>\\nweb-svc" as svc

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

export const SNIPPETS: Snippet[] = [
  ...seq, ...component, ...cls, ...state, ...activity, ...usecase,
  ...gantt, ...mindmap, ...erd, ...json,
  ...c4, ...azure, ...aws, ...k8s,
  ...mermaid,
  ...meta,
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
