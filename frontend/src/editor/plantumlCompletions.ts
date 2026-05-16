import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  type Completion,
  snippet,
} from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

// ── @start / @end blocks ─────────────────────────────────────────────────────
const AT_COMPLETIONS: Completion[] = [
  { label: '@startuml',     type: 'keyword', apply: snippet('@startuml\n${}\n@enduml'),                       detail: 'UML diagram block',       boost: 10 },
  { label: '@enduml',       type: 'keyword',                                                                    detail: 'End UML block' },
  { label: '@startmindmap', type: 'keyword', apply: snippet('@startmindmap\n* ${root}\n${}\n@endmindmap'),     detail: 'Mind map' },
  { label: '@endmindmap',   type: 'keyword',                                                                    detail: 'End mind map' },
  { label: '@startgantt',   type: 'keyword', apply: snippet('@startgantt\n${}\n@endgantt'),                    detail: 'Gantt chart' },
  { label: '@endgantt',     type: 'keyword',                                                                    detail: 'End Gantt' },
  { label: '@startjson',    type: 'keyword', apply: snippet('@startjson\n{\n  ${}\n}\n@endjson'),             detail: 'JSON diagram' },
  { label: '@endjson',      type: 'keyword',                                                                    detail: 'End JSON' },
  { label: '@startyaml',    type: 'keyword', apply: snippet('@startyaml\n${}\n@endyaml'),                     detail: 'YAML diagram' },
  { label: '@endyaml',      type: 'keyword',                                                                    detail: 'End YAML' },
  { label: '@startsalt',    type: 'keyword', apply: snippet('@startsalt\n{\n  ${}\n}\n@endsalt'),             detail: 'Salt UI wireframe' },
  { label: '@endsalt',      type: 'keyword',                                                                    detail: 'End Salt' },
  { label: '@startwbs',     type: 'keyword', apply: snippet('@startwbs\n* ${root}\n${}\n@endwbs'),             detail: 'Work breakdown structure' },
  { label: '@endwbs',       type: 'keyword',                                                                    detail: 'End WBS' },
  { label: '@startmath',    type: 'keyword', apply: snippet('@startmath\n${}\n@endmath'),                     detail: 'Math formula' },
  { label: '@endmath',      type: 'keyword',                                                                    detail: 'End math' },
];

// ── !preprocessor directives ─────────────────────────────────────────────────
const BANG_COMPLETIONS: Completion[] = [
  { label: '!include',      type: 'keyword', apply: snippet('!include ${file}'),                                      detail: 'Include a file' },
  { label: '!include_many', type: 'keyword', apply: snippet('!include_many ${pattern}'),                             detail: 'Include matching files' },
  { label: '!include_once', type: 'keyword', apply: snippet('!include_once ${file}'),                                detail: 'Include file once' },
  { label: '!theme',        type: 'keyword', apply: snippet('!theme ${theme}'),                                       detail: 'Set theme' },
  { label: '!define',       type: 'keyword', apply: snippet('!define ${MACRO}(${params}) ${body}'),                   detail: 'Define a macro' },
  { label: '!undef',        type: 'keyword', apply: snippet('!undef ${MACRO}'),                                       detail: 'Undefine a macro' },
  { label: '!pragma',       type: 'keyword', apply: snippet('!pragma ${option} ${value}'),                            detail: 'Set pragma' },
  { label: '!if',           type: 'keyword', apply: snippet('!if (${condition})\n  ${}\n!endif'),                     detail: 'Conditional block' },
  { label: '!else',         type: 'keyword',                                                                           detail: 'Else branch' },
  { label: '!elseif',       type: 'keyword', apply: snippet('!elseif (${condition})'),                                detail: 'Else-if branch' },
  { label: '!endif',        type: 'keyword',                                                                           detail: 'End conditional' },
  { label: '!ifdef',        type: 'keyword', apply: snippet('!ifdef ${MACRO}\n  ${}\n!endif'),                        detail: 'If macro defined' },
  { label: '!ifndef',       type: 'keyword', apply: snippet('!ifndef ${MACRO}\n  ${}\n!endif'),                       detail: 'If macro not defined' },
  { label: '!procedure',    type: 'keyword', apply: snippet('!procedure ${name}(${params})\n  ${}\n!endprocedure'),   detail: 'Define procedure' },
  { label: '!endprocedure', type: 'keyword',                                                                           detail: 'End procedure' },
  { label: '!function',     type: 'keyword', apply: snippet('!function ${name}(${params})\n  !return ${value}\n!endfunction'), detail: 'Define function' },
  { label: '!endfunction',  type: 'keyword',                                                                           detail: 'End function' },
  { label: '!return',       type: 'keyword', apply: snippet('!return ${value}'),                                      detail: 'Return value' },
  { label: '!log',          type: 'keyword', apply: snippet('!log ${message}'),                                       detail: 'Log message' },
];

