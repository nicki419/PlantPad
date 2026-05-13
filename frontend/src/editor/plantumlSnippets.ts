export const PLANTUML_SNIPPETS = {
  class: `@startuml\nclass Example {\n  +id: UUID\n}\n@enduml`,
  sequence: `@startuml\nactor User\nUser -> System: Request\nSystem --> User: Response\n@enduml`,
  component: `@startuml\n[Web] --> [API]\n[API] --> database Postgres\n@enduml`,
} as const;
