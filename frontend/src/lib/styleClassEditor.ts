import type { StyleClass } from '../api/client';
import { STYLE_BLOCK_END, STYLE_BLOCK_START } from '../editor/styleBlocks';
import { isValidClassName, normalizeClassName, STYLE_CLASS_NAME_RE } from './visualModel';

export const STYLE_CLASS_PROPERTIES = [
  'BackgroundColor', 'LineColor', 'FontColor', 'FontName', 'FontSize',
  'LineThickness', 'RoundCorner', 'Padding', 'shadowing',
] as const;

export const STYLE_CLASS_SCOPES = [
  { value: 'classDiagram', label: 'Class' },
  { value: 'sequenceDiagram', label: 'Sequence' },
  { value: 'activityDiagram', label: 'Activity' },
  { value: 'componentDiagram', label: 'Component' },
  { value: 'stateDiagram', label: 'State' },
  { value: 'usecase', label: 'Use case' },
] as const;

const PROPERTY_RE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const knownScopes = new Set(STYLE_CLASS_SCOPES.map(({ value }) => value.toLowerCase()));
const knownProperties = new Set(STYLE_CLASS_PROPERTIES.map(property => property.toLowerCase()));

export const normaliseStyleClassName = normalizeClassName;

export function newStyleClass(name = ''): StyleClass {
  return { name: normaliseStyleClassName(name), declarations: [], scopes: [] };
}

export function validateStyleClasses(classes: StyleClass[]): string[] {
  const errors: string[] = [];
  const names = new Set<string>();
  classes.forEach((styleClass, i) => {
    const name = normaliseStyleClassName(styleClass.name);
    const label = name ? `class "${name}"` : `class ${i + 1}`;
    if (!isValidClassName(name)) errors.push(`class ${i + 1}: name must match ${STYLE_CLASS_NAME_RE.source}`);
    else if (names.has(name)) errors.push(`${label}: duplicate class name`);
    else names.add(name);

    if (!styleClass.declarations.length) errors.push(`${label}: at least one declaration is required`);
    styleClass.declarations.forEach(({ property, value }, j) => {
      const row = `${label}: declaration ${j + 1}`;
      if (!PROPERTY_RE.test(property)) errors.push(`${row}: property must match ${PROPERTY_RE.source}`);
      const trimmed = value.trim();
      if (!trimmed || [...trimmed].length > 200 || /[\r\n{};]/.test(trimmed)) {
        errors.push(`${row}: value must be a nonempty single line of 200 characters or fewer without {, } or ;`);
      }
    });
    for (const scope of styleClass.scopes ?? []) {
      if (!knownScopes.has(scope.toLowerCase())) errors.push(`${label}: unknown scope "${scope}"`);
    }
  });
  return errors;
}

export function classDefinitionWarnings(classes: StyleClass[]): string[] {
  return classes.flatMap(({ name, declarations }) =>
    [...new Set(declarations.map(d => d.property))]
      .filter(property => PROPERTY_RE.test(property) && !knownProperties.has(property.toLowerCase()))
      .map(property => `unknown style property '${property}' in class '${normaliseStyleClassName(name)}'`),
  );
}

/**
 * Class names defined by `<style>` rules in a document (`.pp-name { … }`).
 * Scans selectors only: `<<pp-name>>` references are not definitions, and the
 * emitted `hide <<pp-…>> stereotype` lines must not count. Lowercase `pp-`
 * prefix only, matching the server's reference scan.
 */
export function styleClassesInSource(source?: string): string[] {
  if (!source) return [];
  const uncommented = source.replace(/\/'[\s\S]*?'\/|\/\*[\s\S]*?\*\/|^[^\S\r\n]*'[^\r\n]*/gm, ' ');
  const names = new Set<string>();
  for (const [, sheet] of uncommented.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    const selectors = sheet.replace(/^[^\S\r\n]*(?:hide\b|')[^\r\n]*|<<[\s\S]*?>>/gim, ' ');
    for (const [, name] of selectors.matchAll(/\.pp-([a-z][a-z0-9-]{0,39})\s*\{/g)) names.add(name);
  }
  return [...names];
}

/** Keep an applied class sheet opaque to the visual parser, which cannot round-trip style rules. */
export function splitAppliedClassStyle(source: string): { diagramSource: string; block?: string } {
  const lines = source.split('\n');
  const start = lines.findIndex(line => line.trim() === STYLE_BLOCK_START);
  const end = lines.findIndex((line, i) => i > start && line.trim() === STYLE_BLOCK_END);
  if (start === -1 || end === -1 || lines[start + 1].trim() !== "' PlantPad classes: START") {
    return { diagramSource: source };
  }
  return {
    diagramSource: [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n'),
    block: lines.slice(start + 1, end).join('\n'),
  };
}
