import { useEffect, useState } from 'react';
import {
  fetchVersions, fetchVersionContent, restoreVersion,
  type VersionInfo,
} from '../api/client';

interface Props {
  /** File whose history is being browsed. */
  path: string;
  projectId: number;
  /** Live source from the editor; shown on the left side of the diff. */
  currentSource: string;
  /** Called after a successful restore so the editor refreshes the document. */
  onRestored: (newSource: string) => void;
  onClose: () => void;
}

// Format the version id (which is a timestamp string the backend uses as a
// filename: `YYYYMMDDTHHMMSS-shortuuid`) into something a human can scan.
function formatVersionId(id: string): string {
  const m = id.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (!m) return id;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Very simple line diff used by the preview pane. Not as accurate as an LCS
// algorithm, but adequate for human-eyeball comparison and zero dependencies.
type DiffLine = { kind: 'same' | 'add' | 'remove'; text: string };
function lineDiff(a: string, b: string): DiffLine[] {
  const aLines = a.split('\n');
  const bLines = b.split('\n');
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < aLines.length || j < bLines.length) {
    if (i < aLines.length && j < bLines.length && aLines[i] === bLines[j]) {
      out.push({ kind: 'same', text: aLines[i] });
      i++; j++;
      continue;
    }
    // Lookahead: does the next A line appear soon in B? (treat as add).
    const matchInB = bLines.indexOf(aLines[i] ?? '\0', j);
    const matchInA = aLines.indexOf(bLines[j] ?? '\0', i);
    if (matchInB !== -1 && (matchInA === -1 || matchInB - j <= matchInA - i)) {
      out.push({ kind: 'add', text: bLines[j] });
      j++;
    } else if (matchInA !== -1) {
      out.push({ kind: 'remove', text: aLines[i] });
      i++;
    } else if (i < aLines.length) {
      out.push({ kind: 'remove', text: aLines[i] });
      i++;
    } else {
      out.push({ kind: 'add', text: bLines[j] });
      j++;
    }
  }
  return out;
}

export function VersionHistoryModal({ path, projectId, currentSource, onRestored, onClose }: Props) {
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedContent, setSelectedContent] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Load version list on open.
  useEffect(() => {
    setLoading(true);
    setErr(null);
    fetchVersions(path, projectId)
      .then(vs => {
        setVersions(vs);
        if (vs.length > 0) setSelectedId(vs[0].id);
      })
      .catch(e => setErr(e instanceof Error ? e.message : 'Failed to load versions'))
      .finally(() => setLoading(false));
  }, [path, projectId]);

  // Load content of the selected version for the diff preview.
  useEffect(() => {
    if (!selectedId) { setSelectedContent(''); return; }
    setPreviewLoading(true);
    fetchVersionContent(path, selectedId, projectId)
      .then(c => setSelectedContent(c))
      .catch(e => setErr(e instanceof Error ? e.message : 'Failed to load version content'))
      .finally(() => setPreviewLoading(false));
  }, [selectedId, path, projectId]);

  async function handleRestore() {
    if (!selectedId) return;
    const ok = window.confirm(
      `Restore "${path}" to the version from ${formatVersionId(selectedId)}?\n\n` +
      `The current content will be saved as a new version first, so this is reversible.`,
    );
    if (!ok) return;
    setRestoring(true);
    try {
      const restored = await restoreVersion(path, selectedId, projectId);
      onRestored(restored);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Restore failed');
    } finally {
      setRestoring(false);
    }
  }

  const diff = selectedContent ? lineDiff(currentSource, selectedContent) : [];

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal version-history-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Version history · <code>{path}</code></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        {err && <div className="version-history-error">⚠ {err}</div>}

        <div className="version-history-body">
          {/* Left column: version list */}
          <div className="version-list">
            {loading ? (
              <div className="version-list-empty">Loading…</div>
            ) : versions.length === 0 ? (
              <div className="version-list-empty">No saved versions yet. Save the file at least once to create a version.</div>
            ) : (
              versions.map(v => (
                <button
                  key={v.id}
                  className={`version-row${selectedId === v.id ? ' active' : ''}`}
                  onClick={() => setSelectedId(v.id)}
                >
                  <div className="version-row-id">{formatVersionId(v.id)}</div>
                  <div className="version-row-size">{formatBytes(v.size)}</div>
                </button>
              ))
            )}
          </div>

          {/* Right column: diff against current */}
          <div className="version-diff">
            <div className="version-diff-hdr">
              <span>Diff: <strong>current</strong> ← <strong>selected version</strong></span>
              {selectedId && !restoring && (
                <button className="btn sm primary" onClick={handleRestore}>
                  Restore this version
                </button>
              )}
              {restoring && <span>Restoring…</span>}
            </div>
            {previewLoading ? (
              <div className="version-diff-body version-diff-empty">Loading preview…</div>
            ) : !selectedId ? (
              <div className="version-diff-body version-diff-empty">Pick a version on the left.</div>
            ) : (
              <pre className="version-diff-body">
                {diff.map((d, i) => (
                  <div key={i} className={`diff-line diff-${d.kind}`}>
                    <span className="diff-marker">
                      {d.kind === 'same' ? ' ' : d.kind === 'add' ? '+' : '−'}
                    </span>
                    {d.text || ' '}
                  </div>
                ))}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