// ── stdlib !include <...> paths ───────────────────────────────────────────────
const STDLIB_PATHS: Completion[] = [
  // C4
  { label: 'c4/C4_Context.puml',    type: 'module', detail: 'C4 Context  — Person, System, Rel' },
  { label: 'c4/C4_Container.puml',  type: 'module', detail: 'C4 Container — Container, ContainerDb' },
  { label: 'c4/C4_Component.puml',  type: 'module', detail: 'C4 Component' },
  { label: 'c4/C4_Dynamic.puml',    type: 'module', detail: 'C4 Dynamic' },
  { label: 'c4/C4_Deployment.puml', type: 'module', detail: 'C4 Deployment' },
  { label: 'c4/C4_Sequence.puml',   type: 'module', detail: 'C4 Sequence' },
  // AWS
  { label: 'awslib20/AWSCommon.puml',                                      type: 'module', detail: 'AWS — required base' },
  { label: 'awslib20/Compute/Lambda.puml',                                 type: 'module', detail: 'AWS Lambda' },
  { label: 'awslib20/Compute/EC2.puml',                                    type: 'module', detail: 'AWS EC2' },
  { label: 'awslib20/Compute/ECS.puml',                                    type: 'module', detail: 'AWS ECS' },
  { label: 'awslib20/Compute/EKS.puml',                                    type: 'module', detail: 'AWS EKS' },
  { label: 'awslib20/Compute/Fargate.puml',                                type: 'module', detail: 'AWS Fargate' },
  { label: 'awslib20/Database/RDS.puml',                                   type: 'module', detail: 'AWS RDS' },
  { label: 'awslib20/Database/DynamoDB.puml',                              type: 'module', detail: 'AWS DynamoDB' },
  { label: 'awslib20/Database/ElastiCache.puml',                           type: 'module', detail: 'AWS ElastiCache' },
  { label: 'awslib20/Database/Aurora.puml',                                type: 'module', detail: 'AWS Aurora' },
  { label: 'awslib20/NetworkingContentDelivery/APIGateway.puml',           type: 'module', detail: 'AWS API Gateway' },
  { label: 'awslib20/NetworkingContentDelivery/CloudFront.puml',           type: 'module', detail: 'AWS CloudFront' },
  { label: 'awslib20/NetworkingContentDelivery/ElasticLoadBalancing.puml', type: 'module', detail: 'AWS ELB' },
  { label: 'awslib20/NetworkingContentDelivery/VPC.puml',                  type: 'module', detail: 'AWS VPC' },
  { label: 'awslib20/NetworkingContentDelivery/Route53.puml',              type: 'module', detail: 'AWS Route 53' },
  { label: 'awslib20/Storage/S3.puml',                                     type: 'module', detail: 'AWS S3' },
  { label: 'awslib20/Storage/EFS.puml',                                    type: 'module', detail: 'AWS EFS' },
  { label: 'awslib20/ManagementGovernance/CloudWatch.puml',                type: 'module', detail: 'AWS CloudWatch' },
  { label: 'awslib20/ManagementGovernance/CloudFormation.puml',            type: 'module', detail: 'AWS CloudFormation' },
  { label: 'awslib20/SecurityIdentityCompliance/IAM.puml',                 type: 'module', detail: 'AWS IAM' },
  { label: 'awslib20/SecurityIdentityCompliance/Cognito.puml',             type: 'module', detail: 'AWS Cognito' },
  { label: 'awslib20/ApplicationIntegration/SQS.puml',                    type: 'module', detail: 'AWS SQS' },
  { label: 'awslib20/ApplicationIntegration/SNS.puml',                    type: 'module', detail: 'AWS SNS' },
  { label: 'awslib20/ApplicationIntegration/StepFunctions.puml',          type: 'module', detail: 'AWS Step Functions' },
  { label: 'awslib20/ApplicationIntegration/EventBridge.puml',            type: 'module', detail: 'AWS EventBridge' },
  { label: 'awslib20/MachineLearning/SageMaker.puml',                     type: 'module', detail: 'AWS SageMaker' },
  { label: 'awslib20/MachineLearning/Rekognition.puml',                   type: 'module', detail: 'AWS Rekognition' },
  // Azure
  { label: 'azure/AzureCommon.puml',                    type: 'module', detail: 'Azure — required base' },
  { label: 'azure/Compute/AzureAppService.puml',        type: 'module', detail: 'Azure App Service' },
  { label: 'azure/Compute/AzureFunction.puml',          type: 'module', detail: 'Azure Functions' },
  { label: 'azure/Compute/AzureKubernetesService.puml', type: 'module', detail: 'Azure AKS' },
  { label: 'azure/Compute/AzureVirtualMachine.puml',    type: 'module', detail: 'Azure VM' },
  { label: 'azure/Databases/AzureCosmosDb.puml',        type: 'module', detail: 'Azure Cosmos DB' },
  { label: 'azure/Databases/AzureSqlDatabase.puml',     type: 'module', detail: 'Azure SQL Database' },
  { label: 'azure/Storage/AzureBlobStorage.puml',       type: 'module', detail: 'Azure Blob Storage' },
  { label: 'azure/Storage/AzureDataLakeStorage.puml',   type: 'module', detail: 'Azure Data Lake' },
  { label: 'azure/Networking/AzureAPIManagement.puml',  type: 'module', detail: 'Azure API Management' },
  { label: 'azure/Networking/AzureLoadBalancer.puml',   type: 'module', detail: 'Azure Load Balancer' },
  { label: 'azure/Identity/AzureActiveDirectory.puml',  type: 'module', detail: 'Azure Active Directory' },
  { label: 'azure/Integration/AzureServiceBus.puml',    type: 'module', detail: 'Azure Service Bus' },
  { label: 'azure/Integration/AzureEventHub.puml',      type: 'module', detail: 'Azure Event Hub' },
  { label: 'azure/Devops/AzureDevOps.puml',             type: 'module', detail: 'Azure DevOps' },
  // GCP
  { label: 'gcp/GCPCommon.puml', type: 'module', detail: 'GCP — required base' },
  // ArchiMate
  { label: 'archimate/Archimate.puml', type: 'module', detail: 'ArchiMate notation' },
  // Tupadr3
  { label: 'tupadr3/common.puml',               type: 'module', detail: 'Tupadr3 — base' },
  { label: 'tupadr3/devicons/Angular.puml',     type: 'module', detail: 'Angular icon' },
  { label: 'tupadr3/devicons/Docker.puml',      type: 'module', detail: 'Docker icon' },
  { label: 'tupadr3/devicons/Python.puml',      type: 'module', detail: 'Python icon' },
  { label: 'tupadr3/devicons/React.puml',       type: 'module', detail: 'React icon' },
  { label: 'tupadr3/devicons/NodeJS.puml',      type: 'module', detail: 'NodeJS icon' },
  { label: 'tupadr3/font-awesome-5/server.puml',   type: 'module', detail: 'Font Awesome: server' },
  { label: 'tupadr3/font-awesome-5/database.puml', type: 'module', detail: 'Font Awesome: database' },
  { label: 'tupadr3/font-awesome-5/user.puml',     type: 'module', detail: 'Font Awesome: user' },
  { label: 'tupadr3/font-awesome-5/cloud.puml',    type: 'module', detail: 'Font Awesome: cloud' },
  { label: 'tupadr3/font-awesome-5/lock.puml',     type: 'module', detail: 'Font Awesome: lock' },
  // Logos
  { label: 'logos/react.puml',      type: 'module', detail: 'React logo' },
  { label: 'logos/python.puml',     type: 'module', detail: 'Python logo' },
  { label: 'logos/typescript.puml', type: 'module', detail: 'TypeScript logo' },
  { label: 'logos/javascript.puml', type: 'module', detail: 'JavaScript logo' },
  { label: 'logos/docker.puml',     type: 'module', detail: 'Docker logo' },
  { label: 'logos/kubernetes.puml', type: 'module', detail: 'Kubernetes logo' },
  { label: 'logos/nodejs.puml',     type: 'module', detail: 'Node.js logo' },
  { label: 'logos/go.puml',         type: 'module', detail: 'Go logo' },
  { label: 'logos/github.puml',     type: 'module', detail: 'GitHub logo' },
  { label: 'logos/postgresql.puml', type: 'module', detail: 'PostgreSQL logo' },
  { label: 'logos/mongodb.puml',    type: 'module', detail: 'MongoDB logo' },
  { label: 'logos/redis.puml',      type: 'module', detail: 'Redis logo' },
  { label: 'logos/nginx.puml',      type: 'module', detail: 'Nginx logo' },
];

