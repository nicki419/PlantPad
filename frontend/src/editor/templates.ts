export interface DiagramTemplate {
  id: string;
  name: string;
  filename: string;
  description: string;
  source: string;
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'sequence-basic',
    name: 'Sequence — basic',
    filename: 'sequence-basic.puml',
    description: 'Request/response between actor and services.',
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
    source: `@startuml cloud-deployment
!define AWSPuml https://raw.githubusercontent.com/awslabs/aws-icons-for-plantuml/v18.0/dist
<style>
rectangle { BackGroundColor #EEF2FF }
rectangle { LineColor #6366F1 }
</style>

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
];
