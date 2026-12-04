import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  fetchAdminPlantumlVersions, probePlantumlVersion, registerPlantumlVersion, setPlantumlDefault,
  updatePlantumlVersion, type AdminPlantumlVersion,
} from '../api/client';

interface TableProps {
  versions: AdminPlantumlVersion[];
  loading: boolean;
  error: string | null;
  busySlug: string | null;
  probeResults: Record<string, string>;
  onToggleEnabled: (version: AdminPlantumlVersion, enabled: boolean) => void;
  onSetDefault: (version: AdminPlantumlVersion) => void;
  onProbe: (version: AdminPlantumlVersion) => void;
}

function formatSize(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PlantumlVersionTable({
  versions, loading, error, busySlug, probeResults, onToggleEnabled, onSetDefault, onProbe,
}: TableProps) {
  if (loading) return <div className="admin-storage-loading">Loading…</div>;
  if (error) return <div className="admin-storage-error" role="alert">{error}</div>;
  if (versions.length === 0) return (
    <div className="admin-empty-hint">
      No PlantUML versions registered. Jars placed in the server's PlantUML jar directory are auto-registered on startup.
    </div>
  );

  const busy = busySlug !== null;
  return (
    <table className="admin-storage-table admin-plantuml-table">
      <thead><tr><th>Version</th><th>File</th><th>Size</th><th>Projects</th><th>Enabled</th><th>Actions</th></tr></thead>
      <tbody>
        {versions.map(version => (
          <Fragment key={version.slug}>
            <tr className="admin-storage-row">
              <td className="admin-plantuml-version">
                <strong>{version.display_name}</strong>
                <small>{version.slug}</small>
                {version.is_global_default && <span className="admin-plantuml-badge">global default</span>}
                {version.is_legacy && <span className="admin-plantuml-badge">built-in</span>}
                {!version.supports_latex && <span className="admin-plantuml-badge">no LaTeX</span>}
                {!version.file_present && <span className="admin-plantuml-badge">missing file</span>}
              </td>
              <td className="admin-plantuml-file">
                {version.file_name}
                {version.sha256 && <small title={version.sha256}>{version.sha256.slice(0, 12)}</small>}
              </td>
              <td>{formatSize(version.size_bytes)}</td>
              <td>{version.projects_using}</td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Enable ${version.display_name}`}
                  checked={version.is_enabled}
                  disabled={busy}
                  onChange={event => onToggleEnabled(version, event.target.checked)}
                />
              </td>
              <td>
                <div className="admin-plantuml-toolbar">
                  <button type="button" className="btn sm" disabled={busy || !version.file_present} onClick={() => onProbe(version)}>Test</button>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={busy || version.is_global_default || !version.is_enabled || !version.file_present}
                    onClick={() => onSetDefault(version)}
                  >Set default</button>
                </div>
              </td>
            </tr>
            {Object.prototype.hasOwnProperty.call(probeResults, version.slug) && (
              <tr className="admin-plantuml-probe"><td colSpan={6} aria-live="polite">{probeResults[version.slug]}</td></tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

export function AdminPlantumlPanel({ onVersionsChange }: { onVersionsChange?: () => void } = {}) {
  const [versions, setVersions] = useState<AdminPlantumlVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, string>>({});
  const [fileName, setFileName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async (isCancelled: () => boolean = () => false) => {
    setLoading(true);
    setError(null);
    try {
      const items = await fetchAdminPlantumlVersions();
      if (!isCancelled()) setVersions(items);
    } catch (caught) {
      if (!isCancelled()) setError(caught instanceof Error ? caught.message : 'Could not load PlantUML versions');
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    return () => { cancelled = true; };
  }, [load]);

  async function mutate(slug: string, action: () => Promise<unknown>, reloadOnFailure = false) {
    setBusySlug(slug);
    setActionError(null);
    try {
      await action();
      onVersionsChange?.();
      await load();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : 'Could not update PlantUML versions');
      if (reloadOnFailure) await load();
    } finally {
      setBusySlug(null);
    }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fileName || busySlug !== null) return;
    await mutate('', async () => {
      await registerPlantumlVersion(fileName, { displayName: displayName || undefined, notes: notes || undefined });
      setFileName('');
      setDisplayName('');
      setNotes('');
    });
  }

  async function handleProbe(version: AdminPlantumlVersion) {
    const { slug } = version;
    setBusySlug(slug);
    setActionError(null);
    try {
      const result = await probePlantumlVersion(slug);
      const message = result.java_ok && !result.error
        ? `Java OK · reports ${result.reported_version ?? 'unknown'} · LaTeX ${result.supports_latex ? 'yes' : 'no'}`
        : `Probe failed: ${result.error ?? 'Java did not report a version'}`;
      setProbeResults(previous => ({ ...previous, [slug]: message }));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not test the PlantUML version';
      setActionError(message);
      setProbeResults(previous => ({ ...previous, [slug]: `Probe failed: ${message}` }));
    } finally {
      setBusySlug(null);
    }
  }

  return (
    <div className="admin-plantuml-panel">
      <h3 className="admin-section-h">PlantUML versions</h3>
      <p className="admin-plantuml-note">To register a jar from the server’s PlantUML jar directory, enter its file name only.</p>
      <form className="admin-plantuml-register" onSubmit={handleRegister}>
        <label className="field-label">Jar file name
          <input name="file_name" required value={fileName} onChange={event => setFileName(event.target.value)} disabled={busySlug !== null} />
        </label>
        <label className="field-label">Display name (optional)
          <input name="display_name" value={displayName} onChange={event => setDisplayName(event.target.value)} disabled={busySlug !== null} />
        </label>
        <label className="field-label">Notes (optional)
          <input name="notes" value={notes} onChange={event => setNotes(event.target.value)} disabled={busySlug !== null} />
        </label>
        <button type="submit" className="btn primary sm" disabled={loading || busySlug !== null}>
          {busySlug === '' ? 'Registering…' : 'Register jar'}
        </button>
      </form>
      {actionError && <div className="admin-storage-error" role="alert">{actionError}</div>}
      <PlantumlVersionTable
        versions={versions}
        loading={loading}
        error={error}
        busySlug={busySlug}
        probeResults={probeResults}
        onToggleEnabled={(version, enabled) => void mutate(version.slug, () => updatePlantumlVersion(version.slug, { is_enabled: enabled }), true)}
        onSetDefault={version => void mutate(version.slug, () => setPlantumlDefault(version.slug))}
        onProbe={handleProbe}
      />
      {error && <button type="button" className="btn sm" onClick={() => void load()}>Retry</button>}
    </div>
  );
}
