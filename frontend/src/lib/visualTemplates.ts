// Starter templates for each diagram type. Used by the visual editor's
// "Templates" button so a user can begin from a sensible skeleton rather than
// from an empty canvas.

import type { DiagramTypeUnion } from './visualModel';

export interface VisualTemplate {
  id: string;
  type: DiagramTypeUnion;
  label: string;
  description: string;
  /** PlantUML source. Loaded into the parser and then displayed in the visual editor. */
  source: string;
}

export const VISUAL_TEMPLATES: VisualTemplate[] = [
  // ── Sequence ──────────────────────────────────────────────────────────
  {
    id: 'seq-login', type: 'sequence',
    label: 'Login flow',
    description: 'Client → API → DB authentication exchange',
    source: `@startuml
title Login
participant Client
participant "API" as api
participant Database as db

Client -> api: POST /login
api -> db: SELECT user
db --> api: row
api --> Client: 200 { token }
@enduml`,
  },
  {
    id: 'seq-saga', type: 'sequence',
    label: 'Saga pattern',
    description: 'Distributed transaction with compensating actions',
    source: `@startuml
title Order saga
participant Order
participant Payment
participant Inventory
participant Shipping

Order -> Payment: charge()
Payment --> Order: ok
Order -> Inventory: reserve()
Inventory --> Order: ok
Order -> Shipping: dispatch()
Shipping --> Order: ok
@enduml`,
  },

  // ── Class ─────────────────────────────────────────────────────────────
  {
    id: 'cls-mvc', type: 'class',
    label: 'MVC structure',
    description: 'Model / View / Controller starter',
    source: `@startuml
class Model {
  +data: List
  +load()
  +save()
}
class View {
  +render(): HTML
}
class Controller {
  +handle(action)
}
Controller --> Model
Controller --> View
@enduml`,
  },
  {
    id: 'cls-domain', type: 'class',
    label: 'Domain model',
    description: 'User + Order + Product example',
    source: `@startuml
class User {
  +id: int
  +email: String
}
class Order {
  +id: int
  +total: Money
  +place()
}
class Product {
  +id: int
  +name: String
  +price: Money
}
User "1" -- "*" Order
Order "*" o-- "*" Product
@enduml`,
  },

  // ── Component ─────────────────────────────────────────────────────────
  {
    id: 'cmp-webapp', type: 'component',
    label: '3-tier web app',
    description: 'Browser → Web → DB layered architecture',
    source: `@startuml
[Browser] --> [Web App]
[Web App] --> [API]
[API] --> database "DB" as db
@enduml`,
  },
  {
    id: 'cmp-c4-container', type: 'component',
    label: 'C4 container view',
    description: 'C4 Person + System + Container scaffold',
    source: `@startuml
!include <C4/C4_Container.puml>

Person(user, "User")
System_Boundary(s, "PlantPad") {
  Container(spa, "Web UI", "React")
  Container(api, "API", "FastAPI")
  ContainerDb(db, "DB", "SQLite")
}
Rel(user, spa, "uses")
Rel(spa, api, "HTTP")
Rel(api, db, "SQL")
@enduml`,
  },

  // ── Activity ──────────────────────────────────────────────────────────
  {
    id: 'act-blank', type: 'activity',
    label: 'Linear flow',
    description: 'Start → action → action → stop',
    source: `@startuml
start
:Receive request;
:Validate input;
:Persist record;
stop
@enduml`,
  },
  {
    id: 'act-branch', type: 'activity',
    label: 'With decision',
    description: 'Linear flow with one if/else branch',
    source: `@startuml
start
:Read input;
if (Valid?) then (yes)
  :Process;
  :Return 200;
else (no)
  :Return 400;
endif
stop
@enduml`,
  },

  // ── State ─────────────────────────────────────────────────────────────
  {
    id: 'st-blank', type: 'state',
    label: 'Idle → Loading → Ready',
    description: 'Three-state machine with errors',
    source: `@startuml
[*] --> Idle
Idle --> Loading : fetch()
Loading --> Ready : ok
Loading --> Error : fail
Ready --> Idle : reset()
Error --> Idle : retry()
Ready --> [*]
@enduml`,
  },

  // ── Mindmap ───────────────────────────────────────────────────────────
  {
    id: 'mm-features', type: 'mindmap',
    label: 'Product feature brainstorm',
    description: 'Root + branches both sides',
    source: `@startmindmap
* Product
** Auth
*** Email
*** Google
*** SSO
** Editor
*** Visual
*** Text
*** Templates
**_ AI
***_ Generate
***_ Fix
@endmindmap`,
  },

  // ── Gantt ─────────────────────────────────────────────────────────────
  {
    id: 'gantt-sprint', type: 'gantt',
    label: 'One-sprint plan',
    description: 'Design → Build → QA → Release',
    source: `@startgantt
Project starts 2024-01-08
[Design] lasts 3 days
[Build] lasts 7 days
[QA] lasts 3 days
[Release] lasts 1 days
[Design] -> [Build]
[Build] -> [QA]
[QA] -> [Release]
@endgantt`,
  },

  // ── Use case ──────────────────────────────────────────────────────────
  {
    id: 'uc-blank', type: 'usecase',
    label: 'CRUD use cases',
    description: 'Actor + system with Create/Read/Update/Delete',
    source: `@startuml
left to right direction
actor User as u
actor Admin as a
rectangle System {
  usecase "Create" as c
  usecase "Read" as r
  usecase "Update" as up
  usecase "Delete" as d
}
u --> c
u --> r
a --> up
a --> d
@enduml`,
  },
];
