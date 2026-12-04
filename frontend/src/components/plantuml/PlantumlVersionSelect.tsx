import type { PlantumlVersion } from '../../api/client';

export function plantumlSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'explicit': return 'this selection';
    case 'project': return 'project default';
    case 'global': return 'global default';
    case 'legacy': return 'built-in default';
    case 'fallback': return 'server fallback';
    default: return '';
  }
}

export interface PlantumlVersionSelectProps {
  id?: string;
  label?: string;
  title?: string;
  loading?: boolean;
  error?: string | null;
  disabled?: boolean;
  compact?: boolean;
  versions: PlantumlVersion[];
  value: string | null;
  effectiveSlug: string | null;
  effectiveSource: string | null;
  onChange: (slug: string | null) => void;
}

export function PlantumlVersionSelect({
  id, label = 'PlantUML version', title, loading, error, disabled, compact,
  versions, value, effectiveSlug, effectiveSource, onChange,
}: PlantumlVersionSelectProps) {
  const effectiveName = versions.find(version => version.slug === effectiveSlug)?.display_name;
  const sourceLabel = plantumlSourceLabel(effectiveSource);
  const defaultLabel = !effectiveName ? 'Use default' : compact
    ? `Default: ${effectiveName}`
    : `Use default — ${effectiveName}${sourceLabel ? ` (${sourceLabel})` : ''}`;
  const unavailableLabel = loading ? 'Loading versions…' : error ? 'Version list unavailable'
    : versions.length === 0 ? 'Using the server default (no versions registered)' : null;
  const select = (
    <select
      id={id}
      title={title}
      className={`plantuml-version-select${compact ? ' compact' : ''}`}
      aria-label={compact ? label : undefined}
      disabled={disabled || unavailableLabel !== null}
      value={value ?? ''}
      onChange={event => onChange(event.target.value || null)}
    >
      <option value="">{unavailableLabel ?? defaultLabel}</option>
      {!unavailableLabel && versions.map(version => (
        <option key={version.slug} value={version.slug}>
          {version.display_name}{version.supports_latex === false ? ' · no LaTeX' : ''}
        </option>
      ))}
    </select>
  );
  if (compact) return (
    <>{select}{error && <span className="plantuml-version-error" role="alert">{error}</span>}</>
  );
  return (
    <>
      <label className="field-label"><span>{label}</span>{select}</label>
      {error && <div className="plantuml-version-error" role="alert">{error}</div>}
    </>
  );
}
