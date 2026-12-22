import { describe, expect, it } from 'vitest';
import { DOCS, getDoc } from './docs';

describe('bundled docs registry', () => {
  it('lists index first under the Overview title', () => {
    expect(DOCS[0]).toMatchObject({ slug: 'index', title: 'Overview' });
  });

  it('looks up an existing slug case-insensitively', () => {
    expect(getDoc('InDeX')).toBe(DOCS[0]);
  });

  it('returns no entry for unknown or absent slugs', () => {
    expect(getDoc('does-not-exist')).toBeUndefined();
    expect(getDoc(null)).toBeUndefined();
  });
});
