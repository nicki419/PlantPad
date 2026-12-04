// ─── Style classes on diagram elements ───────────────────────────────────
//
// An element opts into a named style class by listing it in `classes`. The
// names are bare (no prefix); the source serializes each one as the namespaced
// stereotype token `<<pp-<name>>`. Precedence is fixed by the order of that
// token list: inline colour beats every class, and among classes the first
// one listed on the element wins a property conflict
// (docs/class-based-styles.md §4.5). `classRefs()` in styleClassRefs emits
// the list in this order, before the inline colour, which is what makes the
// rule hold in the rendered diagram.

/** Fixed namespace that keeps class references out of semantic stereotype space. */
export const STYLE_CLASS_PREFIX = 'pp-';

/** Serialized class-name grammar (already normalised to lowercase). */
export const STYLE_CLASS_NAME_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** Any element that can carry style-class references. */
export interface ClassCarrier {
  classes?: string[];
}

/** Trim + lowercase, matching the backend's class-name normalisation. */
export function normalizeClassName(name: string): string {
  return String(name ?? '').trim().toLowerCase();
}

/** True when a normalised name is legal to serialize as `<<pp-name>>`. */
export function isValidClassName(name: string): boolean {
  return STYLE_CLASS_NAME_RE.test(normalizeClassName(name));
}

/** The element's class list, or an empty array when the optional field is absent. */
export function elementClasses(el: ClassCarrier): string[] {
  return el.classes ? [...el.classes] : [];
}

// Empty lists drop the field entirely instead of storing [], so an element
// that never carried classes keeps serializing exactly as it did before.
function withClasses<T extends ClassCarrier>(el: T, classes: string[]): T {
  if (classes.length === 0 && el.classes === undefined) return el;
  const next = { ...el };
  if (classes.length === 0) delete next.classes;
  else next.classes = classes;
  return next;
}

/** Replace the class list: normalise, drop empties, de-dupe, keep first-seen order. */
export function setClasses<T extends ClassCarrier>(el: T, names: readonly string[]): T {
  const seen = new Set<string>();
  const classes: string[] = [];
  for (const raw of names ?? []) {
    const name = normalizeClassName(raw);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    classes.push(name);
  }
  return withClasses(el, classes);
}

/** Append a class if absent; no-op (same object) when already present. */
export function addClass<T extends ClassCarrier>(el: T, name: string): T {
  const normalised = normalizeClassName(name);
  if (!normalised) return el;
  if (hasClass(el, normalised)) return el;
  return withClasses(el, [...elementClasses(el), normalised]);
}

/** Remove a class if present; removing the last one drops the field. */
export function removeClass<T extends ClassCarrier>(el: T, name: string): T {
  const normalised = normalizeClassName(name);
  if (!normalised) return el;
  const next = elementClasses(el).filter((existing) => normalizeClassName(existing) !== normalised);
  if (next.length === elementClasses(el).length) return el;
  return withClasses(el, next);
}

/** True when the element lists the given class (case-insensitive). */
export function hasClass(el: ClassCarrier, name: string): boolean {
  const normalised = normalizeClassName(name);
  if (!normalised) return false;
  return elementClasses(el).some((existing) => normalizeClassName(existing) === normalised);
}

/**
 * Whether this element kind can carry class references in PlantUML output.
 * Gantt tasks, C4 macros, non-action activity nodes and start/stop states
 * have no valid stereotype slot (docs/class-based-styles.md §4.3, §9).
 */
export function isClassCapable(el: { kind?: string }): boolean {
  const kind = el.kind;
  if (!kind) return false; // gantt tasks have no `kind`
  if (kind === 'person' || kind === 'system' || kind === 'container') return false; // C4 macros
  if (kind === 'start' || kind === 'stop') return false; // activity + state terminators
  if (kind === 'decision' || kind === 'merge' || kind === 'note') return false; // activity-only kinds
  return true;
}

/**
 * Normalised, de-duplicated, order-preserving class names that are safe to
 * serialize. Malformed names are skipped rather than injected into the
 * stereotype token; callers surface them through `classReferenceWarnings`.
 */
export function emittableClassNames(el: ClassCarrier): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!STYLE_CLASS_NAME_RE.test(name) || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/** Class names the element references but that are not defined in the active style. */
export function unresolvedClasses(el: ClassCarrier, known: Iterable<string>): string[] {
  const knownNames = new Set<string>();
  for (const name of known) knownNames.add(normalizeClassName(name));
  const seen = new Set<string>();
  const unresolved: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!name || !STYLE_CLASS_NAME_RE.test(name) || knownNames.has(name) || seen.has(name)) continue;
    seen.add(name);
    unresolved.push(name);
  }
  return unresolved;
}

/** Class names that violate the serialized grammar and are therefore not emitted. */
export function invalidClassNames(el: ClassCarrier): string[] {
  const seen = new Set<string>();
  const invalid: string[] = [];
  for (const raw of elementClasses(el)) {
    const name = normalizeClassName(raw);
    if (!name || STYLE_CLASS_NAME_RE.test(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    invalid.push(name);
  }
  return invalid;
}

/**
 * Warnings for an element's class references, in the wording the backend uses
 * for document-level scans. Unknown classes warn and are ignored; they never
 * fail the render (docs/class-based-styles.md §4.6).
 */
export function classReferenceWarnings(el: ClassCarrier, known: Iterable<string>): string[] {
  const warnings = invalidClassNames(el).map(
    (name) => `invalid style class '${name}' ignored (names must match ^[a-z][a-z0-9-]{0,39}$)`,
  );
  for (const name of unresolvedClasses(el, known)) {
    warnings.push(`unresolved style class '${name}' (no definition in the active style)`);
  }
  return warnings;
}
