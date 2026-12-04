import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExportModal } from './ExportModal';
import type { PlantumlVersion } from '../api/client';

const versions: PlantumlVersion[] = [
  { slug: 'stable', version: '1.2025.4', display_name: 'Stable', supports_latex: true, notes: null, is_legacy: false, is_default: true },
];

function render(overrides: Partial<React.ComponentProps<typeof ExportModal>> = {}) {
  return renderToStaticMarkup(
    <ExportModal
      onClose={() => {}}
      onExport={async () => {}}
      exporting={null}
      initialFormat="png"
      plantumlVersions={versions}
      plantumlEffectiveSlug="stable"
      plantumlEffectiveSource="global"
      {...overrides}
    />,
  );
}

describe('ExportModal', () => {
  it('displays the effective version in the PlantUML version control', () => {
    const markup = render();
    expect(markup).toContain('PlantUML version');
    expect(markup).toContain('Use default — Stable (global default)');
  });

  it('disables the export options and action while exporting', () => {
    const markup = render({ exporting: 'png' });
    expect(markup.match(/<select[^>]* disabled=""/g)).toHaveLength(2);
    expect(markup).toMatch(/<button[^>]* disabled="">Exporting PNG…/);
  });

  it('uses the server default when the version list is empty', () => {
    expect(render({ plantumlVersions: [] })).toContain('Using the server default (no versions registered)');
  });

  it('does not present a stale preview selection as an export choice', () => {
    const markup = render({ initialPlantumlVersion: 'retired' });
    expect(markup).toContain('<option value="" selected="">Use default');
  });

  it('still offers PNG scale options', () => {
    expect(render()).toContain('PNG scale');
    expect(render()).toContain('4x — high resolution');
  });
});
