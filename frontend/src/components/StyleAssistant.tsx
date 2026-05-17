import { useEffect, useState } from 'react';
import {
  fetchStyles, createServerStyle, deleteServerStyle,
  fetchSharedStyle, generateShareToken, shareStyleWithUser,
  searchUsers,
  type ServerStyle, type AuthUser,
} from '../api/client';
import { StyleCreator } from './StyleCreator';

// Import STYLE_PRESETS from the project's canonical location:
import { STYLE_PRESETS, CATEGORY_LABELS, type StylePreset, type StyleCategory } from '../editor/styleBlocks';
import { migrateStyleSource } from '../lib/styleProperties';

type Tab = 'library' | 'create' | 'shared';
type CategoryFilter = 'all' | StyleCategory;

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
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [forkSource, setForkSource] = useState<string | undefined>(undefined);
  // Share panel state
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [userSearchQ, setUserSearchQ] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<AuthUser[]>([]);
  const [shareMsg, setShareMsg] = useState('');
  // Import shared tab
  const [shareInput, setShareInput] = useState('');
  const [shareError, setShareError] = useState('');
  // Raw skinparam paste import
  const [rawPaste, setRawPaste] = useState('');
  const [rawPasteName, setRawPasteName] = useState('');
  const [rawPasteError, setRawPasteError] = useState('');

  async function handleImportRawPaste() {
    setRawPasteError('');
    const cleaned = rawPaste.trim();
    if (!cleaned) { setRawPasteError('Paste a PlantUML style block (CSS <style>…</style> or legacy skinparam lines).'); return; }
    if (!/<\s*style\s*>|skinparam|!option|!include/i.test(cleaned)) {
      setRawPasteError("Doesn't look like a PlantUML style block — expected a <style> block or skinparam/!option lines.");
      return;
    }
    const name = rawPasteName.trim() || `Pasted style ${new Date().toISOString().slice(0, 16)}`;
    try {
      // Auto-migrate legacy skinparam to modern <style> CSS so the saved
      // style matches everything we now emit and survives PlantUML's
      // skinparam deprecation warnings.
      const modernSource = migrateStyleSource(cleaned);
      const saved = await createServerStyle(name, modernSource);
      setServerStyles(s => [saved, ...s]);
      setRawPaste('');
      setRawPasteName('');
      setTab('library');
    } catch (err) {
      setRawPasteError(err instanceof Error ? err.message : 'Failed to save style');
    }
  }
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
      const modernSource = migrateStyleSource(style.source);
      const saved = await createServerStyle(`${style.name} (imported)`, modernSource, style.description ?? undefined);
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
      const modernSource = migrateStyleSource(parsed.source);
      const saved = await createServerStyle(parsed.name, modernSource, parsed.description);
      setServerStyles(s => [saved, ...s]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import style');
    }
    // Reset the input so the same file can be re-imported
    e.target.value = '';
  }

  function handleExportStyle(style: ServerStyle) {
    // Export in the modern CSS form even if the DB still has skinparams —
    // recipients get a future-proof file regardless of when this style was saved.
    const modernSource = migrateStyleSource(style.source);
    const data = JSON.stringify({ name: style.name, description: style.description, source: modernSource }, null, 2);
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
    category: 'serious' as StyleCategory,
    _builtin: false as const, _serverId: s.id, _isGlobal: s.id === globalStyleId,
  }));
  const sharedAsPresets = sharedWithMeStyles.map(s => ({
    id: `shared-${s.id}`, name: s.name, description: s.description ?? '', block: s.source,
    category: 'serious' as StyleCategory,
    _builtin: false as const, _serverId: s.id, _isGlobal: false, _shared: true as const,
  }));

  const allLibraryStyles = [...builtinStyles, ...serverStylesAsPresets];
  const visibleStyles = categoryFilter === 'all'
    ? allLibraryStyles
    : allLibraryStyles.filter(s => s.category === categoryFilter);

  async function handleForkBuiltin(style: StylePreset) {
    setForkSource(style.block);
    setTab('create');
  }

  async function handleCopyShared(style: ServerStyle) {
    try {
      const saved = await createServerStyle(`${style.name} (copy)`, style.source, style.description ?? undefined);
      setServerStyles(s => [saved, ...s]);
      setSelectedId(saved.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Copy failed');
    }
  }

  function handleExportSharedStyle(style: ServerStyle) {
    const modernSource = migrateStyleSource(style.source);
    const data = JSON.stringify({ name: style.name, description: style.description, source: modernSource }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${style.name.replace(/\s+/g, '-').toLowerCase()}.style.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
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

              <div className="style-category-pills">
                {(['all', 'serious', 'stylish', 'fun', 'dark', 'paper', 'advanced'] as CategoryFilter[]).map(cat => (
                  <button
                    key={cat}
                    className={`pill${categoryFilter === cat ? ' active' : ''}`}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>

              {visibleStyles.map(style => (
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
                  {sharedAsPresets.map(style => {
                    const serverStyle = sharedWithMeStyles.find(s => `shared-${s.id}` === style.id);
                    return (
                      <div key={style.id} className={`style-card${style.id === selectedStyle?.id ? ' active' : ''}`}>
                        <button
                          className="style-card-clickable"
                          onClick={() => setSelectedId(style.id)}
                          style={{ background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                        >
                          <span className="badge blue">Shared</span>
                          <strong>{style.name}</strong>
                          <small>{style.description}</small>
                        </button>
                        {serverStyle && (
                          <div className="style-shared-actions" style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                            <button
                              className="btn sm"
                              onClick={(e) => { e.stopPropagation(); handleApplyPreset({ id: style.id, name: style.name, description: style.description, block: style.block }); }}
                              title="Apply this style to the current file"
                            >
                              Apply
                            </button>
                            <button
                              className="btn sm"
                              onClick={(e) => { e.stopPropagation(); onSetGlobal(style.block, style.id); }}
                              title="Use this as your global style"
                            >
                              Set global
                            </button>
                            <button
                              className="btn sm"
                              onClick={(e) => { e.stopPropagation(); handleCopyShared(serverStyle); }}
                              title="Save a copy you can edit"
                            >
                              Copy to library
                            </button>
                            <button
                              className="btn sm"
                              onClick={(e) => { e.stopPropagation(); handleExportSharedStyle(serverStyle); }}
                              title="Download as JSON"
                            >
                              Export
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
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
                      <button
                        className={`btn sm${'_isGlobal' in selectedStyle && selectedStyle._isGlobal ? ' active' : ''}${globalStyleId === selectedStyle.id ? ' active' : ''}`}
                        onClick={() => {
                          const isCurrentGlobal = ('_isGlobal' in selectedStyle && selectedStyle._isGlobal) || globalStyleId === selectedStyle.id;
                          if (isCurrentGlobal) {
                            onSetGlobal(null);
                          } else {
                            onSetGlobal(selectedStyle.block, selectedStyle.id);
                          }
                        }}
                        title="Apply this style to every diagram in this project"
                      >
                        {(('_isGlobal' in selectedStyle && selectedStyle._isGlobal) || globalStyleId === selectedStyle.id) ? '✓ Global' : 'Set as global'}
                      </button>
                      {'_builtin' in selectedStyle && selectedStyle._builtin && (
                        <button className="btn sm" onClick={() => handleForkBuiltin(selectedStyle)}>Fork to edit</button>
                      )}
                      {selectedServerStyle && (
                        <>
                          <button className="btn sm" onClick={() => handleExportStyle(selectedServerStyle)}>Export</button>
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
            initialSource={forkSource}
            onSave={(name, source) => {
              handleSaveNew(name, source);
              setForkSource(undefined);
            }}
            onCancel={() => { setTab('library'); setForkSource(undefined); }}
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
            <button className="btn primary sm" onClick={handleImportShared}>Import shared style</button>

            <div className="style-import-divider" />

            <div className="ttl small">Or paste raw <code>skinparam</code> block</div>
            <p className="style-import-hint">Drop any PlantUML style — modern <code>&lt;style&gt;</code> blocks or legacy <code>skinparam</code> lines. Skinparams are auto-converted to <code>&lt;style&gt;</code> CSS on save.</p>
            <label className="field-label">
              Style name
              <input
                value={rawPasteName}
                onChange={e => setRawPasteName(e.target.value)}
                placeholder="e.g. SpeedAdmin teal"
              />
            </label>
            <label className="field-label">
              Paste style block
              <textarea
                value={rawPaste}
                onChange={e => setRawPaste(e.target.value)}
                rows={10}
                spellCheck={false}
                placeholder={`skinparam backgroundColor #EAF4F6\nskinparam ArrowColor #06485A\nskinparam ClassBorderColor #0B8EA0\n…`}
                className="style-raw-paste-input"
              />
            </label>
            {rawPasteError && <small className="error">{rawPasteError}</small>}
            <button className="btn primary sm" onClick={handleImportRawPaste} disabled={!rawPaste.trim()}>
              Import as new style
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
