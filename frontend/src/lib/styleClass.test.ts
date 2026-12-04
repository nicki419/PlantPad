import { describe, expect, it } from 'vitest';
import {
  addClass,
  classReferenceWarnings,
  elementClasses,
  emittableClassNames,
  hasClass,
  invalidClassNames,
  isClassCapable,
  isValidClassName,
  normalizeClassName,
  removeClass,
  setClasses,
  unresolvedClasses,
} from './styleClassModel';

/** Minimal element shape the helpers operate on. */
interface SequenceParticipant {
  id: string;
  kind: string;
  name: string;
  classes?: string[];
}

function participant(): SequenceParticipant {
  return { id: 'p1', kind: 'participant', name: 'Alice' };
}

describe('element class list field', () => {
  it('is optional and stays absent for existing elements', () => {
    const el = participant();
    expect(el.classes).toBeUndefined();
    expect(elementClasses(el)).toEqual([]);
    expect(hasClass(el, 'warn')).toBe(false);
  });

  it('is dropped again when the last class is removed', () => {
    const withOne = addClass(participant(), 'warn');
    expect(withOne.classes).toEqual(['warn']);

    const emptied = removeClass(withOne, 'warn');
    expect(emptied.classes).toBeUndefined();
    expect('classes' in emptied).toBe(false);
  });

  it('setClasses([]) leaves an untouched element on the same object', () => {
    const el = participant();
    expect(setClasses(el, [])).toBe(el);
    expect(setClasses(addClass(el, 'warn'), [])).not.toBe(el);
  });
});

describe('addClass / removeClass / hasClass', () => {
  it('appends in call order and is case-insensitive', () => {
    let el = participant();
    el = addClass(el, 'Warn');
    el = addClass(el, 'muted');
    expect(el.classes).toEqual(['warn', 'muted']);
    expect(hasClass(el, 'WARN')).toBe(true);
    expect(hasClass(el, ' muted ')).toBe(true);
  });

  it('is a no-op for duplicates and empty names', () => {
    const el = addClass(participant(), 'warn');
    expect(addClass(el, 'WARN')).toBe(el);
    expect(addClass(el, '   ')).toBe(el);
    expect(removeClass(el, 'missing')).toBe(el);
  });

  it('keeps the remaining order when a middle class is removed', () => {
    let el = setClasses(participant(), ['warn', 'muted', 'accent']);
    el = removeClass(el, 'muted');
    expect(el.classes).toEqual(['warn', 'accent']);
  });
});

describe('setClasses', () => {
  it('normalises, drops empties, de-dupes and keeps first-seen order', () => {
    const el = setClasses(participant(), [' Warn ', '', 'MUTED', 'warn', 'accent']);
    expect(el.classes).toEqual(['warn', 'muted', 'accent']);
  });

  it('does not mutate the input element or array', () => {
    const el = participant();
    const names = ['warn'];
    const next = setClasses(el, names);
    expect(el.classes).toBeUndefined();
    expect(names).toEqual(['warn']);
    expect(next).not.toBe(el);
  });
});

describe('name validation', () => {
  it('normalises like the backend', () => {
    expect(normalizeClassName('  WarN ')).toBe('warn');
  });

  it('accepts the documented grammar only', () => {
    expect(isValidClassName('warn')).toBe(true);
    expect(isValidClassName('my-class-2')).toBe(true);
    expect(isValidClassName('Warn')).toBe(true); // normalised before checking
    expect(isValidClassName('1abc')).toBe(false);
    expect(isValidClassName('my_class')).toBe(false);
    expect(isValidClassName('')).toBe(false);
    expect(isValidClassName('a'.repeat(41))).toBe(false);
  });

  it('never emits an invalid name as a stereotype token', () => {
    const el = setClasses(participant(), ['warn', 'bad name', '1abc']);
    expect(emittableClassNames(el)).toEqual(['warn']);
    expect(invalidClassNames(el)).toEqual(['bad name', '1abc']);
  });
});

describe('reference validation', () => {
  it('reports unknown class names without throwing', () => {
    const el = setClasses(participant(), ['warn', 'typo']);
    expect(unresolvedClasses(el, ['warn', 'muted'])).toEqual(['typo']);
    expect(classReferenceWarnings(el, ['warn', 'muted'])).toEqual([
      "unresolved style class 'typo' (no definition in the active style)",
    ]);
  });

  it('matches known names case-insensitively and de-dupes warnings', () => {
    const el = setClasses(participant(), ['warn', 'TYPO', 'typo']);
    expect(unresolvedClasses(el, ['WARN'])).toEqual(['typo']);
    expect(classReferenceWarnings(el, ['WARN'])).toHaveLength(1);
  });

  it('warns about invalid names and still reports unresolved valid ones', () => {
    const el = setClasses(participant(), ['typo', 'bad name']);
    expect(classReferenceWarnings(el, [])).toEqual([
      "invalid style class 'bad name' ignored (names must match ^[a-z][a-z0-9-]{0,39}$)",
      "unresolved style class 'typo' (no definition in the active style)",
    ]);
  });
});

describe('class capability', () => {
  it('rejects kinds with no stereotype slot', () => {
    expect(isClassCapable({ kind: 'person' })).toBe(false); // C4 macro
    expect(isClassCapable({ kind: 'system' })).toBe(false);
    expect(isClassCapable({ kind: 'container' })).toBe(false);
    expect(isClassCapable({ kind: 'start' })).toBe(false);
    expect(isClassCapable({ kind: 'stop' })).toBe(false);
    expect(isClassCapable({ kind: 'decision' })).toBe(false);
    expect(isClassCapable({ kind: 'merge' })).toBe(false);
    expect(isClassCapable({ kind: 'note' })).toBe(false);
    expect(isClassCapable({})).toBe(false); // gantt task
  });

  it('accepts the element kinds that can carry the token', () => {
    for (const kind of ['participant', 'actor', 'database', 'class', 'interface', 'enum',
      'component', 'node', 'cloud', 'package', 'action', 'state', 'choice', 'usecase']) {
      expect(isClassCapable({ kind })).toBe(true);
    }
  });
});

describe('precedence order', () => {
  it('keeps the element list order, because the first class wins conflicts', () => {
    const el = setClasses(participant(), ['zzz', 'aaa']);
    expect(emittableClassNames(el)).toEqual(['zzz', 'aaa']);
  });

  it('reordering the chips reorders precedence', () => {
    const el = setClasses(participant(), ['aaa', 'zzz']);
    expect(emittableClassNames(el)).toEqual(['aaa', 'zzz']);
  });
});