// ── skinparam property keys ───────────────────────────────────────────────────
const SKINPARAM_KEYS: Completion[] = [
  { label: 'backgroundColor',               type: 'property', detail: 'Diagram background color' },
  { label: 'ArrowColor',                    type: 'property', detail: 'Arrow color' },
  { label: 'ArrowFontColor',                type: 'property', detail: 'Arrow label color' },
  { label: 'ArrowFontSize',                 type: 'property', detail: 'Arrow label size' },
  { label: 'ArrowThickness',                type: 'property', detail: 'Arrow stroke width' },
  { label: 'ActorBackgroundColor',          type: 'property', detail: 'Actor fill' },
  { label: 'ActorBorderColor',              type: 'property', detail: 'Actor border' },
  { label: 'ActorFontColor',                type: 'property', detail: 'Actor text' },
  { label: 'ActorFontSize',                 type: 'property', detail: 'Actor font size' },
  { label: 'ClassBackgroundColor',          type: 'property', detail: 'Class fill' },
  { label: 'ClassBorderColor',              type: 'property', detail: 'Class border' },
  { label: 'ClassFontColor',                type: 'property', detail: 'Class text' },
  { label: 'ClassFontSize',                 type: 'property', detail: 'Class font size' },
  { label: 'ClassHeaderBackgroundColor',    type: 'property', detail: 'Class header fill' },
  { label: 'ClassAttributeBackgroundColor', type: 'property', detail: 'Class attribute fill' },
  { label: 'ComponentBackgroundColor',      type: 'property', detail: 'Component fill' },
  { label: 'ComponentBorderColor',          type: 'property', detail: 'Component border' },
  { label: 'ComponentFontColor',            type: 'property', detail: 'Component text' },
  { label: 'DatabaseBackgroundColor',       type: 'property', detail: 'Database fill' },
  { label: 'DatabaseBorderColor',           type: 'property', detail: 'Database border' },
  { label: 'DefaultFontColor',              type: 'property', detail: 'Default text color' },
  { label: 'DefaultFontName',               type: 'property', detail: 'Default font family' },
  { label: 'DefaultFontSize',               type: 'property', detail: 'Default font size' },
  { label: 'DefaultTextAlignment',          type: 'property', detail: 'left / center / right' },
  { label: 'FontColor',                     type: 'property', detail: 'Font color' },
  { label: 'FontName',                      type: 'property', detail: 'Font family' },
  { label: 'FontSize',                      type: 'property', detail: 'Font size' },
  { label: 'monochrome',                    type: 'property', detail: 'true / false / reverse' },
  { label: 'handwritten',                   type: 'property', detail: 'Handwritten style (true/false)' },
  { label: 'linetype',                      type: 'property', detail: 'ortho / polyline / curved' },
  { label: 'nodesep',                       type: 'property', detail: 'Node separation' },
  { label: 'ranksep',                       type: 'property', detail: 'Rank separation' },
  { label: 'padding',                       type: 'property', detail: 'Internal padding' },
  { label: 'roundCorner',                   type: 'property', detail: 'Corner radius' },
  { label: 'dpi',                           type: 'property', detail: 'Output resolution' },
  { label: 'Shadowing',                     type: 'property', detail: 'true / false' },
  { label: 'NoteBorderColor',               type: 'property', detail: 'Note border' },
  { label: 'NoteBackgroundColor',           type: 'property', detail: 'Note fill' },
  { label: 'NoteFontColor',                 type: 'property', detail: 'Note text' },
  { label: 'NoteFontSize',                  type: 'property', detail: 'Note font size' },
  { label: 'PackageBackgroundColor',        type: 'property', detail: 'Package fill' },
  { label: 'PackageBorderColor',            type: 'property', detail: 'Package border' },
  { label: 'ParticipantBackgroundColor',    type: 'property', detail: 'Participant fill' },
  { label: 'ParticipantBorderColor',        type: 'property', detail: 'Participant border' },
  { label: 'ParticipantFontColor',          type: 'property', detail: 'Participant text' },
  { label: 'SequenceArrowThickness',        type: 'property', detail: 'Sequence arrow width' },
  { label: 'SequenceBoxBackgroundColor',    type: 'property', detail: 'Sequence box fill' },
  { label: 'SequenceBoxBorderColor',        type: 'property', detail: 'Sequence box border' },
  { label: 'SequenceGroupBackgroundColor',  type: 'property', detail: 'Group header fill' },
  { label: 'SequenceGroupBorderColor',      type: 'property', detail: 'Group border' },
  { label: 'SequenceGroupFontColor',        type: 'property', detail: 'Group font' },
  { label: 'SequenceLifeLineBorderColor',   type: 'property', detail: 'Lifeline border' },
  { label: 'SequenceLifeLineBackgroundColor', type: 'property', detail: 'Lifeline fill' },
  { label: 'TitleFontColor',                type: 'property', detail: 'Title text' },
  { label: 'TitleFontName',                 type: 'property', detail: 'Title font' },
  { label: 'TitleFontSize',                 type: 'property', detail: 'Title size' },
  { label: 'TitleBackgroundColor',          type: 'property', detail: 'Title background' },
  { label: 'TitleBorderRoundCorner',        type: 'property', detail: 'Title corner radius' },
  { label: 'TitleBorderThickness',          type: 'property', detail: 'Title border width' },
];

