import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProjectSettingsDialog } from './ProjectSettingsDialog';
import type { Project } from '../../types';

function render(role: Project['role']) {
  return renderToStaticMarkup(
    <ProjectSettingsDialog
      project={{ id: 1, name: 'Checkout', owner_id: 1, role }}
      onClose={() => {}}
      onRename={async () => {}}
      onDelete={async () => {}}
    />,
  );
}

describe('ProjectSettingsDialog', () => {
  it('lets owners select a PlantUML version after the list loads', () => {
    const markup = render('owner');
    expect(markup).toContain('PlantUML version');
    expect(markup).toMatch(/<select[^>]* disabled=""/);
    expect(markup).toContain('Loading versions…');
  });

  it('shows a read-only PlantUML version field to viewers', () => {
    const markup = render('viewer');
    expect(markup).toContain('PlantUML version');
    expect(markup).toContain('class="project-settings-value">Loading versions…');
    expect(markup).not.toContain('<select');
  });

  it('still shows the existing project name and role fields', () => {
    for (const role of ['owner', 'viewer'] as const) {
      const markup = render(role);
      expect(markup).toContain('Name');
      expect(markup).toContain('Checkout');
      expect(markup).toContain('Your role');
      expect(markup).toContain(role === 'owner' ? '>Owner<' : 'Viewer (shared with you)');
    }
  });
});
