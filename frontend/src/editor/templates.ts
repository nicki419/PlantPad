export interface DiagramTemplate {
  id: string;
  name: string;
  filename: string;
  description: string;
  source: string;
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'class-domain',
    name: 'Domain class model',
    filename: 'domain-model.puml',
    description: 'Starter class diagram for entities and relationships.',
    source: `@startuml domain-model\ntitle Domain Model\nclass Customer {\n  +id: UUID\n  +email: String\n}\nclass Order {\n  +id: UUID\n  +total(): Money\n}\nCustomer "1" -- "0..*" Order : places >\n@enduml`,
  },
  {
    id: 'sequence-flow',
    name: 'Sequence flow',
    filename: 'sequence-flow.puml',
    description: 'Request/response interaction between actor and systems.',
    source: `@startuml sequence-flow\nactor User\nparticipant Web\nparticipant API\ndatabase DB\nUser -> Web: Submit request\nWeb -> API: POST /action\nAPI -> DB: persist\nDB --> API: ok\nAPI --> Web: response\nWeb --> User: confirmation\n@enduml`,
  },
  {
    id: 'component-map',
    name: 'Component map',
    filename: 'component-map.puml',
    description: 'Service/component topology for architecture docs.',
    source: `@startuml component-map\ntitle Component Map\n[Frontend] --> [API]\n[API] --> [Worker]\n[API] --> database PostgreSQL\n[Worker] --> queue Redis\n@enduml`,
  },
];
