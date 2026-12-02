import type { StyleClass } from '../api/client';
import { classRefs } from './plantumlCodegen';
import { normaliseStyleClassName, STYLE_CLASS_SCOPES } from './styleClassEditor';

type Scope = typeof STYLE_CLASS_SCOPES[number]['value'];

function sampleScope({ scopes }: StyleClass): Scope {
  const declared = new Set(scopes?.map(scope => scope.toLowerCase()));
  return STYLE_CLASS_SCOPES.find(({ value }) => declared.has(value.toLowerCase()))?.value ?? 'classDiagram';
}

function sampleLabel(styleClass: StyleClass, fallback: string): string {
  const name = normaliseStyleClassName(styleClass.name) || fallback;
  const declaration = styleClass.declarations[0];
  const summary = declaration ? ` · ${declaration.property} ${declaration.value.trim()}` : '';
  const compact = summary.length > 64 || styleClass.declarations.length > 1 ? `${summary.slice(0, 64)}…` : summary;
  // Encode text that could terminate a quoted, bracketed, or activity label.
  return `${name}${compact}`.replace(/[\r\n\u2028\u2029]/g, ' ')
    .replace(/["[\];<>\\]/g, char => `<U+${char.charCodeAt(0).toString(16).padStart(4, '0')}>`);
}

export function buildClassPreviewSource(classes: StyleClass[]): string {
  if (!classes.length) return '';
  const samples = classes.map(styleClass => ({ styleClass, scope: sampleScope(styleClass) }));
  let scope: Scope = 'classDiagram';
  let group: typeof samples = [];
  for (const { value } of STYLE_CLASS_SCOPES) {
    const candidates = samples.filter(sample => sample.scope === value);
    if (candidates.length > group.length) {
      scope = value;
      group = candidates;
    }
  }
  const lines = group.map(({ styleClass }, index) => {
    const n = index + 1;
    const label = sampleLabel(styleClass, `Class ${n}`);
    const refs = classRefs({ classes: [styleClass.name] });
    switch (scope) {
      case 'sequenceDiagram': return `participant "${label}" as p${n}${refs}`;
      case 'activityDiagram': return `:${label};${refs}`;
      case 'componentDiagram': return `[${label}] as c${n}${refs}`;
      case 'stateDiagram': return `state "${label}" as s${n}${refs}`;
      case 'usecase': return `usecase "${label}" as u${n}${refs}`;
      default: return `class "${label}"${refs}`;
    }
  });
  return ['@startuml', ...lines, '@enduml'].join('\n');
}
