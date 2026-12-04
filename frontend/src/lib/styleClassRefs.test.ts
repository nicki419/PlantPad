import { describe, expect, it } from 'vitest';
import { classRefs } from './styleClassRefs';

describe('classRefs', () => {
  it('returns an empty string when there are no classes', () => {
    expect(classRefs({})).toBe('');
    expect(classRefs({ classes: [] })).toBe('');
  });

  it('emits one token per class in element order, with the pp- prefix', () => {
    expect(classRefs({ classes: ['warn', 'muted'] })).toBe(' <<pp-warn>> <<pp-muted>>');
  });

  it('normalises and de-dupes before emitting, and skips invalid names', () => {
    expect(classRefs({ classes: [' WARN ', 'warn', 'bad name', 'muted'] }))
      .toBe(' <<pp-warn>> <<pp-muted>>');
  });
});
