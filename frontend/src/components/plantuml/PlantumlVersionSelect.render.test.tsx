import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlantumlVersionSelect, type PlantumlVersionSelectProps } from './PlantumlVersionSelect';

const props: PlantumlVersionSelectProps = {
  versions: [
    { slug: 'stable', version: '1.2025.4', display_name: 'Stable', supports_latex: true, notes: null, is_legacy: false, is_default: true },
    { slug: 'next', version: '1.2025.5', display_name: 'Next', supports_latex: false, notes: null, is_legacy: false, is_default: false },
  ],
  value: null,
  effectiveSlug: 'stable',
  effectiveSource: 'project',
  onChange: () => {},
};

function render(overrides: Partial<PlantumlVersionSelectProps> = {}) {
  return renderToStaticMarkup(<PlantumlVersionSelect {...props} {...overrides} />);
}

describe('PlantumlVersionSelect', () => {
  it('names the effective project default', () => {
    expect(render()).toContain('Use default — Stable (project default)');
  });

  it('lists every supplied version and indicates missing LaTeX support', () => {
    expect(render()).toContain('<option value="stable">Stable</option>');
    expect(render()).toContain('<option value="next">Next · no LaTeX</option>');
  });

  it('disables the select while loading', () => {
    const markup = render({ loading: true });
    expect(markup).toMatch(/<select[^>]* disabled=""/);
    expect(markup).toContain('Loading versions…');
    expect(markup.match(/<option/g)).toHaveLength(1);
  });

  it('falls back to the server default when nothing is registered', () => {
    expect(render({ versions: [] })).toContain('Using the server default (no versions registered)');
  });

  it('announces version-list errors', () => {
    expect(render({ error: 'Request failed' })).toContain('role="alert">Request failed');
    expect(render({ error: 'Request failed' })).toContain('Version list unavailable');
  });

  it('uses a compact accessible label for the preview toolbar', () => {
    const markup = render({ compact: true, label: 'PlantUML version for preview' });
    expect(markup).toContain('aria-label="PlantUML version for preview"');
    expect(markup).toContain('Default: Stable');
    expect(markup).not.toContain('<label');
  });
});
