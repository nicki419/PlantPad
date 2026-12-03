import { describe, expect, it } from 'vitest';
import { ELLIPSIS, editorMeasurer, fitText } from './fitText';

const measure = (text: string) => text.length * 6;

describe('fitText', () => {
  it('returns text unchanged when it fits exactly', () => {
    expect(fitText('short', 30, measure)).toBe('short');
  });

  it('ellipsizes overflowing text within the width limit', () => {
    const fitted = fitText('long label', 19, measure);
    expect(fitted.endsWith(ELLIPSIS)).toBe(true);
    expect(measure(fitted)).toBeLessThanOrEqual(19);
  });

  it('keeps the longest fitting prefix', () => {
    expect(fitText('abcdef', 24, measure)).toBe('abc…');
    expect(measure('abcd…')).toBeGreaterThan(24);
  });

  it('measures the prefix and ellipsis together', () => {
    const measureWithSpacing = (text: string) => measure(text) - (text.endsWith('c…') ? 1 : 0);
    expect(fitText('abcdef', 23, measureWithSpacing)).toBe('abc…');
  });

  it('trims trailing whitespace before the ellipsis', () => {
    expect(fitText('abc  def', 36, measure)).toBe('abc…');
  });

  it('returns an empty string when even the ellipsis is too wide', () => {
    expect(fitText('abcdef', 5, measure)).toBe('');
  });

  it('fits a custom ellipsis within the width limit', () => {
    expect(fitText('abcdef', 24, measure, '...')).toBe('a...');
  });
});

describe('editorMeasurer', () => {
  it('estimates positive widths proportional to text length without a DOM', () => {
    const measureEditorText = editorMeasurer(11);
    const width = measureEditorText('x');
    expect(width).toBeGreaterThan(0);
    expect(measureEditorText('xxx')).toBeCloseTo(width * 3);
  });
});
