export type TemplateCategory = 'architecture' | 'devops' | 'uml' | 'student' | 'misc';

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  architecture: 'Architecture',
  devops:       'DevOps',
  uml:          'UML',
  student:      'Student / Report',
  misc:         'Other',
};

export interface DiagramTemplate {
  id: string;
  name: string;
  filename: string;
  description: string;
  source: string;
  category?: TemplateCategory;
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'sequence-basic',
    name: 'Sequence — basic',
    filename: 'sequence-basic.puml',
    description: 'Request/response between actor and services.',
    category: 'uml',
    source: `@startuml sequence-basic
actor User
participant Frontend
participant "API Server" as API
database Database

User -> Frontend: Submit form
activate Frontend
Frontend -> API: POST /resource
activate API
API -> Database: INSERT INTO ...
Database --> API: OK
API --> Frontend: 201 Created
deactivate API
Frontend --> User: Success message
deactivate Frontend
@enduml`,
  },
  {
    id: 'sequence-auth',
    name: 'Sequence — auth flow',
    filename: 'sequence-auth.puml',
    description: 'Login / token refresh flow.',
    category: 'architecture',
    source: `@startuml sequence-auth
actor User
participant "Browser" as B
participant "Auth Service" as Auth
participant "API" as API

User -> B: Enter credentials
B -> Auth: POST /login {email, password}
activate Auth
Auth -> Auth: Validate & hash check
Auth --> B: {access_token, refresh_token}
deactivate Auth

B -> API: GET /me (Bearer token)
activate API
API -> Auth: Verify token
Auth --> API: {userId, roles}
API --> B: User profile
deactivate API
B --> User: Dashboard
@enduml`,
  },
  {
    id: 'class-domain',
    name: 'Class — domain model',
    filename: 'domain-model.puml',
    description: 'Entities, relationships and multiplicity.',
    category: 'uml',
    source: `@startuml domain-model
title Domain Model

class Customer {
  +id: UUID
  +name: String
  +email: String
  +createdAt: DateTime
}

class Order {
  +id: UUID
  +status: OrderStatus
  +total(): Money
  +place(): void
}

class OrderLine {
  +quantity: Int
  +unitPrice: Money
  +subtotal(): Money
}

class Product {
  +id: UUID
  +name: String
  +price: Money
  +inStock: Boolean
}

enum OrderStatus {
  PENDING
  CONFIRMED
  SHIPPED
  DELIVERED
  CANCELLED
}

Customer "1" -- "0..*" Order : places >
Order "1" *-- "1..*" OrderLine : contains >
OrderLine "0..*" --> "1" Product : references
Order --> OrderStatus
@enduml`,
  },
  {
    id: 'class-hexagonal',
    name: 'Class — hexagonal arch',
    filename: 'hexagonal-arch.puml',
    description: 'Ports & adapters / clean architecture layers.',
    category: 'architecture',
    source: `@startuml hexagonal-arch
title Hexagonal Architecture

package "Domain" {
  class UserService {
    +createUser(cmd: CreateUserCmd): User
    +findById(id: UUID): User
  }
  interface UserRepository <<port>>
  class User {
    +id: UUID
    +email: String
  }
}

package "Application" {
  class CreateUserHandler {
    +handle(cmd: CreateUserCmd): void
  }
}

package "Infrastructure" {
  class PostgresUserRepo implements UserRepository {
    +findById(id: UUID): User
    +save(user: User): void
  }
  class UserController {
    +create(req: Request): Response
  }
}

CreateUserHandler --> UserService
UserService --> UserRepository
UserController --> CreateUserHandler
PostgresUserRepo ..|> UserRepository
@enduml`,
  },
  {
    id: 'component-microservices',
    name: 'Component — microservices',
    filename: 'microservices.puml',
    description: 'Service topology with queues and databases.',
    category: 'architecture',
    source: `@startuml microservices
title Microservice Architecture

[Browser] as browser

package "Edge" {
  [API Gateway] as gw
  [Auth Service] as auth
}

package "Core Services" {
  [User Service] as users
  [Order Service] as orders
  [Notification Service] as notif
}

package "Storage" {
  database "Users DB" as userDb
  database "Orders DB" as orderDb
  queue "Event Bus" as bus
}

browser --> gw : HTTPS
gw --> auth : verify token
gw --> users : /api/users
gw --> orders : /api/orders
users --> userDb
orders --> orderDb
orders --> bus : OrderPlaced
bus --> notif : consume
@enduml`,
  },
  {
    id: 'activity-checkout',
    name: 'Activity — checkout flow',
    filename: 'checkout-flow.puml',
    description: 'Branching activity diagram with swimlanes.',
    category: 'architecture',
    source: `@startuml checkout-flow
title Checkout Flow
|Customer|
start
:View cart;
:Proceed to checkout;
|System|
if (User logged in?) then (yes)
  :Load saved address;
else (no)
  |Customer|
  :Enter contact info;
  |System|
endif
:Calculate shipping;
|Customer|
:Select payment method;
|System|
if (Payment valid?) then (yes)
  :Create order;
  :Send confirmation email;
  |Customer|
  :Order confirmed;
  stop
else (no)
  |Customer|
  :Show payment error;
  :Retry or cancel;
  stop
endif
@enduml`,
  },
  {
    id: 'state-order',
    name: 'State — order lifecycle',
    filename: 'order-states.puml',
    description: 'State transitions with guards and actions.',
    category: 'uml',
    source: `@startuml order-states
title Order Lifecycle

[*] --> Pending : order placed

Pending --> Confirmed : [payment OK]\nconfirm()
Pending --> Cancelled : [timeout or user cancel]

Confirmed --> Processing : fulfillment starts
Confirmed --> Cancelled : [admin cancel]

Processing --> Shipped : dispatch()
Shipped --> Delivered : delivery confirmed

Delivered --> Refunded : refund requested
Cancelled --> [*]
Refunded --> [*]
Delivered --> [*]
@enduml`,
  },
  {
    id: 'usecase-ecommerce',
    name: 'Use case — e-commerce',
    filename: 'ecommerce-usecases.puml',
    description: 'Actors and use cases for a shop system.',
    category: 'uml',
    source: `@startuml ecommerce-usecases
left to right direction
actor Customer
actor "Store Admin" as Admin
actor "Payment Gateway" as PG

rectangle "E-Commerce System" {
  usecase "Browse Products" as UC1
  usecase "Search Products" as UC2
  usecase "Add to Cart" as UC3
  usecase "Checkout" as UC4
  usecase "Process Payment" as UC5
  usecase "Track Order" as UC6
  usecase "Manage Products" as UC7
  usecase "View Reports" as UC8
}

Customer --> UC1
Customer --> UC2
Customer --> UC3
Customer --> UC4
UC4 ..> UC5 : <<include>>
UC5 --> PG
Customer --> UC6
Admin --> UC7
Admin --> UC8
@enduml`,
  },
  {
    id: 'mindmap-project',
    name: 'Mind map — project plan',
    filename: 'project-mindmap.puml',
    description: 'Hierarchical mind map for planning.',
    category: 'student',
    source: `@startmindmap
title Project Plan
* Project
** Planning
*** Define scope
*** Stakeholder interviews
*** Risk assessment
** Design
*** Architecture
*** UI/UX mockups
*** Data model
** Development
*** Backend
**** API endpoints
**** Database migrations
*** Frontend
**** Components
**** State management
** Testing
*** Unit tests
*** Integration tests
*** UAT
** Deployment
*** CI/CD pipeline
*** Monitoring
*** Documentation
@endmindmap`,
  },
  {
    id: 'gantt-sprint',
    name: 'Gantt — sprint schedule',
    filename: 'sprint-gantt.puml',
    description: 'Two-week sprint task timeline.',
    category: 'student',
    source: `@startgantt
Project starts 2026-06-01
saturday are closed
sunday are closed

[Sprint planning] lasts 1 day
[Backend API] lasts 5 days
[Backend API] starts at [Sprint planning]'s end
[Frontend components] lasts 4 days
[Frontend components] starts at [Sprint planning]'s end
[Integration] lasts 2 days
[Integration] starts at [Backend API]'s end
[QA testing] lasts 2 days
[QA testing] starts at [Integration]'s end
[Sprint review] lasts 1 day
[Sprint review] starts at [QA testing]'s end

[Backend API] is colored in LightBlue
[Frontend components] is colored in LightGreen
[Integration] is colored in LightYellow
[QA testing] is colored in LightSalmon
@endgantt`,
  },
  {
    id: 'json-api-response',
    name: 'JSON — API response',
    filename: 'api-response.puml',
    description: 'Visualise a JSON payload structure.',
    category: 'misc',
    source: `@startjson
{
  "status": "success",
  "data": {
    "user": {
      "id": "a1b2c3",
      "name": "Ada Lovelace",
      "email": "ada@example.com",
      "roles": ["admin", "user"]
    },
    "pagination": {
      "page": 1,
      "perPage": 20,
      "total": 142
    }
  },
  "meta": {
    "requestId": "req-xyz",
    "duration_ms": 48
  }
}
@endjson`,
  },
  {
    id: 'deployment-cloud',
    name: 'Deployment — cloud infra',
    filename: 'cloud-deployment.puml',
    description: 'Cloud deployment topology with regions and zones.',
    category: 'architecture',
    source: `@startuml cloud-deployment
!define AWSPuml https://raw.githubusercontent.com/awslabs/aws-icons-for-plantuml/v18.0/dist
skinparam rectangle {
  BackgroundColor #EEF2FF
  BorderColor #6366F1
}

cloud "Internet" as internet

rectangle "CDN / Edge" {
  node "CloudFront" as cf
}

rectangle "Region: us-east-1" {
  rectangle "Public Subnet" {
    node "Load Balancer" as lb
  }
  rectangle "Private Subnet" {
    node "App Server 1" as app1
    node "App Server 2" as app2
  }
  rectangle "Data Subnet" {
    database "RDS Primary" as db
    database "RDS Replica" as dbrep
  }
}

internet --> cf : HTTPS
cf --> lb : forward
lb --> app1
lb --> app2
app1 --> db : read/write
app2 --> db : read/write
db --> dbrep : replication
@enduml`,
  },

  // ──────────────────────────────────────────────────────────────────────────
  // Sprint 8 additions — covers Monet's full template suite.
  // ──────────────────────────────────────────────────────────────────────────

  {
    id: 'sequence-jwt-login',
    name: 'Sequence — JWT login',
    filename: 'jwt-login.puml',
    description: 'Full JWT issue + refresh + protected request flow.',
    category: 'architecture',
    source: `@startuml jwt-login
title JWT Login + Refresh
actor User
participant "Client" as C
participant "Auth API" as Auth
participant "Resource API" as API
database "Users DB" as DB

User -> C: enter credentials
C -> Auth: POST /login {email, password}
activate Auth
Auth -> DB: SELECT user WHERE email=...
DB --> Auth: user + password_hash
Auth -> Auth: bcrypt.compare()
Auth --> C: { access_token (15m), refresh_token (7d) }
deactivate Auth

C -> API: GET /me\\nAuthorization: Bearer <access>
activate API
API -> API: verify access_token signature
API --> C: 200 { user }
deactivate API

== access token expires ==

C -> Auth: POST /refresh { refresh_token }
activate Auth
Auth -> DB: SELECT session WHERE refresh_token=...
Auth --> C: { new access_token, rotated refresh_token }
deactivate Auth
@enduml`,
  },
  {
    id: 'sequence-oauth-flow',
    name: 'Sequence — OAuth 2.0 (Google)',
    filename: 'oauth-flow.puml',
    description: 'Authorization-code flow with PKCE.',
    category: 'architecture',
    source: `@startuml oauth-flow
title OAuth 2.0 Authorization Code with PKCE
actor User
participant "Browser" as B
participant "Our App" as App
participant "Google Auth" as G
participant "Google API" as GAPI

User -> B: click "Sign in with Google"
B -> App: GET /auth/start
App -> App: generate code_verifier + code_challenge
App --> B: redirect to Google with code_challenge
B -> G: /authorize?client_id=...&code_challenge=...
G --> User: consent screen
User -> G: approve
G --> B: redirect to /callback?code=...
B -> App: GET /callback?code=...
App -> G: POST /token { code, code_verifier }
G --> App: { access_token, id_token, refresh_token }
App -> GAPI: GET /userinfo (Bearer)
GAPI --> App: { sub, email, name, picture }
App -> App: create or update local user
App --> B: set session cookie, redirect /
@enduml`,
  },
  {
    id: 'sequence-payment',
    name: 'Sequence — Stripe payment',
    filename: 'payment-flow.puml',
    description: 'Card capture + webhook confirmation.',
    category: 'architecture',
    source: `@startuml payment-flow
title Stripe Payment Flow
actor Customer
participant "Checkout UI" as UI
participant "Backend" as API
participant "Stripe" as S
database "Orders" as DB

Customer -> UI: submit card details
UI -> S: POST /tokens (Stripe.js, client-side)
S --> UI: { token }
UI -> API: POST /charge { token, amount }
activate API
API -> S: POST /charges { token, amount, currency }
S --> API: { id, status: succeeded }
API -> DB: INSERT order (status=paid)
API --> UI: 200 { orderId }
deactivate API
UI --> Customer: order confirmed

== async webhook ==
S -> API: POST /webhooks/stripe { type: payment_intent.succeeded }
API -> API: verify signature
API -> DB: UPDATE order SET stripe_charge_id=...
API --> S: 200
@enduml`,
  },
  {
    id: 'class-mvc',
    name: 'Class — MVC',
    filename: 'mvc.puml',
    description: 'Model-View-Controller pattern.',
    category: 'uml',
    source: `@startuml mvc
title MVC Pattern

class Model {
  -state: any
  +getState(): any
  +setState(s: any): void
  +subscribe(cb): void
}
class View {
  -model: Model
  +render(): HTMLElement
  +bindEvents(controller): void
}
class Controller {
  -model: Model
  -view: View
  +handleInput(e): void
  +update(action): void
}

Controller --> Model : updates
Controller --> View : reads
View ..> Controller : delegates events
View --> Model : observes
@enduml`,
  },
  {
    id: 'class-repository',
    name: 'Class — Repository pattern',
    filename: 'repository.puml',
    description: 'Generic repository + concrete impl.',
    category: 'uml',
    source: `@startuml repository
title Repository Pattern

interface "Repository<T>" as Repo {
  +findById(id): T?
  +findAll(): List<T>
  +save(entity: T): T
  +delete(id): void
}

class UserRepository implements Repo {
  -db: Database
  +findById(id): User?
  +findByEmail(email): User?
  +findAll(): List<User>
  +save(user: User): User
  +delete(id): void
}

class User {
  +id: UUID
  +email: String
}

class UserService {
  -repo: UserRepository
  +register(email, pw): User
  +get(id): User
}

UserRepository --> User : returns
UserService --> UserRepository : uses
@enduml`,
  },
  {
    id: 'component-k8s',
    name: 'Component — Kubernetes cluster',
    filename: 'k8s-cluster.puml',
    description: 'Nodes, pods, services and ingress.',
    category: 'architecture',
    source: `@startuml k8s-cluster
title Kubernetes Cluster

cloud "Internet" as net
node "Ingress Controller" as ing

package "Cluster" {
  node "Node 1" {
    [Pod: web-frontend] as web1
    [Pod: api-server] as api1
  }
  node "Node 2" {
    [Pod: web-frontend] as web2
    [Pod: worker] as worker
  }
  package "Services" {
    [Service: web] as svcWeb
    [Service: api] as svcApi
  }
  database "PostgreSQL\\n(StatefulSet)" as pg
  queue "Redis\\n(StatefulSet)" as redis
}

net --> ing
ing --> svcWeb
ing --> svcApi
svcWeb --> web1
svcWeb --> web2
svcApi --> api1
api1 --> pg
api1 --> redis
worker --> redis
@enduml`,
  },
  {
    id: 'component-cicd',
    name: 'Component — CI/CD pipeline',
    filename: 'cicd-pipeline.puml',
    description: 'Source → build → test → deploy stages.',
    category: 'devops',
    source: `@startuml cicd-pipeline
title CI/CD Pipeline

actor Developer
[Git Repository] as git
[GitHub Actions] as ci

package "Pipeline" {
  [Lint] as lint
  [Unit Tests] as ut
  [Build Image] as build
  [Push to Registry] as push
  [Deploy to Staging] as staging
  [Smoke Tests] as smoke
  [Deploy to Prod] as prod
}

cloud "Container Registry" as reg
node "Staging Cluster" as stg
node "Production Cluster" as pcluster

Developer --> git : git push
git --> ci : webhook
ci --> lint
lint --> ut
ut --> build
build --> push
push --> reg
reg --> staging
staging --> stg
stg --> smoke
smoke --> prod
prod --> pcluster
@enduml`,
  },
  {
    id: 'component-docker-stack',
    name: 'Component — Docker stack',
    filename: 'docker-stack.puml',
    description: 'docker-compose service topology.',
    category: 'devops',
    source: `@startuml docker-stack
title Docker Compose Stack

cloud "Internet" as net
node "Reverse Proxy\\n(traefik)" as proxy

package "App Stack" {
  [Frontend\\n(node:20)] as fe
  [Backend\\n(python:3.13)] as be
  database "Postgres 16" as pg
  queue "Redis 7" as redis
  [Background Worker] as worker
}

[Bind Mount\\n./data] as vol

net --> proxy : :443
proxy --> fe : :3000
proxy --> be : :8000
be --> pg
be --> redis
worker --> redis : consume
worker --> pg
pg ..> vol : persists
@enduml`,
  },
  {
    id: 'activity-incident',
    name: 'Activity — incident response',
    filename: 'incident-response.puml',
    description: 'On-call paging + remediation flow.',
    category: 'devops',
    source: `@startuml incident-response
title Incident Response

|Monitoring|
start
:Alert fires (latency > 2s);
:Page on-call via PagerDuty;
|On-call Engineer|
:Acknowledge alert;
if (Production down?) then (yes)
  :Open Slack #incident;
  :Page secondary on-call;
  fork
    :Roll back last deploy;
  fork again
    :Check error tracker (Sentry);
  fork again
    :Check infra metrics;
  end fork
  :Identify root cause;
  if (Resolved?) then (yes)
    :Post status update;
    :Resolve PagerDuty alert;
    |Engineer (later)|
    :Write postmortem;
  else (no)
    :Escalate to engineering manager;
  endif
else (no)
  :Investigate at leisure;
  :Log + close;
endif
stop
@enduml`,
  },
  {
    id: 'activity-deploy',
    name: 'Activity — deploy workflow',
    filename: 'deploy-workflow.puml',
    description: 'Manual approval gate before prod.',
    category: 'devops',
    source: `@startuml deploy-workflow
title Deployment Workflow
start
:Merge PR to main;
:CI runs tests;
if (Tests pass?) then (yes)
  :Build container image;
  :Push to registry;
  :Auto-deploy to staging;
  :Run smoke tests;
  if (Smoke OK?) then (yes)
    :Wait for manual approval;
    if (Approved?) then (yes)
      :Deploy to production;
      :Tag release in git;
      :Notify #releases;
      stop
    else (no)
      :Rollback notification;
      stop
    endif
  else (no)
    :Notify on-call;
    stop
  endif
else (no)
  :Mark PR red;
  :Notify author;
  stop
endif
@enduml`,
  },
  {
    id: 'gantt-thesis',
    name: 'Gantt — bachelor thesis timeline',
    filename: 'thesis-timeline.puml',
    description: '15-week thesis plan with phases and deadlines.',
    category: 'student',
    source: `@startgantt thesis-timeline
title Bachelor Thesis Timeline
Project starts 2026-02-01
saturday are closed
sunday are closed

[Literature review] lasts 21 days
[Define research question] lasts 7 days
[Define research question] starts at [Literature review]'s end

[System design] lasts 14 days
[System design] starts at [Define research question]'s end

[Implementation phase 1] lasts 28 days
[Implementation phase 1] starts at [System design]'s end

[Mid-term presentation] happens at 2026-04-01

[Implementation phase 2] lasts 21 days
[Implementation phase 2] starts at [Implementation phase 1]'s end

[Evaluation + experiments] lasts 14 days
[Evaluation + experiments] starts at [Implementation phase 2]'s end

[Write chapters 1-3] lasts 14 days
[Write chapters 1-3] starts at [Evaluation + experiments]'s end

[Write chapters 4-6] lasts 14 days
[Write chapters 4-6] starts at [Write chapters 1-3]'s end

[Supervisor review] lasts 7 days
[Supervisor review] starts at [Write chapters 4-6]'s end

[Final revision] lasts 7 days
[Final revision] starts at [Supervisor review]'s end

[Submission] happens at 2026-06-15
@endgantt`,
  },
  {
    id: 'gantt-sprint-detail',
    name: 'Gantt — 2-week sprint',
    filename: 'sprint-2w.puml',
    description: 'Story / dev / QA / review breakdown.',
    category: 'devops',
    source: `@startgantt sprint-2w
title 2-Week Sprint
Project starts 2026-05-18
saturday are closed
sunday are closed

[Sprint planning] lasts 1 day
[Story 1 design] lasts 1 day
[Story 1 design] starts at [Sprint planning]'s end
[Story 1 dev] lasts 3 days
[Story 1 dev] starts at [Story 1 design]'s end
[Story 1 QA] lasts 1 day
[Story 1 QA] starts at [Story 1 dev]'s end

[Story 2 design] lasts 2 days
[Story 2 design] starts at [Sprint planning]'s end
[Story 2 dev] lasts 4 days
[Story 2 dev] starts at [Story 2 design]'s end
[Story 2 QA] lasts 1 day
[Story 2 QA] starts at [Story 2 dev]'s end

[Code review] lasts 2 days
[Code review] starts at [Story 2 QA]'s end
[Sprint demo] happens at 2026-05-29
[Retro] happens at 2026-05-29
@endgantt`,
  },
  {
    id: 'mindmap-system-design',
    name: 'Mind map — system design study',
    filename: 'system-design.puml',
    description: 'Capacity / availability / data partitioning checklist.',
    category: 'student',
    source: `@startmindmap
title System Design Study
* System Design
** Functional Reqs
*** Core user stories
*** Edge cases
*** Constraints
** Non-Functional
*** Availability (SLO 99.9%)
*** Latency (p99 < 200ms)
*** Throughput (10k rps)
*** Consistency model
** Capacity Estimation
*** DAU / MAU
*** Reads vs writes
*** Storage growth
*** Bandwidth
** Data Model
*** Tables / collections
*** Indexes
*** Partitioning strategy
*** Hot keys
** API Design
*** REST / GraphQL / gRPC
*** Pagination
*** Rate limiting
** Architecture
*** Load balancer
*** App servers
*** Cache (Redis / Memcached)
*** DB primary + replicas
*** Message queue
** Trade-offs
*** CAP theorem
*** SQL vs NoSQL
*** Push vs pull
@endmindmap`,
  },
  {
    id: 'usecase-user-journey',
    name: 'Use case — user journey',
    filename: 'user-journey.puml',
    description: 'Personas with primary and secondary flows.',
    category: 'student',
    source: `@startuml user-journey
title User Journey — Online Course Platform
left to right direction
actor Student
actor Instructor
actor Admin

rectangle "Course Platform" {
  usecase "Browse catalog" as UC1
  usecase "Enroll in course" as UC2
  usecase "Watch lessons" as UC3
  usecase "Take quiz" as UC4
  usecase "Earn certificate" as UC5
  usecase "Create course" as UC6
  usecase "Upload lessons" as UC7
  usecase "Grade quiz" as UC8
  usecase "Approve course" as UC9
  usecase "Manage payouts" as UC10
}

Student --> UC1
Student --> UC2
Student --> UC3
Student --> UC4
UC4 ..> UC5 : <<extend>>

Instructor --> UC6
Instructor --> UC7
UC6 ..> UC9 : <<include>>
Instructor --> UC8

Admin --> UC9
Admin --> UC10
@enduml`,
  },
];
