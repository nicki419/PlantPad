import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlantumlVersionTable } from './AdminPlantumlPanel';
import type { AdminPlantumlVersion } from '../api/client';

const stable: AdminPlantumlVersion = {
  slug: 'stable', version: '1.2025.4', display_name: 'Stable', supports_latex: true,
  notes: null, is_legacy: true, is_global_default: true, is_enabled: true, file_present: true,
  file_name: 'plantuml-stable.jar', sha256: '0123456789abcdef', source_url: null,
  size_bytes: 1048576, projects_using: 2, created_at: '2025-01-01', updated_at: '2025-01-01',
};
const versions = [
  stable,
  { ...stable, slug: 'next', display_name: 'Next', supports_latex: false, is_global_default: false, is_legacy: false, file_present: false, size_bytes: null },
  { ...stable, slug: 'other', display_name: 'Other', is_global_default: false, is_legacy: false },
];

function render(overrides: Partial<React.ComponentProps<typeof PlantumlVersionTable>> = {}) {
  return renderToStaticMarkup(
    <PlantumlVersionTable
      versions={versions}
      loading={false}
      error={null}
      busySlug={null}
      probeResults={{}}
      onToggleEnabled={() => {}}
      onSetDefault={() => {}}
      onProbe={() => {}}
      {...overrides}
    />,
  );
}

describe('PlantumlVersionTable', () => {
  it('renders versions, availability badges, hashes and labeled checkboxes', () => {
    const markup = render();
    expect(markup).toContain('Stable');
    expect(markup).toContain('Next');
    expect(markup).toContain('global default');
    expect(markup).toContain('built-in');
    expect(markup).toContain('no LaTeX');
    expect(markup).toContain('missing file');
    expect(markup).toContain('aria-label="Enable Stable"');
    expect(markup).toContain('title="0123456789abcdef">0123456789ab');
  });

  it('renders the loading state', () => {
    expect(render({ loading: true })).toContain('Loading…');
  });

  it('announces list errors', () => {
    expect(render({ error: 'Request failed' })).toContain('role="alert">Request failed');
  });

  it('explains how jars are registered when the list is empty', () => {
    expect(render({ versions: [] })).toContain('No PlantUML versions registered.');
  });

  it('disables Set default for the current default and missing jars, but not eligible jars', () => {
    const buttons = render().match(/<button[^>]*>Set default<\/button>/g) ?? [];
    expect(buttons.map(button => button.includes('disabled=""'))).toEqual([true, true, false]);
  });

  it('shows the test result below the corresponding version', () => {
    expect(render({ probeResults: { stable: 'Java OK · reports 1.2025.4 · LaTeX yes' } }))
      .toMatch(/Enable Stable.*?<tr[^>]*><td[^>]*>Java OK · reports 1.2025.4 · LaTeX yes/);
  });
});
