import { useEffect, useRef, useState } from 'react';
import { openFile, saveFile, fetchWorkspaceTree, renderSvg, downloadExport, createFile, createFolder, deleteFile, deleteFolder, duplicateFile, renameFile } from './api/client';
import { useAuth } from './contexts/AuthContext';
import { LoginPage } from './components/LoginPage';
import { AcceptInvitePage } from './components/AcceptInvitePage';
import { AdminStoragePanel } from './components/AdminStoragePanel';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { EditorPane } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { ExportModal } from './components/ExportModal';
import { StyleAssistant } from './components/StyleAssistant';
import { TemplateGallery } from './components/TemplateGallery';
import { SettingsModal } from './components/SettingsModal';
import { Dialog } from './components/Dialog';
import { CommandPalette } from './components/CommandPalette';
import { NewItemDialog } from './components/NewItemDialog';
import { ProfileModal } from './components/ProfileModal';
import { applyStylePreset, type StylePreset } from './editor/styleBlocks';
import { loadSettings, saveSettings, type PlantPadSettings } from './settings';
import type { DiagramTemplate } from './editor/templates';
import type { DialogProps, FileNode, OpenTab, PaneMode, RenderMode } from './types';
import type { ExportFormat, ExportOptions } from './api/client';

function minimalPlantUml(path: string): string {
  const title = path.split('/').pop()?.replace(/\.[^.]+$/, '') || 'diagram';
  return `@startuml ${title}\ntitle ${title}\n\nAlice -> Bob: hello\n\n@enduml`;
}

function normalizeDiagramPath(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (!trimmed) return '';
  return /\.[^/.]+$/.test(trimmed) ? trimmed : `${trimmed}.puml`;
}

