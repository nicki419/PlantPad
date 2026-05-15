import { useState, useEffect, useRef } from 'react';
import type { FileNode } from '../types';

type Mode = 'file' | 'folder';

interface Props {
  mode: Mode;
  tree: FileNode[];
  /** Pre-select this folder path in the picker (e.g. currently active folder). */
  initialFolder?: string;
  onConfirm: (path: string) => void;
  onCancel: () => void;
}

function collectFolderPaths(nodes: FileNode[]): string[] {
  return nodes.flatMap(n =>
    n.type === 'folder'
      ? [n.path, ...collectFolderPaths(n.children ?? [])]
      : []
  );
}

export function NewItemDialog({ mode, tree, initialFolder, onConfirm, onCancel }: Props) {
  const folders = collectFolderPaths(tree);
  const [folder, setFolder] = useState(initialFolder ?? '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const isFile = mode === 'file';

  function buildPath(): string {
    const trimmedName = name.trim();
    let finalName = trimmedName;
    if (isFile && finalName && !/\.[^/.]+$/.test(finalName)) {
      finalName = `${finalName}.puml`;
    }
    return folder ? `${folder}/${finalName}` : finalName;
  }

  const preview = buildPath();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) { setError(`${isFile ? 'File name' : 'Folder name'} is required.`); return; }
    if (trimmed.includes('/') || trimmed.includes('\\')) {
      setError('Name cannot contain slashes. Use the folder picker instead.'); return;
    }
    onConfirm(preview);
  }

  return (
    <div className="scrim" onMouseDown={onCancel}>
      <div className="modal new-item-dialog" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">{isFile ? 'New diagram' : 'New folder'}</div>
          <button className="modal-close" onClick={onCancel}>×</button>
        </div>

        <form onSubmit={handleSubmit} className="new-item-form">
          <label className="field-label nid-label">
            {isFile ? 'Folder' : 'Inside folder'}
            <select value={folder} onChange={e => setFolder(e.target.value)}>
              <option value="">Root (no folder)</option>
              {folders.map(f => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </label>

          <label className="field-label nid-label">
            {isFile ? 'File name' : 'Folder name'}
            <div className="new-item-name-row">
              <input
                ref={inputRef}
                value={name}
                onChange={e => { setName(e.target.value); setError(''); }}
                placeholder={isFile ? 'my-diagram' : 'subfolder'}
                autoComplete="off"
                spellCheck={false}
              />
              {isFile && <span className="new-item-ext">.puml</span>}
            </div>
          </label>

          {preview && name.trim() && (
            <div className="new-item-preview">
              Will create: <code>{preview}</code>
            </div>
          )}

          {error && <div className="new-item-error">{error}</div>}

          <div className="new-item-actions">
            <button type="button" className="btn sm" onClick={onCancel}>Cancel</button>
            <button type="submit" className="btn primary sm" disabled={!name.trim()}>
              {isFile ? 'Create diagram' : 'Create folder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
