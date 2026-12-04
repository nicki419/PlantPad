import type { PlantumlVersion, ProjectSettings } from '../../api/client';
import { PlantumlVersionSelect, plantumlSourceLabel } from '../plantuml/PlantumlVersionSelect';

interface Props {
  canEdit: boolean;
  versions: PlantumlVersion[];
  settings: ProjectSettings | null;
  loading: boolean;
  error: string | null;
  saving: boolean;
  onChange: (slug: string | null) => void;
}

export function ProjectPlantumlVersionField({ canEdit, versions, settings, loading, error, saving, onChange }: Props) {
  const effectiveSlug = settings?.effective_plantuml_version ?? null;
  const effectiveSource = settings?.effective_plantuml_version_source ?? null;
  const effectiveName = versions.find(version => version.slug === effectiveSlug)?.display_name;
  const sourceLabel = plantumlSourceLabel(effectiveSource);
  const effectiveLabel = effectiveName && `${effectiveName}${sourceLabel ? ` (${sourceLabel})` : ''}`;
  // Clearing a project pin inherits the global version, not the current project version.
  const inheritSlug = effectiveSource === 'project'
    ? versions.find(version => version.is_default)?.slug ?? null
    : effectiveSlug;

  return (
    <div className="project-settings-field project-plantuml-field">
      <span className="dialog-label">PlantUML version</span>
      {canEdit ? (
        <>
          <PlantumlVersionSelect
            value={settings?.default_plantuml_version ?? null}
            versions={versions}
            effectiveSlug={inheritSlug}
            effectiveSource={effectiveSource === 'project' ? 'global' : effectiveSource}
            loading={loading}
            disabled={saving || loading}
            onChange={onChange}
          />
          <div className="project-settings-hint">Inherits the global default unless pinned.</div>
          {effectiveLabel && <div className="project-settings-hint">Renders with {effectiveLabel}</div>}
        </>
      ) : (
        <div className="project-settings-value">
          {loading ? 'Loading versions…' : effectiveLabel ?? 'Inherit global default'}
        </div>
      )}
      {error && <div className="dialog-error" role="alert">{error}</div>}
      {settings?.warnings.map((warning, index) => <div key={index} className="project-settings-hint">{warning}</div>)}
    </div>
  );
}