// ── general keywords with snippet templates ───────────────────────────────────
const KEYWORD_COMPLETIONS: Completion[] = [
  // Diagram-level
  { label: 'title',    type: 'keyword', apply: snippet('title ${Diagram Title}'),                          detail: 'Diagram title' },
  { label: 'caption',  type: 'keyword', apply: snippet('caption ${caption}'),                              detail: 'Diagram caption' },
  { label: 'header',   type: 'keyword', apply: snippet('header\n${header text}\nendheader'),               detail: 'Page header block' },
  { label: 'footer',   type: 'keyword', apply: snippet('footer\n${footer text}\nendfooter'),               detail: 'Page footer block' },
  { label: 'legend',   type: 'keyword', apply: snippet('legend right\n${}\nendlegend'),                    detail: 'Legend block' },
  { label: 'endlegend',type: 'keyword',                                                                     detail: 'End legend' },
  { label: 'scale',    type: 'keyword', apply: snippet('scale ${1.5}'),                                    detail: 'Scale output (e.g. 1.5, 800 width)' },
  { label: 'skinparam',type: 'keyword', apply: snippet('skinparam ${key} ${value}'),                       detail: 'Style property' },
  { label: 'hide',     type: 'keyword', apply: snippet('hide ${element}'),                                 detail: 'Hide element / stereotype' },
  { label: 'show',     type: 'keyword', apply: snippet('show ${element}'),                                 detail: 'Show element' },
  { label: 'newpage',  type: 'keyword',                                                                     detail: 'Page break' },
  { label: 'together', type: 'keyword', apply: snippet('together {\n  ${}\n}'),                            detail: 'Group together' },
  { label: 'allow_mixing',              type: 'keyword',                                                   detail: 'Allow mixed diagram types' },
  { label: 'left to right direction',   type: 'keyword',                                                   detail: 'Layout left-to-right' },
  { label: 'top to bottom direction',   type: 'keyword',                                                   detail: 'Layout top-to-bottom' },

  // Sequence — participants
  { label: 'actor',       type: 'keyword', apply: snippet('actor "${Name}" as ${alias}'),                 detail: 'Sequence actor' },
  { label: 'participant', type: 'keyword', apply: snippet('participant "${Name}" as ${alias}'),            detail: 'Sequence participant' },
  { label: 'boundary',    type: 'keyword', apply: snippet('boundary "${Name}" as ${alias}'),              detail: 'Sequence boundary' },
  { label: 'control',     type: 'keyword', apply: snippet('control "${Name}" as ${alias}'),               detail: 'Sequence control' },
  { label: 'entity',      type: 'keyword', apply: snippet('entity "${Name}" as ${alias}'),                detail: 'Sequence entity' },
  { label: 'database',    type: 'keyword', apply: snippet('database "${Name}" as ${alias}'),              detail: 'Database (sequence / component)' },
  { label: 'collections', type: 'keyword', apply: snippet('collections "${Name}" as ${alias}'),           detail: 'Sequence collections' },
  { label: 'queue',       type: 'keyword', apply: snippet('queue "${Name}" as ${alias}'),                 detail: 'Sequence queue' },
  { label: 'autonumber',  type: 'keyword',                                                                  detail: 'Auto-number arrows' },
  { label: 'activate',    type: 'keyword', apply: snippet('activate ${participant}'),                     detail: 'Activate lifeline' },
  { label: 'deactivate',  type: 'keyword', apply: snippet('deactivate ${participant}'),                   detail: 'Deactivate lifeline' },
  { label: 'destroy',     type: 'keyword', apply: snippet('destroy ${participant}'),                      detail: 'Destroy participant' },

  // Notes
  { label: 'note left',    type: 'keyword', apply: snippet('note left\n  ${note text}\nend note'),          detail: 'Note (left side)' },
  { label: 'note right',   type: 'keyword', apply: snippet('note right\n  ${note text}\nend note'),         detail: 'Note (right side)' },
  { label: 'note over',    type: 'keyword', apply: snippet('note over ${participant}\n  ${note text}\nend note'), detail: 'Note over participant' },
  { label: 'note left of', type: 'keyword', apply: snippet('note left of ${participant}: ${text}'),        detail: 'Inline note (left)' },
  { label: 'note right of',type: 'keyword', apply: snippet('note right of ${participant}: ${text}'),       detail: 'Inline note (right)' },
  { label: 'end note',     type: 'keyword',                                                                  detail: 'End multi-line note' },

  // Sequence groups
  { label: 'group',    type: 'keyword', apply: snippet('group ${label}\n  ${}\nend'),                                              detail: 'Sequence group' },
  { label: 'loop',     type: 'keyword', apply: snippet('loop ${condition}\n  ${}\nend'),                                           detail: 'Loop group' },
  { label: 'alt',      type: 'keyword', apply: snippet('alt ${happy path}\n  ${}\nelse ${error path}\n  ${}\nend'),                detail: 'Alt group' },
  { label: 'else',     type: 'keyword',                                                                                             detail: 'Else branch (in alt/loop)' },
  { label: 'opt',      type: 'keyword', apply: snippet('opt ${condition}\n  ${}\nend'),                                            detail: 'Optional group' },
  { label: 'par',      type: 'keyword', apply: snippet('par ${thread 1}\n  ${}\nelse ${thread 2}\n  ${}\nend'),                    detail: 'Parallel' },
  { label: 'break',    type: 'keyword', apply: snippet('break ${condition}\n  ${}\nend'),                                          detail: 'Break group' },
  { label: 'critical', type: 'keyword', apply: snippet('critical\n  ${}\nend'),                                                    detail: 'Critical section' },
  { label: 'ref over', type: 'keyword', apply: snippet('ref over ${participant}: ${reference}'),                                   detail: 'Sequence ref' },
  { label: 'box',      type: 'keyword', apply: snippet('box "${Box Label}"\n  ${}\nend box'),                                      detail: 'Sequence box' },
  { label: 'end box',  type: 'keyword',                                                                                             detail: 'End sequence box' },
  { label: 'divider',  type: 'keyword', apply: snippet('== ${section label} =='),                                                  detail: 'Sequence divider' },
  { label: 'hide footbox', type: 'keyword',                                                                                         detail: 'Hide footer box' },

  // Class diagram
  { label: 'class',      type: 'keyword', apply: snippet('class ${ClassName} {\n  ${+field}: ${Type}\n}'),        detail: 'Class' },
  { label: 'abstract',   type: 'keyword', apply: snippet('abstract class ${ClassName} {\n  ${}\n}'),              detail: 'Abstract class' },
  { label: 'interface',  type: 'keyword', apply: snippet('interface ${Name} {\n  ${+method()}: ${void}\n}'),      detail: 'Interface' },
  { label: 'enum',       type: 'keyword', apply: snippet('enum ${Name} {\n  ${VALUE}\n}'),                        detail: 'Enum' },
  { label: 'annotation', type: 'keyword', apply: snippet('annotation ${Name}'),                                   detail: 'Annotation' },
  { label: 'namespace',  type: 'keyword', apply: snippet('namespace ${com.example} {\n  ${}\n}'),                 detail: 'Namespace' },
  { label: 'package',    type: 'keyword', apply: snippet('package "${Package Name}" {\n  ${}\n}'),                detail: 'Package' },

  // Activity / flowchart
  { label: 'start',     type: 'keyword',                                                                           detail: 'Activity start' },
  { label: 'stop',      type: 'keyword',                                                                           detail: 'Activity stop' },
  { label: 'end',       type: 'keyword',                                                                           detail: 'Activity end / end group' },
  { label: 'detach',    type: 'keyword',                                                                           detail: 'Detach flow' },
  { label: 'kill',      type: 'keyword',                                                                           detail: 'Kill flow' },
  { label: 'fork',      type: 'keyword', apply: snippet('fork\n  ${}\nfork again\n  ${}\nend fork'),              detail: 'Fork parallel flows' },
  { label: 'if',        type: 'keyword', apply: snippet('if (${condition}?) then (${yes})\n  ${}\nelse (${no})\n  ${}\nendif'), detail: 'If/else branch' },
  { label: 'while',     type: 'keyword', apply: snippet('while (${condition}?) is (${yes})\n  ${}\nendwhile (${no})'),         detail: 'While loop' },
  { label: 'switch',    type: 'keyword', apply: snippet('switch (${input})\ncase (${value1})\n  ${}\ncase (${value2})\n  ${}\nendswitch'), detail: 'Switch' },
  { label: 'partition', type: 'keyword', apply: snippet('partition "${Partition}" {\n  ${}\n}'),                  detail: 'Activity partition' },

  // State
  { label: 'state', type: 'keyword', apply: snippet('state "${State Name}" as ${alias}'),                         detail: 'State node' },

  // Component / deployment
  { label: 'component', type: 'keyword', apply: snippet('component "${Name}"'),                                   detail: 'Component' },
  { label: 'node',      type: 'keyword', apply: snippet('node "${Name}"'),                                        detail: 'Deployment node' },
  { label: 'cloud',     type: 'keyword', apply: snippet('cloud "${Name}"'),                                       detail: 'Cloud' },
  { label: 'storage',   type: 'keyword', apply: snippet('storage "${Name}"'),                                     detail: 'Storage' },
  { label: 'artifact',  type: 'keyword', apply: snippet('artifact "${Name}"'),                                    detail: 'Artifact' },
  { label: 'frame',     type: 'keyword', apply: snippet('frame "${Name}" {\n  ${}\n}'),                           detail: 'Frame' },
  { label: 'folder',    type: 'keyword', apply: snippet('folder "${Name}" {\n  ${}\n}'),                          detail: 'Folder' },
  { label: 'rectangle', type: 'keyword', apply: snippet('rectangle "${Name}"'),                                   detail: 'Rectangle' },
  { label: 'usecase',   type: 'keyword', apply: snippet('(${Use Case Name})'),                                    detail: 'Use case' },
  { label: 'person',    type: 'keyword', apply: snippet('person "${Name}"'),                                      detail: 'Person (use case / deployment)' },

  // C4 macros
  { label: 'Person',    type: 'keyword', apply: snippet('Person(${id}, "${Name}", "${Description}")'),            detail: 'C4 Person' },
  { label: 'System',    type: 'keyword', apply: snippet('System(${id}, "${Name}", "${Description}")'),            detail: 'C4 System' },
  { label: 'Container', type: 'keyword', apply: snippet('Container(${id}, "${Name}", "${Tech}", "${Description}")'), detail: 'C4 Container' },
  { label: 'Component', type: 'keyword', apply: snippet('Component(${id}, "${Name}", "${Tech}", "${Description}")'), detail: 'C4 Component' },
  { label: 'Rel',       type: 'keyword', apply: snippet('Rel(${from}, ${to}, "${label}")'),                       detail: 'C4 Relationship' },
  { label: 'Rel_D',     type: 'keyword', apply: snippet('Rel_D(${from}, ${to}, "${label}")'),                     detail: 'C4 Rel (down)' },
  { label: 'Rel_U',     type: 'keyword', apply: snippet('Rel_U(${from}, ${to}, "${label}")'),                     detail: 'C4 Rel (up)' },
  { label: 'Rel_L',     type: 'keyword', apply: snippet('Rel_L(${from}, ${to}, "${label}")'),                     detail: 'C4 Rel (left)' },
  { label: 'Rel_R',     type: 'keyword', apply: snippet('Rel_R(${from}, ${to}, "${label}")'),                     detail: 'C4 Rel (right)' },
  { label: 'SHOW_LEGEND', type: 'keyword',                                                                         detail: 'C4 show legend macro' },
];

