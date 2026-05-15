import { useEffect, useState } from 'react';
import {
  fetchStyles, createServerStyle, deleteServerStyle,
  fetchSharedStyle, generateShareToken, shareStyleWithUser,
  searchUsers,
  type ServerStyle, type AuthUser,
} from '../api/client';
import { StyleCreator } from './StyleCreator';

// Import STYLE_PRESETS from the project's canonical location:
import { STYLE_PRESETS, type StylePreset } from '../editor/styleBlocks';

type Tab = 'library' | 'create' | 'shared';

interface Props {
  onClose: () => void;
  onApply: (preset: StylePreset) => void;
  onSetGlobal: (source: string | null, id?: string) => void;
  globalStyleId?: string;
}

export function StyleAssistant({ onClose, onApply, onSetGlobal, globalStyleId }: Props) {
  const [tab, setTab] = useState<Tab>('library');
  const [serverStyles, setServerStyles] = useState<ServerStyle[]>([]);
  const [sharedWithMeStyles, setSharedWithMeStyles] = useState<ServerStyle[]>([]);
  const [loadingStyles, setLoadingStyles] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Share panel state
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [userSearchQ, setUserSearchQ] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<AuthUser[]>([]);
  const [shareMsg, setShareMsg] = useState('');
  // Import shared tab
  const [shareInput, setShareInput] = useState('');
  const [shareError, setShareError] = useState('');
  // JSON import
  const [importError, setImportError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const [own, sharedWith] = await Promise.all([
          fetchStyles(),
          fetch('/api/styles/shared-with-me').then(r => r.ok ? r.json() : []),
        ]);
        setServerStyles(own);
        setSharedWithMeStyles(sharedWith as ServerStyle[]);
      } catch {
        // auth may not be enabled; silently ignore
      } finally {
        setLoadingStyles(false);
      }
    }
    load();
  }, []);

  async function handleSaveNew(name: string, source: string) {
    try {
      const saved = await createServerStyle(name, source);
      setServerStyles(s => [saved, ...s]);
      setTab('library');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save style');
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this style?')) return;
    await deleteServerStyle(id);
    setServerStyles(s => s.filter(x => x.id !== id));
    if (globalStyleId === id) onSetGlobal(null);
    if (selectedId === id) setSelectedId(null);
  }

  async function handleImportShared() {
    setShareError('');
    const tokenMatch = shareInput.match(/[a-zA-Z0-9_-]{20,}/);
    if (!tokenMatch) { setShareError('Invalid share link or token'); return; }
    try {
      const style = await fetchSharedStyle(tokenMatch[0]);
      const saved = await createServerStyle(`${style.name} (imported)`, style.source, style.description ?? undefined);
      setServerStyles(s => [saved, ...s]);
      setTab('library');
    } catch {
      setShareError('Could not import — invalid or expired link');
    }
  }

  async function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed.name || !parsed.source) throw new Error('Invalid style file — must have name and source');
      const saved = await createServerStyle(parsed.name, parsed.source, parsed.description);
      setServerStyles(s => [saved, ...s]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import style');
    }
    // Reset the input so the same file can be re-imported
    e.target.value = '';
  }

  function handleExportStyle(style: ServerStyle) {
    const data = JSON.stringify({ name: style.name, description: style.description, source: style.source }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${style.name.replace(/\s+/g, '-').toLowerCase()}.style.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function handleApplyPreset(style: StylePreset) {
    onApply(style);
    onClose();
  }

  async function handleGenerateShareLink(styleId: string) {
    try {
      const token = await generateShareToken(styleId);
      setShareToken(token);
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Failed to generate link');
    }
  }

  async function handleShareWithUser(styleId: string, u: AuthUser) {
    try {
      await shareStyleWithUser(styleId, u.id);
      setShareMsg(`Shared with ${u.display_name ?? u.email}`);
      setUserSearchResults([]);
      setUserSearchQ('');
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Share failed');
    }
  }

  async function handleUserSearch(q: string) {
    setUserSearchQ(q);
    if (q.length < 2) { setUserSearchResults([]); return; }
    try {
      setUserSearchResults(await searchUsers(q));
    } catch {
      setUserSearchResults([]);
    }
  }

  const builtinStyles: Array<StylePreset & { _builtin: true }> = STYLE_PRESETS.map(s => ({ ...s, _builtin: true as const }));
  const serverStylesAsPresets = serverStyles.map(s => ({
    id: s.id, name: s.name, description: s.description ?? '', block: s.source,
    _builtin: false as const, _serverId: s.id, _isGlobal: s.id === globalStyleId,
  }));
  const sharedAsPresets = sharedWithMeStyles.map(s => ({
    id: `shared-${s.id}`, name: s.name, description: s.description ?? '', block: s.source,
    _builtin: false as const, _serverId: s.id, _isGlobal: false,
  }));

  const allLibraryStyles = [...builtinStyles, ...serverStylesAsPresets];
  const selectedStyle = allLibraryStyles.find(s => s.id === selectedId) ?? allLibraryStyles[0] ?? null;
  const selectedServerStyle = selectedStyle && !('_builtin' in selectedStyle && selectedStyle._builtin)
    ? serverStyles.find(s => s.id === (selectedStyle as { _serverId?: string })._serverId) ?? null
    : null;

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal style-studio" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Style Studio</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="style-studio-tabs">
          <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>Library</button>
          <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>+ Create</button>
          <button className={tab === 'shared' ? 'active' : ''} onClick={() => setTab('shared')}>Import shared</button>
        </div>

        {tab === 'library' && (
          <div className="style-library-view">
            <div className="style-list">
              <div className="style-list-actions">
                {importError && <small className="error">{importError}</small>}
                <label className="btn sm" style={{ cursor: 'pointer' }}>
                  Import JSON
                  <input type="file" accept=".json,.style.json" style={{ display: 'none' }} onChange={handleImportJson} />
                </label>
              </div>

              {loadingStyles && <div className="style-loading">Loading…</div>}

              {allLibraryStyles.map(style => (
                <button
                  key={style.id}
                  className={`style-card${style.id === selectedStyle?.id ? ' active' : ''}${'_isGlobal' in style && style._isGlobal ? ' global' : ''}`}
                  onClick={() => { setSelectedId(style.id); setShowSharePanel(false); setShareToken(null); setShareMsg(''); }}
                >
                  <div className="style-card-badges">
                    {'_builtin' in style && style._builtin
                      ? <span className="badge muted">Built-in</span>
                      : <span className="badge">Saved</span>}
                    {'_isGlobal' in style && style._isGlobal && <span className="badge green">Global</span>}
                  </div>
                  <strong>{style.name}</strong>
                  <small>{style.description}</small>
                </button>
              ))}

              {sharedAsPresets.length > 0 && (
                <>
                  <div className="style-section-header">Shared with me</div>
                  {sharedAsPresets.map(style => (
                    <button
                      key={style.id}
                      className={`style-card${style.id === selectedStyle?.id ? ' active' : ''}`}
                      onClick={() => setSelectedId(style.id)}
                    >
                      <span className="badge blue">Shared</span>
                      <strong>{style.name}</strong>
                      <small>{style.description}</small>
                    </button>
                  ))}
                </>
              )}
            </div>

            <div className="style-detail">
              {selectedStyle && (
                <>
                  <div className="style-detail-head">
                    <div>
                      <strong>{selectedStyle.name}</strong>
                      <small>{selectedStyle.description}</small>
                    </div>
                    <div className="style-detail-actions">
                      {selectedServerStyle && (
                        <>
                          <button className="btn sm" onClick={() => handleExportStyle(selectedServerStyle)}>Export</button>
                          <button
                            className={`btn sm${'_isGlobal' in selectedStyle && selectedStyle._isGlobal ? ' active' : ''}`}
                            onClick={() => {
                              if ('_isGlobal' in selectedStyle && selectedStyle._isGlobal) {
                                onSetGlobal(null);
                              } else {
                                onSetGlobal(selectedStyle.block, selectedServerStyle.id);
                              }
                            }}
                          >
                            {'_isGlobal' in selectedStyle && selectedStyle._isGlobal ? 'Remove global' : 'Set as global'}
                          </button>
                          <button className="btn sm" onClick={() => { setShowSharePanel(p => !p); setShareToken(null); setShareMsg(''); }}>Share</button>
                          <button className="btn sm danger" onClick={() => handleDelete(selectedServerStyle.id)}>Delete</button>
                        </>
                      )}
                      <button className="btn primary sm" onClick={() => handleApplyPreset({ id: selectedStyle.id, name: selectedStyle.name, description: selectedStyle.description, block: selectedStyle.block })}>Apply to file</button>
                    </div>
                  </div>

                  {showSharePanel && selectedServerStyle && (
                    <div className="style-share-panel">
                      <div className="ttl small">Share via link</div>
                      <div className="share-link-row">
                        {shareToken ? (
                          <>
                            <input readOnly value={`${window.location.origin}/styles/shared?token=${shareToken}`} className="share-link-input" />
                            <button className="btn sm" onClick={() => {
                              navigator.clipboard.writeText(`${window.location.origin}/styles/shared?token=${shareToken}`);
                              setShareMsg('Copied!');
                            }}>Copy</button>
                          </>
                        ) : (
                          <button className="btn sm" onClick={() => handleGenerateShareLink(selectedServerStyle.id)}>Generate link</button>
                        )}
                      </div>
                      <div className="ttl small" style={{ marginTop: '0.5rem' }}>Share with a user</div>
                      <input
                        className="style-share-search"
                        placeholder="Search by name or email…"
                        value={userSearchQ}
                        onChange={e => handleUserSearch(e.target.value)}
                      />
                      {userSearchResults.map(u => (
                        <div key={u.id} className="user-card clickable" onClick={() => handleShareWithUser(selectedServerStyle.id, u)}>
                          <div className="user-avatar">{(u.display_name || u.email)[0].toUpperCase()}</div>
                          <div>
                            <strong>{u.display_name ?? u.email}</strong>
                            <small> {u.email}</small>
                          </div>
                        </div>
                      ))}
                      {shareMsg && <small className="share-msg">{shareMsg}</small>}
                    </div>
                  )}

                  <pre className="style-code"><code>{selectedStyle.block}</code></pre>
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'create' && (
          <StyleCreator
            onSave={handleSaveNew}
            onCancel={() => setTab('library')}
          />
        )}

        {tab === 'shared' && (
          <div className="style-import-panel">
            <div className="ttl small">Import a style from a share link</div>
            <label className="field-label">
              Paste share link or token
              <input
                value={shareInput}
                onChange={e => setShareInput(e.target.value)}
                placeholder="https://… or raw token"
              />
            </label>
            {shareError && <small className="error">{shareError}</small>}
            <button className="btn primary sm" onClick={handleImportShared}>Import style</button>
          </div>
        )}
      </div>
    </div>
  );
}
