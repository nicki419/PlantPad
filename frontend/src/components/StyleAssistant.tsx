import { useEffect, useState } from 'react';
import {
  fetchStyles, createServerStyle, updateServerStyle, deleteServerStyle,
  fetchSharedStyle, generateShareToken, shareStyleWithUser,
  searchUsers,
  type ServerStyle, type AuthUser, type StyleClass,
} from '../api/client';
import { StyleCreator } from './StyleCreator';

// Import STYLE_PRESETS from the project's canonical location:
import { STYLE_PRESETS, CATEGORY_LABELS, type StylePreset, type StyleCategory } from '../editor/styleBlocks';

type Tab = 'library' | 'shared' | { kind: 'create'; source?: string } | { kind: 'edit'; style: ServerStyle };
type CategoryFilter = 'all' | StyleCategory;

interface Props {
  onClose: () => void;
  onApply: (preset: StylePreset) => void;
  onSetGlobal: (source: string | null, id?: string) => void;
  globalStyleId?: string;
}

function ClassCount({ classes }: { classes: StyleClass[] }) {
  return classes.length > 0
    ? <span className="badge muted">{classes.length} {classes.length === 1 ? 'class' : 'classes'}</span>
    : null;
}

export function StyleAssistant({ onClose, onApply, onSetGlobal, globalStyleId }: Props) {
  const [tab, setTab] = useState<Tab>('library');
  const [serverStyles, setServerStyles] = useState<ServerStyle[]>([]);
  const [sharedWithMeStyles, setSharedWithMeStyles] = useState<ServerStyle[]>([]);
  const [loadingStyles, setLoadingStyles] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const editor = typeof tab === 'object' ? tab : null;
  const editingStyle = editor?.kind === 'edit' ? editor.style : undefined;
  // Share panel state
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [userSearchQ, setUserSearchQ] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<AuthUser[]>([]);
  const [shareMsg, setShareMsg] = useState('');
  // Import shared tab
  const [shareInput, setShareInput] = useState('');
  const [shareError, setShareError] = useState('');
  // Raw paste import for CSS style blocks and legacy directives
  const [rawPaste, setRawPaste] = useState('');
  const [rawPasteName, setRawPasteName] = useState('');
  const [rawPasteError, setRawPasteError] = useState('');

  async function handleImportRawPaste() {
    setRawPasteError('');
    const cleaned = rawPaste.trim();
    if (!cleaned) { setRawPasteError('Paste a <style> block or skinparam / !option / !include lines first.'); return; }
    if (!/skinparam|!option|!include|<style\s*>[\s\S]*?<\/style\s*>/i.test(cleaned)) {
      setRawPasteError("Doesn't look like PlantUML style text — expected a <style> block or skinparam / !option / !include lines.");
      return;
    }
    const name = rawPasteName.trim() || `Pasted style ${new Date().toISOString().slice(0, 16)}`;
    try {
      const saved = await createServerStyle(name, cleaned);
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

  function openTab(next: Tab) {
    setSaveError('');
    setTab(next);
  }

  async function handleSave(name: string, source: string, description: string, classes: StyleClass[]) {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const saved = editingStyle
        ? await updateServerStyle(editingStyle.id, { name, source, description: description || null, classes })
        : await createServerStyle(name, source, description || undefined, classes);
      setServerStyles(styles => [saved, ...styles.filter(style => style.id !== saved.id)]);
      if (editingStyle && globalStyleId === saved.id) onSetGlobal(saved.resolved_source, saved.id);
      setSelectedId(saved.id);
      setTab('library');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save style');
    } finally {
      setSaving(false);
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
      const saved = await createServerStyle(`${style.name} (imported)`, style.source, style.description ?? undefined, style.classes ?? []);
      setServerStyles(s => [saved, ...s]);
      setTab('library');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not import — invalid or expired link');
    }
  }

  async function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (typeof parsed.name !== 'string' || !parsed.name.trim() || typeof parsed.source !== 'string') {
        throw new Error('Invalid style file — must have name and source');
      }
      if (parsed.classes !== undefined && !Array.isArray(parsed.classes)) throw new Error('Invalid style file — classes must be an array');
      const saved = await createServerStyle(parsed.name, parsed.source, parsed.description, parsed.classes);
      setServerStyles(s => [saved, ...s]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import style');
    }
    // Reset the input so the same file can be re-imported
    e.target.value = '';
  }

  function handleExportStyle(style: ServerStyle) {
    const data = JSON.stringify({ name: style.name, description: style.description, source: style.source, classes: style.classes ?? [] }, null, 2);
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

  const builtinStyles = STYLE_PRESETS.map(s => ({ ...s, _builtin: true, _classes: [] as StyleClass[], _serverStyle: null }));
  const toPreset = (s: ServerStyle, shared = false) => ({
    id: shared ? `shared-${s.id}` : s.id,
    name: s.name, description: s.description ?? '', block: s.resolved_source ?? s.source,
    category: 'serious' as StyleCategory,
    _builtin: false, _classes: s.classes ?? [], _serverStyle: s,
  });
  const serverStylesAsPresets = serverStyles.map(s => toPreset(s));
  const sharedAsPresets = sharedWithMeStyles.map(s => toPreset(s, true));

  const allLibraryStyles = [...builtinStyles, ...serverStylesAsPresets];
  const visibleStyles = categoryFilter === 'all'
    ? allLibraryStyles
    : allLibraryStyles.filter(s => s.category === categoryFilter);

  async function handleCopyShared(style: ServerStyle) {
    try {
      const saved = await createServerStyle(`${style.name} (copy)`, style.source, style.description ?? undefined, style.classes ?? []);
      setServerStyles(s => [saved, ...s]);
      setSelectedId(saved.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Copy failed');
    }
  }

  const selectedStyle = [...allLibraryStyles, ...sharedAsPresets].find(s => s.id === selectedId) ?? allLibraryStyles[0];
  const selectedServerStyle = selectedStyle?._serverStyle;
  const selectedIsShared = sharedAsPresets.some(s => s.id === selectedStyle?.id);
  const isGlobal = (style: typeof selectedStyle) => (style._serverStyle?.id ?? style.id) === globalStyleId;

  function toggleGlobal(style: typeof selectedStyle) {
    if (isGlobal(style)) onSetGlobal(null);
    else onSetGlobal(style.block, style._serverStyle?.id ?? style.id);
  }

  return (
    <div className="scrim" onMouseDown={saving ? undefined : onClose}>
      <div className="modal style-studio" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Style Studio</div>
          <button className="modal-close" onClick={onClose} disabled={saving}>×</button>
        </div>

        <div className="style-studio-tabs">
          <button className={tab === 'library' ? 'active' : ''} disabled={saving} onClick={() => openTab('library')}>Library</button>
          <button className={editor ? 'active' : ''} disabled={saving} onClick={() => { if (!editor) openTab({ kind: 'create' }); }}>
            {editingStyle ? 'Edit style' : '+ Create'}
          </button>
          <button className={tab === 'shared' ? 'active' : ''} disabled={saving} onClick={() => openTab('shared')}>Import shared</button>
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
                  className={`style-card${style.id === selectedStyle?.id ? ' active' : ''}${isGlobal(style) ? ' global' : ''}`}
                  onClick={() => { setSelectedId(style.id); setShowSharePanel(false); setShareToken(null); setShareMsg(''); }}
                >
                  <div className="style-card-badges">
                    {style._builtin
                      ? <span className="badge muted">Built-in</span>
                      : <span className="badge">Saved</span>}
                    {isGlobal(style) && <span className="badge green">Global</span>}
                    <ClassCount classes={style._classes} />
                  </div>
                  <strong>{style.name}</strong>
                  <small>{style.description}</small>
                </button>
              ))}

              {sharedAsPresets.length > 0 && (
                <>
                  <div className="style-section-header">Shared with me</div>
                  {sharedAsPresets.map(style => {
                    const serverStyle = style._serverStyle;
                    return (
                      <div key={style.id} className={`style-card${style.id === selectedStyle?.id ? ' active' : ''}`}>
                        <button
                          className="style-card-clickable"
                          onClick={() => { setSelectedId(style.id); setShowSharePanel(false); }}
                          style={{ background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                        >
                          <div className="style-card-badges">
                            <span className="badge blue">Shared</span>
                            {isGlobal(style) && <span className="badge green">Global</span>}
                            <ClassCount classes={style._classes} />
                          </div>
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
                              onClick={(e) => { e.stopPropagation(); toggleGlobal(style); }}
                              title="Use this as your global style"
                            >
                              {isGlobal(style) ? '✓ Global' : 'Set global'}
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
                              onClick={(e) => { e.stopPropagation(); handleExportStyle(serverStyle); }}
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
                      <ClassCount classes={selectedStyle._classes} />
                    </div>
                    <div className="style-detail-actions">
                      <button
                        className={`btn sm${isGlobal(selectedStyle) ? ' active' : ''}`}
                        onClick={() => toggleGlobal(selectedStyle)}
                        title="Apply this style to every diagram in this project"
                      >
                        {isGlobal(selectedStyle) ? '✓ Global' : 'Set as global'}
                      </button>
                      {selectedStyle._builtin && (
                        <button className="btn sm" onClick={() => openTab({ kind: 'create', source: selectedStyle.block })}>Fork to edit</button>
                      )}
                      {selectedServerStyle && (
                        <>
                          <button className="btn sm" onClick={() => handleExportStyle(selectedServerStyle)}>Export</button>
                          {selectedIsShared ? (
                            <button className="btn sm" onClick={() => handleCopyShared(selectedServerStyle)}>Copy to library</button>
                          ) : (
                            <>
                              <button className="btn sm" onClick={() => openTab({ kind: 'edit', style: selectedServerStyle })}>Edit</button>
                              <button className="btn sm" onClick={() => { setShowSharePanel(p => !p); setShareToken(null); setShareMsg(''); }}>Share</button>
                              <button className="btn sm danger" onClick={() => handleDelete(selectedServerStyle.id)}>Delete</button>
                            </>
                          )}
                        </>
                      )}
                      <button className="btn primary sm" onClick={() => handleApplyPreset({ id: selectedStyle.id, name: selectedStyle.name, description: selectedStyle.description, block: selectedStyle.block })}>Apply to file</button>
                    </div>
                  </div>

                  {showSharePanel && selectedServerStyle && !selectedIsShared && (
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

        {editor && (
          <StyleCreator
            initialStyle={editingStyle}
            initialSource={editor.kind === 'create' ? editor.source : undefined}
            saving={saving}
            saveError={saveError}
            onSave={handleSave}
            onCancel={() => openTab('library')}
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

            <div className="ttl small">Or paste a raw style block</div>
            <p className="style-import-hint">Drop a PlantUML style snippet: a <code>{'<style> … </style>'}</code> block, or legacy <code>skinparam</code> / <code>!option</code> lines. Comments and blank lines are kept.</p>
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
                placeholder={`<style>\ndocument { BackGroundColor #EAF4F6 }\narrow { LineColor #06485A }\nelement { class { LineColor #0B8EA0 } }\n</style>`}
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