// ── autocomplete theme matching PlantPad colours ──────────────────────────────
const autocompleteTheme = EditorView.baseTheme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px',
  },
  '.cm-tooltip-autocomplete > ul > li': {
    color: 'var(--text)',
    padding: '3px 10px',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent)',
    color: '#fff',
  },
  '.cm-completionLabel': { color: 'var(--text)' },
  '.cm-completionDetail': { color: 'var(--text-3)', fontStyle: 'italic', marginLeft: '8px' },
  '.cm-completionMatchedText': { textDecoration: 'underline', fontWeight: '600' },
  '.cm-snippet-field': { backgroundColor: 'rgba(194,65,12,0.15)', borderRadius: '2px' },
});

// ── completion source ─────────────────────────────────────────────────────────
function plantumlCompletionSource(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const textBefore = line.text.slice(0, context.pos - line.from);

  // 1. Inside !include <...> → stdlib paths
  const includeAngle = textBefore.match(/!include\s*<([^>]*)$/);
  if (includeAngle) {
    return {
      from: context.pos - includeAngle[1].length,
      options: STDLIB_PATHS,
      validFor: /^[^>]*$/,
    };
  }

  // 2. @... → block starters/enders
  const atPrefix = textBefore.match(/@\w*$/);
  if (atPrefix) {
    return {
      from: context.pos - atPrefix[0].length,
      options: AT_COMPLETIONS,
      validFor: /^@\w*$/,
    };
  }

  // 3. !... → preprocessor directives
  const bangPrefix = textBefore.match(/!\w*$/);
  if (bangPrefix) {
    return {
      from: context.pos - bangPrefix[0].length,
      options: BANG_COMPLETIONS,
      validFor: /^!\w*$/,
    };
  }

  // 4. skinparam <key> on the same line → property names
  const skinparamLine = textBefore.match(/^\s*skinparam\s+(\w*)$/i);
  if (skinparamLine) {
    return {
      from: context.pos - skinparamLine[1].length,
      options: SKINPARAM_KEYS,
      validFor: /^\w*$/,
    };
  }

  // 5. General keywords — need ≥2 chars already typed, or explicit Ctrl+Space
  const word = context.matchBefore(/\w{2,}/);
  if (!word && !context.explicit) return null;

  return {
    from: word ? word.from : context.pos,
    options: KEYWORD_COMPLETIONS,
    validFor: /^\w*$/,
  };
}

// ── exported extension ────────────────────────────────────────────────────────
export const plantumlAutocomplete: Extension = [
  autocompleteTheme,
  autocompletion({ override: [plantumlCompletionSource] }),
];
