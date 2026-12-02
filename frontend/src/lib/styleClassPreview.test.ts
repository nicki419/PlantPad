import { describe, expect, it } from 'vitest';
import type { StyleClass } from '../api/client';
import { buildClassPreviewSource } from './styleClassPreview';

const sample = (name: string, scopes?: string[]): StyleClass => ({
  name, scopes, declarations: [{ property: 'BackgroundColor', value: '#FDE68A' }],
});

describe('class preview', () => {
  it('returns an empty string for no classes', () => {
    expect(buildClassPreviewSource([])).toBe('');
  });

  it('wraps a class sample and labels it with the declaration summary', () => {
    expect(buildClassPreviewSource([sample(' Warn ')])).toBe('@startuml\nclass "warn · BackgroundColor #FDE68A" <<pp-warn>>\n@enduml');
  });

  it('uses the sequence participant token placement for a sequence group', () => {
    expect(buildClassPreviewSource([sample('warn', ['sequenceDiagram'])])).toContain('participant "warn · BackgroundColor #FDE68A" as p1 <<pp-warn>>');
  });

  it('chooses the largest group and omits the others', () => {
    const result = buildClassPreviewSource([sample('warn'), sample('muted', ['stateDiagram']), sample('alert', ['stateDiagram'])]);
    expect(result).toContain('state "muted · BackgroundColor #FDE68A" as s1 <<pp-muted>>');
    expect(result).toContain('<<pp-alert>>');
    expect(result).not.toContain('<<pp-warn>>');
  });

  it('defaults invalid and missing scopes to class samples', () => {
    const result = buildClassPreviewSource([sample('warn', ['nightly']), sample('muted')]);
    expect(result.match(/^class /gm)).toHaveLength(2);
  });

  it('breaks ties in fixed scope order with class first', () => {
    expect(buildClassPreviewSource([sample('warn', ['sequenceDiagram']), sample('muted')])).toContain('<<pp-muted>>');
    expect(buildClassPreviewSource([sample('warn', ['stateDiagram']), sample('muted', ['sequenceDiagram'])])).toContain('<<pp-muted>>');
  });

  it('assigns unique aliases to classes with the same first letter', () => {
    const result = buildClassPreviewSource([sample('warn', ['usecase']), sample('wait', ['usecase'])]);
    const aliases = [...result.matchAll(/^usecase ".*" as ([a-z]\w*) <<pp-/gm)].map((match) => match[1]);
    expect(aliases).toEqual(['u1', 'u2']);
  });

  it('counts each multi-scope class once, preferring class scope', () => {
    const result = buildClassPreviewSource([
      sample('mixed', ['sequenceDiagram', 'classDiagram']),
      sample('warn', ['sequenceDiagram', 'stateDiagram']),
      sample('muted', ['stateDiagram']),
    ]);
    expect(result).toContain('<<pp-mixed>>');
    expect(result).not.toContain('<<pp-warn>>');
  });

  it('uses the component and activity action token placements', () => {
    expect(buildClassPreviewSource([sample('warn', ['componentDiagram'])])).toContain('[warn · BackgroundColor #FDE68A] as c1 <<pp-warn>>');
    expect(buildClassPreviewSource([sample('warn', ['activityDiagram'])])).toContain(':warn · BackgroundColor #FDE68A; <<pp-warn>>');
  });
});