function suggestedCopyPath(path: string): string {
  const slashIndex = path.lastIndexOf('/');
  const folder = slashIndex >= 0 ? path.slice(0, slashIndex + 1) : '';
  const filename = slashIndex >= 0 ? path.slice(slashIndex + 1) : path;
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex <= 0) return `${folder}${filename}-copy.puml`;
  return `${folder}${filename.slice(0, dotIndex)}-copy${filename.slice(dotIndex)}`;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function collectFilePaths(nodes: FileNode[]): string[] {
  return nodes.flatMap(n => n.type === 'file' ? [n.path] : collectFilePaths(n.children ?? []));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function collectFolderPaths(nodes: FileNode[]): string[] {
  return nodes.flatMap(n => n.type === 'folder' ? [n.path, ...collectFolderPaths(n.children ?? [])] : []);
}

export function App() {
  const [settings, setSettings] = useState<PlantPadSettings>(() => loadSettings());
  const [renderMode, setRenderMode] = useState<RenderMode>(() => loadSettings().renderMode);
  const [paneMode, setPaneMode] = useState<PaneMode>('split');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sidebarVisible, setSidebarVisible] = useState<boolean>(() => (loadSettings() as any).sidebarVisible ?? true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [splitPercent, setSplitPercent] = useState<number>(() => (loadSettings() as any).splitPercent ?? 50);

  // Tabs
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const activeTab = openTabs.find(t => t.id === activeTabId) ?? null;

  // Documents cache: path -> content
  const [documents, setDocuments] = useState<Record<string, string>>({});
  const [savedDocuments, setSavedDocuments] = useState<Record<string, string>>({});

  // File tree
  const [tree, setTree] = useState<FileNode[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState('connecting...');

  // Render
  const [renderResult, setRenderResult] = useState<Awaited<ReturnType<typeof renderSvg>> | null>(null);
  const [rendering, setRendering] = useState(false);

  // Modals
  const [showExport, setShowExport] = useState(false);
  const [showStyle, setShowStyle] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAdminStorage, setShowAdminStorage] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  // Dialog (replaces window.prompt / window.confirm)
  const [dialog, setDialog] = useState<DialogProps | null>(null);

  // Dark mode
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try { return localStorage.getItem('plantpad_dark') === 'true'; } catch { return false; }
  });

  // Command palette
  const [showCommandPalette, setShowCommandPalette] = useState(false);

  // Profile modal
  const [showProfile, setShowProfile] = useState(false);

  // New item dialog
  const [newItemMode, setNewItemMode] = useState<'file' | 'folder' | null>(null);

  const editorRef = useRef<{ insertAtCursor: (text: string) => void } | null>(null);
  const renderCacheRef = useRef<Record<string, { source: string; result: Awaited<ReturnType<typeof renderSvg>> }>>({});

  const { user, loading: authLoading, authEnabled } = useAuth();

  // --- Dialog helpers ---
  function showPrompt(title: string, inputLabel: string, defaultValue = '', placeholder = ''): Promise<string> {
    return new Promise((resolve, reject) => {
      setDialog({
        title,
        input: { label: inputLabel, defaultValue, placeholder },
        confirmLabel: 'OK',
        onConfirm: (v) => { setDialog(null); resolve(v ?? ''); },
        onCancel: () => { setDialog(null); reject(new Error('cancelled')); },
      });
    });
  }

  function showConfirm(title: string, message: string, confirmLabel = 'Confirm', danger = false): Promise<void> {
    return new Promise((resolve, reject) => {
      setDialog({
        title,
        message,
        confirmLabel,
        confirmDanger: danger,
        onConfirm: () => { setDialog(null); resolve(); },
        onCancel: () => { setDialog(null); reject(new Error('cancelled')); },
      });
    });
  }

  // --- Tree ---
  async function refreshTree(): Promise<FileNode[]> {
    const nodes = await fetchWorkspaceTree();
    setTree(nodes);
    return nodes;
  }

  useEffect(() => {
    refreshTree()
      .then(() => setStatusMessage('workspace connected'))
      .catch(() => setStatusMessage('backend offline'));
  }, []);

  // --- Dark mode ---
  useEffect(() => {
    document.body.classList.toggle('dark', darkMode);
    try { localStorage.setItem('plantpad_dark', String(darkMode)); } catch {}
  }, [darkMode]);

  // --- Keyboard shortcuts ---
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'k') { e.preventDefault(); setShowCommandPalette(p => !p); }
      if (e.key === 'b') { e.preventDefault(); setSidebarVisible(v => !v); }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- Tab management ---
  const source = documents[activeTab?.path ?? ''] ?? '';
  const dirty = source !== (savedDocuments[activeTab?.path ?? ''] ?? '');

  function openTab(path: string, content: string) {
    setDocuments(d => ({ ...d, [path]: content }));
    setSavedDocuments(s => ({ ...s, [path]: s[path] !== undefined ? s[path] : content }));
    setOpenTabs(tabs => {
      if (tabs.find(t => t.path === path)) return tabs;
      const name = path.split('/').pop() ?? path;
      return [...tabs, { id: path, name, path, dirty: false }];
    });
    setActiveTabId(path);
  }

  function closeTab(tabId: string) {
    setOpenTabs(tabs => {
      const idx = tabs.findIndex(t => t.id === tabId);
      const next = tabs.filter(t => t.id !== tabId);
      if (activeTabId === tabId && next.length > 0) {
        const nextTab = next[Math.min(idx, next.length - 1)];
        setActiveTabId(nextTab.id);
      } else if (next.length === 0) {
        setActiveTabId(null);
      }
      return next;
    });
  }

  // --- File operations ---
  const handleOpenPath = async (path: string) => {
    if (documents[path] !== undefined) {
      openTab(path, documents[path]);
      return;
    }
    try {
      const content = await openFile(path);
      openTab(path, content);
      setStatusMessage(`opened ${path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'failed to open file');
    }
  };

  const handleSave = async () => {
    if (!activeTab) return;
    try {
      await saveFile(activeTab.path, source);
      setSavedDocuments(s => ({ ...s, [activeTab.path]: source }));
      setStatusMessage(`saved ${activeTab.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'save failed');
    }
  };

  const handleChange = (nextSource: string) => {
    if (!activeTab) return;
    setDocuments(d => ({ ...d, [activeTab.path]: nextSource }));
  };

  const handleManualRender = () => {
    if (!activeTab) return;
    const path = activeTab.path;
    const filename = path.split('/').pop() ?? 'diagram.puml';
    setRendering(true);
    renderSvg(source, filename, settings.globalStyleSource || undefined)
      .then(result => {
        setRenderResult(result);
        renderCacheRef.current[path] = { source, result };
        setStatusMessage(result.ok ? 'rendered' : (result.error ?? 'render failed'));
      })
      .catch(() => setRenderResult({ ok: false, error: 'Preview unavailable', details: '' }))
      .finally(() => setRendering(false));
  };

  const handleNewFile = () => setNewItemMode('file');

  const handleNewFolder = () => setNewItemMode('folder');

  const handleNewItemConfirm = async (path: string) => {
    const mode = newItemMode; // capture before clearing
    setNewItemMode(null);
    if (mode === 'file') {
      const content = minimalPlantUml(path);
      try {
        await createFile(path, content);
        setSavedDocuments(s => ({ ...s, [path]: content }));
        openTab(path, content);
        await refreshTree();
        setStatusMessage(`created ${path}`);
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : 'file creation failed');
      }
    } else if (mode === 'folder') {
      try {
        await createFolder(path);
        await refreshTree();
        setStatusMessage(`created folder ${path}`);
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : 'folder creation failed');
      }
    }
  };

  const handleRename = async (node: FileNode) => {
    if (node.type !== 'file') return;
    let requestedPath: string;
    try { requestedPath = await showPrompt('Rename file', 'New path', node.path); }
    catch { return; }
    const newPath = normalizeDiagramPath(requestedPath);
    if (!newPath || newPath === node.path) return;
    try {
      const payload = await renameFile(node.path, newPath);
      const renamedPath = payload.path;
      setDocuments(d => { const n = { ...d }; if (node.path in n) { n[renamedPath] = n[node.path]; delete n[node.path]; } return n; });
      setSavedDocuments(s => { const n = { ...s }; if (node.path in n) { n[renamedPath] = n[node.path]; delete n[node.path]; } return n; });
      if (node.path in renderCacheRef.current) {
        renderCacheRef.current[renamedPath] = renderCacheRef.current[node.path];
        delete renderCacheRef.current[node.path];
      }
      setOpenTabs(tabs => tabs.map(t => t.path === node.path ? { ...t, id: renamedPath, path: renamedPath, name: renamedPath.split('/').pop() ?? renamedPath } : t));
      if (activeTabId === node.path) setActiveTabId(renamedPath);
      await refreshTree();
      setStatusMessage(`renamed to ${renamedPath}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'rename failed');
    }
  };

  const handleDuplicate = async (node: FileNode) => {
    if (node.type !== 'file') return;
    let requestedPath: string;
    try { requestedPath = await showPrompt('Duplicate to', 'Target path', suggestedCopyPath(node.path)); }
    catch { return; }
    const targetPath = normalizeDiagramPath(requestedPath);
    if (!targetPath || targetPath === node.path) return;
    try {
      const payload = await duplicateFile(node.path, targetPath);
      const content = await openFile(payload.path);
      setSavedDocuments(s => ({ ...s, [payload.path]: content }));
      openTab(payload.path, content);
      await refreshTree();
      setStatusMessage(`duplicated to ${payload.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'duplicate failed');
    }
  };

  const handleDelete = async (node: FileNode) => {
    if (node.type !== 'file') return;
    try { await showConfirm('Delete file', `Delete ${node.path}? This cannot be undone.`, 'Delete', true); }
    catch { return; }
    try {
      await deleteFile(node.path);
      setDocuments(d => { const n = { ...d }; delete n[node.path]; return n; });
      setSavedDocuments(s => { const n = { ...s }; delete n[node.path]; return n; });
      delete renderCacheRef.current[node.path];
      closeTab(node.path);
      await refreshTree();
      setStatusMessage(`deleted ${node.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'delete failed');
    }
  };

  const handleDeleteFolder = async (node: FileNode) => {
    if (node.type !== 'folder') return;
    try { await showConfirm('Delete folder', `Delete "${node.path}" and all files inside? This cannot be undone.`, 'Delete folder', true); }
    catch { return; }
    try {
      await deleteFolder(node.path);
      const folderPrefix = node.path + '/';
      setOpenTabs(tabs => tabs.filter(t => !t.path.startsWith(folderPrefix)));
      setDocuments(d => { const n = { ...d }; for (const k of Object.keys(n)) if (k.startsWith(folderPrefix)) delete n[k]; return n; });
      setSavedDocuments(s => { const n = { ...s }; for (const k of Object.keys(n)) if (k.startsWith(folderPrefix)) delete n[k]; return n; });
      for (const k of Object.keys(renderCacheRef.current)) {
        if (k.startsWith(folderPrefix)) delete renderCacheRef.current[k];
      }
      await refreshTree();
      setStatusMessage(`deleted folder ${node.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'folder delete failed');
    }
  };

  const handleMoveFile = async (sourcePath: string, targetFolder: string) => {
    const filename = sourcePath.split('/').pop() ?? sourcePath;
    const newPath = `${targetFolder}/${filename}`;
    if (newPath === sourcePath) return;
    try {
      const payload = await renameFile(sourcePath, newPath);
      setDocuments(d => { const n = { ...d }; if (sourcePath in n) { n[payload.path] = n[sourcePath]; delete n[sourcePath]; } return n; });
      setSavedDocuments(s => { const n = { ...s }; if (sourcePath in s) { n[payload.path] = n[sourcePath]; delete n[sourcePath]; } return n; });
      if (sourcePath in renderCacheRef.current) {
        renderCacheRef.current[payload.path] = renderCacheRef.current[sourcePath];
        delete renderCacheRef.current[sourcePath];
      }
      setOpenTabs(tabs => tabs.map(t => t.path === sourcePath ? { ...t, id: payload.path, path: payload.path, name: payload.path.split('/').pop() ?? payload.path } : t));
      if (activeTabId === sourcePath) setActiveTabId(payload.path);
      await refreshTree();
      setStatusMessage(`moved ${sourcePath} to ${payload.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'move failed');
    }
  };

  // --- Render ---
  useEffect(() => {
    if (!activeTab) return;
    const path = activeTab.path;
    const filename = path.split('/').pop() ?? 'diagram.puml';

    // Cache hit: source hasn't changed since the last successful render for this file.
    const cached = renderCacheRef.current[path];
    if (cached && cached.source === source) {
      setRenderResult(cached.result);
      return;
    }

    // Manual mode: never auto-render — user clicks the Render button in PreviewPane.
    if (renderMode === 'manual') return;

    // Live mode: debounce 450 ms, then render and update cache.
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRendering(true);
      renderSvg(source, filename, settings.globalStyleSource || undefined)
        .then(result => {
          if (!cancelled) {
            setRenderResult(result);
            renderCacheRef.current[path] = { source, result };
            setStatusMessage(result.ok ? 'rendered' : (result.error ?? 'render failed'));
          }
        })
        .catch(() => {
          if (!cancelled) setRenderResult({ ok: false, error: 'Preview unavailable', details: '' });
        })
        .finally(() => { if (!cancelled) setRendering(false); });
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [activeTab?.path, source, renderMode]);

  // --- Export ---
  const handleExport = async (format: ExportFormat, options?: ExportOptions) => {
    setExporting(format);
    try {
      await downloadExport(format, source, activeTab?.path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'diagram', options);
      setStatusMessage(`exported ${format.toUpperCase()}`);
      setShowExport(false);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'export failed');
      throw error;
    } finally { setExporting(null); }
  };

  const handleApplyStyle = (preset: StylePreset) => {
    if (!activeTab) return;
    const styledSource = applyStylePreset(source, preset);
    setDocuments(d => ({ ...d, [activeTab.path]: styledSource }));
    setShowStyle(false);
  };

  const handleCreateTemplate = async (template: DiagramTemplate) => {
    const path = `templates/${Date.now()}-${template.filename}`;
    try {
      await createFile(path, template.source);
      setSavedDocuments(s => ({ ...s, [path]: template.source }));
      openTab(path, template.source);
      setShowTemplates(false);
      await refreshTree();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'template creation failed');
    }
  };

  const handleSettingsChange = (next: PlantPadSettings) => {
    setSettings(next);
    setRenderMode(next.renderMode);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setSidebarVisible((next as any).sidebarVisible ?? true);
  };

  const handleSetGlobalStyle = (source: string | null, id?: string) => {
    setSettings(s => ({
      ...s,
      globalStyleSource: source ?? undefined,
      globalStyleId: id,
    }));
  };

  const handleRenderModeChange = (mode: RenderMode) => {
    setRenderMode(mode);
    setSettings(s => ({ ...s, renderMode: mode }));
  };

  useEffect(() => { saveSettings({ ...settings, sidebarVisible, splitPercent } as PlantPadSettings); }, [settings, sidebarVisible, splitPercent]);

  // --- Pane resize drag ---
  const splitDragging = useRef(false);
  const handleSplitMouseDown = () => {
    splitDragging.current = true;
    const onMove = (e: MouseEvent) => {
      if (!splitDragging.current) return;
      const container = document.querySelector('.split') as HTMLElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      setSplitPercent(Math.min(80, Math.max(20, pct)));
    };
    const onUp = () => { splitDragging.current = false; window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // --- Auth guard (after ALL hooks) ---
  // Invite route detection
  const params = new URLSearchParams(window.location.search);
  const inviteToken = params.get('token');
  const isAcceptInvite = window.location.pathname === '/accept-invite' && !!inviteToken;
  if (isAcceptInvite) return <AcceptInvitePage token={inviteToken!} />;

  if (authEnabled && authLoading) return <div className="app-loading">Loading…</div>;
  if (authEnabled && !user) return <LoginPage />;

  const splitStyle = paneMode === 'editor' ? { gridTemplateColumns: '1fr 0px 0px' }
    : paneMode === 'preview' ? { gridTemplateColumns: '0px 0px 1fr' }
    : { gridTemplateColumns: `${splitPercent}fr 6px ${100 - splitPercent}fr` };

  const commands = [
    { id: 'new-file', label: 'New File', kbd: '⌘N', onRun: handleNewFile },
    { id: 'new-folder', label: 'New Folder', onRun: handleNewFolder },
    { id: 'save', label: 'Save', kbd: '⌘S', onRun: handleSave },
    { id: 'export', label: 'Export…', kbd: '⌘E', onRun: () => setShowExport(true) },
    { id: 'templates', label: 'Browse Templates', onRun: () => setShowTemplates(true) },
    { id: 'style', label: 'Style Assistant', onRun: () => setShowStyle(true) },
    { id: 'settings', label: 'Settings', onRun: () => setShowSettings(true) },
    { id: 'sidebar', label: 'Toggle Sidebar', kbd: '⌘B', onRun: () => setSidebarVisible(v => !v) },
    { id: 'dark', label: `${darkMode ? 'Disable' : 'Enable'} Dark Mode`, onRun: () => setDarkMode(d => !d) },
    { id: 'render', label: `Switch to ${renderMode === 'live' ? 'Manual' : 'Live'} Render`, onRun: () => handleRenderModeChange(renderMode === 'live' ? 'manual' : 'live') },
  ];

  return (
    <div className="app">
      <Header
        renderMode={renderMode}
        onRenderModeChange={handleRenderModeChange}
        onOpenExport={() => setShowExport(true)}
        onOpenStyle={() => setShowStyle(true)}
        onOpenTemplates={() => setShowTemplates(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenAdminStorage={() => setShowAdminStorage(true)}
        sidebarVisible={sidebarVisible}
        onToggleSidebar={() => setSidebarVisible(v => !v)}
        onNewFile={handleNewFile}
        onNewFolder={handleNewFolder}
        onSave={handleSave}
        hasActiveFile={!!activeTab}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(d => !d)}
        onQuickAction={() => setShowCommandPalette(true)}
        onOpenProfile={() => setShowProfile(true)}
        currentUser={user}
      />
      <div className={`workspace${sidebarVisible ? '' : ' sidebar-hidden'}`}>
        <Sidebar
          tree={tree}
          activePath={activeTab?.path ?? ''}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onPick={node => handleOpenPath(node.path)}
          onNewFile={handleNewFile}
          onNewFolder={handleNewFolder}
          onRename={handleRename}
          onDuplicate={handleDuplicate}
          onDelete={handleDelete}
          onDeleteFolder={handleDeleteFolder}
          onMoveFile={handleMoveFile}
        />
        <main className="main">
          <div className="tabs">
            {openTabs.map(tab => {
              const isDirty = (documents[tab.path] ?? '') !== (savedDocuments[tab.path] ?? '');
              return (
                <div key={tab.id} className={`tab${tab.id === activeTabId ? ' active' : ''}`} onClick={() => setActiveTabId(tab.id)}>
                  {isDirty && <span className="dirty" />}
                  {tab.name}
                  <button className="tab-close" onClick={e => { e.stopPropagation(); closeTab(tab.id); }} title="Close tab">x</button>
                </div>
              );
            })}
            {openTabs.length === 0 && <div className="tab-empty">Open a file from the sidebar</div>}
          </div>
          <div className="split" style={splitStyle}>
            <EditorPane
              ref={editorRef}
              source={source}
              path={activeTab?.path ?? ''}
              dirty={dirty}
              onChange={handleChange}
              onSave={handleSave}
              maximized={paneMode === 'editor'}
              onMaximize={() => setPaneMode(m => m === 'editor' ? 'split' : 'editor')}
            />
            <div className="split-handle" onMouseDown={handleSplitMouseDown} onDoubleClick={() => setSplitPercent(50)} />
            <PreviewPane
              result={renderResult}
              rendering={rendering}
              onOpenExport={() => setShowExport(true)}
              maximized={paneMode === 'preview'}
              onMaximize={() => setPaneMode(m => m === 'preview' ? 'split' : 'preview')}
              renderMode={renderMode}
              onManualRender={handleManualRender}
            />
          </div>
        </main>
      </div>
      <StatusBar line={1} col={1} renderMode={renderMode} message={statusMessage} />
      {showExport && <ExportModal onClose={() => setShowExport(false)} onExport={handleExport} exporting={exporting} />}
      {showStyle && (
        <StyleAssistant
          onClose={() => setShowStyle(false)}
          onApply={handleApplyStyle}
          onSetGlobal={handleSetGlobalStyle}
          globalStyleId={settings.globalStyleId}
        />
      )}
      {showTemplates && <TemplateGallery onClose={() => setShowTemplates(false)} onCreate={handleCreateTemplate} />}
      {showSettings && <SettingsModal settings={settings} onClose={() => setShowSettings(false)} onChange={handleSettingsChange} />}
      {showAdminStorage && (
        <div className="scrim" onMouseDown={() => setShowAdminStorage(false)}>
          <div className="modal admin-storage-modal" onMouseDown={e => e.stopPropagation()}>
            <div className="modal-hdr">
              <div className="ttl">Admin — Storage &amp; Files</div>
              <button className="modal-close" onClick={() => setShowAdminStorage(false)}>×</button>
            </div>
            <AdminStoragePanel />
          </div>
        </div>
      )}
      {dialog && <Dialog {...dialog} />}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
      {newItemMode && (
        <NewItemDialog
          mode={newItemMode}
          tree={tree}
          initialFolder={activeTab?.path.includes('/') ? activeTab.path.split('/').slice(0, -1).join('/') : ''}
          onConfirm={handleNewItemConfirm}
          onCancel={() => setNewItemMode(null)}
        />
      )}
      {showCommandPalette && (
        <CommandPalette commands={commands} onClose={() => setShowCommandPalette(false)} />
      )}
    </div>
  );
}
