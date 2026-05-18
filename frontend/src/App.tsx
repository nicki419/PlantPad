import { useEffect, useRef, useState } from 'react';
import {
  openFile, saveFile, fetchWorkspaceTree, renderSvg, downloadExport,
  createFile, createFolder, deleteFile, deleteFolder, duplicateFile, renameFile,
  projectsApi,
} from './api/client';
import { useAuth } from './contexts/AuthContext';
import { LoginPage } from './components/LoginPage';
import { AcceptInvitePage } from './components/AcceptInvitePage';
import { AcceptSharePage } from './components/AcceptSharePage';
import { EmbedPage } from './components/EmbedPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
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
import { BillingModal } from './components/BillingModal';
import { CheatsheetPanel } from './components/CheatsheetPanel';
import { PlantyPanel } from './components/PlantyPanel';
import { VisualEditor } from './components/VisualEditor';
import { VersionHistoryModal } from './components/VersionHistoryModal';
import { applyStylePreset, type StylePreset } from './editor/styleBlocks';
import { formatPlantUml } from './lib/plantumlFormatter';
import { detectFormat } from './lib/diagramFormat';
import { renderMermaid } from './lib/mermaidRender';
import { loadSettings, saveSettings, type PlantPadSettings } from './settings';
import type { DiagramTemplate } from './editor/templates';
import type { DialogProps, FileNode, OpenTab, PaneMode, Project, RenderMode } from './types';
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

  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);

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

  // Surface ?google_linked=1 redirect after a Google sign-in attached to an existing account.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('google_linked') === '1') {
      setStatusMessage('Your Google account is now linked to this PlantPad account.');
      p.delete('google_linked');
      window.history.replaceState({}, '', window.location.pathname + (p.toString() ? `?${p}` : ''));
    }
  }, []);

  // Render
  const [renderResult, setRenderResult] = useState<Awaited<ReturnType<typeof renderSvg>> | null>(null);
  const [rendering, setRendering] = useState(false);

  // Modals
  const [showExport, setShowExport] = useState(false);
  const [showStyle, setShowStyle] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAdminStorage, setShowAdminStorage] = useState(false);
  const [showPlanty, setShowPlanty] = useState(false);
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
  const [showBilling, setShowBilling] = useState(false);
  const [showCheatsheet, setShowCheatsheet] = useState<boolean>(() => {
    // Remember the last toggle state across reloads.
    try { return localStorage.getItem('plantpad.cheatsheet.open') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('plantpad.cheatsheet.open', showCheatsheet ? '1' : '0'); } catch { /* ignore */ }
  }, [showCheatsheet]);

  // ?billing=success / ?billing=cancel — pop the billing modal so the user
  // sees their new plan reflected (or the error) right after Stripe redirects.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const billingFlag = p.get('billing');
    if (billingFlag) {
      setShowBilling(true);
      p.delete('billing');
      window.history.replaceState({}, '', window.location.pathname + (p.toString() ? `?${p}` : ''));
    }
  }, []);

  // Visual editor
  const [visualMode, setVisualMode] = useState(false);
  useEffect(() => { setVisualMode(false); }, [activeTabId]);

  // New item dialog
  const [newItemMode, setNewItemMode] = useState<'file' | 'folder' | null>(null);

  // Version history modal — null = closed, string = path being browsed.
  const [historyForPath, setHistoryForPath] = useState<string | null>(null);

  const editorRef = useRef<{ insertAtCursor: (text: string) => void } | null>(null);
  const renderCacheRef = useRef<Record<string, { source: string; globalStyle: string; result: Awaited<ReturnType<typeof renderSvg>> }>>({});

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

  useEffect(() => {
    if (authEnabled && !user) return;
    projectsApi.list()
      .then(loaded => {
        setProjects(loaded);
        // Support `?project=ID` so the accept-share redirect can deep-link to the
        // just-joined project; otherwise keep current selection or first item.
        const urlProjectId = Number(new URLSearchParams(window.location.search).get('project') || 0);
        const fromUrl = urlProjectId ? loaded.find(p => p.id === urlProjectId) : undefined;
        setActiveProject(current => fromUrl ?? current ?? loaded[0] ?? null);
        if (fromUrl) {
          const url = new URL(window.location.href);
          url.searchParams.delete('project');
          window.history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : ''));
        }
        if (loaded.length === 0) setStatusMessage('No projects yet. Create one from the project switcher.');
      })
      .catch(error => setStatusMessage(error instanceof Error ? error.message : 'failed to load projects'));
  }, [authEnabled, user]);

  // --- Tree ---
  async function refreshTree(projectId = activeProject?.id): Promise<FileNode[]> {
    if (!projectId) {
      setTree([]);
      return [];
    }
    const nodes = await fetchWorkspaceTree(projectId);
    setTree(nodes);
    return nodes;
  }

  useEffect(() => {
    if (!activeProject) {
      setTree([]);
      return;
    }
    setOpenTabs([]);
    setActiveTabId(null);
    setDocuments({});
    setSavedDocuments({});
    renderCacheRef.current = {};
    refreshTree(activeProject.id)
      .then(() => setStatusMessage(`project: ${activeProject.name}`))
      .catch(() => setStatusMessage('backend offline'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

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

  // Ctrl+S in visual mode (EditorPane is unmounted so its shortcut is gone)
  useEffect(() => {
    if (!visualMode) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); handleSave(); }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visualMode, activeTabId]);

  // Format current source. Two bindings:
  //  • Shift+Cmd/Ctrl+F — Prettier-style
  //  • Shift+Cmd/Ctrl+I — IDE-style "format document" (VS Code, IntelliJ)
  // Works in both text and visual modes.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f' || k === 'i') {
        e.preventDefault();
        handleFormat();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId]);

  // --- Tab management ---
  const source = documents[activeTab?.path ?? ''] ?? '';
  const dirty = source !== (savedDocuments[activeTab?.path ?? ''] ?? '');

  // Recent files — most-recently-opened path list, persisted per project.
  // `pushRecent` is called on every successful file open; the dropdown in the
  // File menu reads from localStorage on render so it stays in sync across
  // tabs of the same browser session.
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  useEffect(() => {
    if (!activeProject) { setRecentFiles([]); return; }
    try {
      const raw = localStorage.getItem(`plantpad.recent.${activeProject.id}`);
      setRecentFiles(raw ? (JSON.parse(raw) as string[]).filter(s => typeof s === 'string') : []);
    } catch { setRecentFiles([]); }
  }, [activeProject?.id]);
  function pushRecent(path: string) {
    if (!activeProject) return;
    setRecentFiles(prev => {
      const next = [path, ...prev.filter(p => p !== path)].slice(0, 10);
      try { localStorage.setItem(`plantpad.recent.${activeProject.id}`, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  function openTab(path: string, content: string) {
    setDocuments(d => ({ ...d, [path]: content }));
    setSavedDocuments(s => ({ ...s, [path]: s[path] !== undefined ? s[path] : content }));
    pushRecent(path);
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
    if (!activeProject) return;
    if (documents[path] !== undefined) {
      openTab(path, documents[path]);
      return;
    }
    try {
      const content = await openFile(path, activeProject.id);
      openTab(path, content);
      setStatusMessage(`opened ${path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'failed to open file');
    }
  };

  const handleSave = async () => {
    if (!activeTab || !activeProject) return;
    if (activeProject.role === 'viewer') {
      setStatusMessage('read-only · viewer access does not allow saving');
      return;
    }
    try {
      await saveFile(activeTab.path, source, activeProject.id);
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

  const handleFormat = () => {
    if (!activeTab) return;
    const { source: formatted, stats } = formatPlantUml(source);
    if (formatted === source) {
      setStatusMessage('already clean');
      return;
    }
    setDocuments(d => ({ ...d, [activeTab.path]: formatted }));
    const bits: string[] = [];
    if (stats.duplicateSkinparamsRemoved) bits.push(`${stats.duplicateSkinparamsRemoved} dup skinparam${stats.duplicateSkinparamsRemoved > 1 ? 's' : ''}`);
    if (stats.deprecatedRemoved) bits.push(`${stats.deprecatedRemoved} deprecated`);
    if (stats.handwrittenRewritten) bits.push(`handwritten rewritten`);
    if (stats.blankLinesCollapsed) bits.push(`${stats.blankLinesCollapsed} blank line${stats.blankLinesCollapsed > 1 ? 's' : ''}`);
    setStatusMessage(`formatted${bits.length ? ` · ${bits.join(', ')}` : ''}`);
  };

  // Autosave: debounce 1.5s after the latest edit, persist per-user via the project.
  useEffect(() => {
    if (!activeTab || !activeProject) return;
    // Viewers can't save — skip the autosave so we don't spam the backend
    // with 403s. The editor is also locked read-only at the CodeMirror
    // layer, so this is just belt-and-braces for any programmatic edit.
    if (activeProject.role === 'viewer') return;
    const path = activeTab.path;
    const current = documents[path];
    if (current === undefined) return;
    if (savedDocuments[path] === current) return;
    const timer = window.setTimeout(() => {
      saveFile(path, current, activeProject.id)
        .then(() => {
          setSavedDocuments(s => ({ ...s, [path]: current }));
          setStatusMessage('autosaved');
        })
        .catch(err => {
          setStatusMessage(err instanceof Error ? `autosave failed: ${err.message}` : 'autosave failed');
        });
    }, 1500);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documents, activeTab?.path, activeProject?.id]);

  const handleManualRender = () => {
    if (!activeTab || !activeProject) return;
    const path = activeTab.path;
    const filename = path.split('/').pop() ?? 'diagram.puml';
    setRendering(true);
    const globalStyle = settings.globalStyleSource ?? '';
    const fmt = detectFormat(source);
    const renderPromise = fmt === 'mermaid'
      ? renderMermaid(source)
      : renderSvg(source, filename, globalStyle || undefined, activeProject.id);
    renderPromise
      .then(result => {
        setRenderResult(result);
        renderCacheRef.current[path] = { source, globalStyle, result };
        setStatusMessage(result.ok ? `rendered (${fmt})` : (result.error ?? 'render failed'));
      })
      .catch(() => setRenderResult({ ok: false, error: 'Preview unavailable', details: '' }))
      .finally(() => setRendering(false));
  };

  const handleNewFile = () => setNewItemMode('file');

  const handleNewFolder = () => setNewItemMode('folder');

  const handleNewItemConfirm = async (path: string) => {
    const mode = newItemMode; // capture before clearing
    setNewItemMode(null);
    if (!activeProject) return;
    if (mode === 'file') {
      const content = minimalPlantUml(path);
      try {
        await createFile(path, content, activeProject.id);
        setSavedDocuments(s => ({ ...s, [path]: content }));
        openTab(path, content);
        await refreshTree();
        setStatusMessage(`created ${path}`);
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : 'file creation failed');
      }
    } else if (mode === 'folder') {
      try {
        await createFolder(path, activeProject.id);
        await refreshTree();
        setStatusMessage(`created folder ${path}`);
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : 'folder creation failed');
      }
    }
  };

  const handleRename = async (node: FileNode) => {
    if (node.type !== 'file' || !activeProject) return;
    let requestedPath: string;
    try { requestedPath = await showPrompt('Rename file', 'New path', node.path); }
    catch { return; }
    const newPath = normalizeDiagramPath(requestedPath);
    if (!newPath || newPath === node.path) return;
    try {
      const payload = await renameFile(node.path, newPath, activeProject.id);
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
    if (node.type !== 'file' || !activeProject) return;
    let requestedPath: string;
    try { requestedPath = await showPrompt('Duplicate to', 'Target path', suggestedCopyPath(node.path)); }
    catch { return; }
    const targetPath = normalizeDiagramPath(requestedPath);
    if (!targetPath || targetPath === node.path) return;
    try {
      const payload = await duplicateFile(node.path, targetPath, activeProject.id);
      const content = await openFile(payload.path, activeProject.id);
      setSavedDocuments(s => ({ ...s, [payload.path]: content }));
      openTab(payload.path, content);
      await refreshTree();
      setStatusMessage(`duplicated to ${payload.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'duplicate failed');
    }
  };

  const handleDelete = async (node: FileNode) => {
    if (node.type !== 'file' || !activeProject) return;
    try { await showConfirm('Delete file', `Delete ${node.path}? This cannot be undone.`, 'Delete', true); }
    catch { return; }
    try {
      await deleteFile(node.path, activeProject.id);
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
    if (node.type !== 'folder' || !activeProject) return;
    try { await showConfirm('Delete folder', `Delete "${node.path}" and all files inside? This cannot be undone.`, 'Delete folder', true); }
    catch { return; }
    try {
      await deleteFolder(node.path, activeProject.id);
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

  // Desktop drag-drop import: writes the dropped file into the project root.
  // If the name collides, appends `-N` until unique.
  const handleImportFile = async (name: string, content: string) => {
    if (!activeProject) return;
    const normalize = (s: string) => /\.(puml|plantuml|wsd|iuml)$/i.test(s) ? s : `${s.replace(/\.[^.]+$/, '')}.puml`;
    const baseName = normalize(name);
    let path = baseName;
    const existing = new Set(collectFilePaths(tree));
    let n = 2;
    while (existing.has(path)) {
      const m = baseName.match(/^(.*?)(\.\w+)?$/);
      const stem = m ? m[1] : baseName;
      const ext = m && m[2] ? m[2] : '.puml';
      path = `${stem}-${n}${ext}`;
      n++;
      if (n > 100) break;
    }
    try {
      const payload = await createFile(path, content, activeProject.id);
      await refreshTree();
      openTab(payload.path, content);
      setStatusMessage(`imported ${payload.path}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'import failed');
    }
  };

  const handleMoveFile = async (sourcePath: string, targetFolder: string) => {
    if (!activeProject) return;
    const filename = sourcePath.split('/').pop() ?? sourcePath;
    const newPath = `${targetFolder}/${filename}`;
    if (newPath === sourcePath) return;
    try {
      const payload = await renameFile(sourcePath, newPath, activeProject.id);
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
    if (!activeTab || !activeProject) return;
    const path = activeTab.path;
    const filename = path.split('/').pop() ?? 'diagram.puml';

    const globalStyle = settings.globalStyleSource ?? '';

    // Cache hit: source AND global style both unchanged since the last successful render.
    const cached = renderCacheRef.current[path];
    if (cached && cached.source === source && cached.globalStyle === globalStyle) {
      setRenderResult(cached.result);
      return;
    }

    // Manual mode: never auto-render — user clicks the Render button in PreviewPane.
    if (renderMode === 'manual') return;

    // Live mode: debounce 450 ms, then render and update cache.
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRendering(true);
      const fmt = detectFormat(source);
      const renderPromise = fmt === 'mermaid'
        ? renderMermaid(source)
        : renderSvg(source, filename, globalStyle || undefined, activeProject.id);
      renderPromise
        .then(result => {
          if (!cancelled) {
            setRenderResult(result);
            renderCacheRef.current[path] = { source, globalStyle, result };
            setStatusMessage(result.ok ? `rendered (${fmt})` : (result.error ?? 'render failed'));
          }
        })
        .catch(() => {
          if (!cancelled) setRenderResult({ ok: false, error: 'Preview unavailable', details: '' });
        })
        .finally(() => { if (!cancelled) setRendering(false); });
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [activeTab?.path, source, renderMode, activeProject?.id, settings.globalStyleSource]);

  // --- Export ---
  // Pick the download filename, in order of preference:
  //   1. `title XYZ` line inside the diagram (slugified)
  //   2. the file name on disk, without extension
  //   3. literal "diagram"
  function exportFilename(): string {
    const titleMatch = source.match(/^\s*title\s+(.+?)\s*$/mi);
    const titleSlug = titleMatch
      ? titleMatch[1].trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
      : '';
    if (titleSlug) return titleSlug;
    const fromPath = activeTab?.path.split('/').pop()?.replace(/\.[^.]+$/, '');
    return fromPath || 'diagram';
  }

  const handleExport = async (format: ExportFormat, options?: ExportOptions) => {
    if (!activeProject) return;
    setExporting(format);
    try {
      await downloadExport(format, source, exportFilename(), options, activeProject.id, settings.globalStyleSource || undefined);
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
    if (!activeProject) return;
    const existingPaths = new Set(collectFilePaths(tree));
    const base = `templates/${template.filename}`;
    let path = base;
    if (existingPaths.has(path)) {
      const dot = base.lastIndexOf('.');
      const stem = dot >= 0 ? base.slice(0, dot) : base;
      const ext = dot >= 0 ? base.slice(dot) : '';
      let n = 2;
      while (existingPaths.has(`${stem}-${n}${ext}`)) n++;
      path = `${stem}-${n}${ext}`;
    }
    try {
      await createFile(path, template.source, activeProject.id);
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
  const isResetPassword = window.location.pathname === '/reset-password' && !!params.get('token');
  if (isResetPassword) return <ResetPasswordPage token={params.get('token')!} />;
  // Public embed: /embed/<token> — minimal SVG-only view, no auth.
  const embedMatch = window.location.pathname.match(/^\/embed\/([^/]+)\/?$/);
  if (embedMatch) return <EmbedPage token={decodeURIComponent(embedMatch[1])} />;
  // Accept-share: /accept-share/<token>
  const acceptShareMatch = window.location.pathname.match(/^\/accept-share\/([^/]+)\/?$/);
  if (acceptShareMatch) return <AcceptSharePage token={decodeURIComponent(acceptShareMatch[1])} />;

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
        onOpenAdminStorage={user?.role === 'admin' ? () => setShowAdminStorage(true) : undefined}
        plantyOpen={showPlanty}
        onTogglePlanty={user ? () => setShowPlanty(p => !p) : undefined}
        sidebarVisible={sidebarVisible}
        onToggleSidebar={() => setSidebarVisible(v => !v)}
        onNewFile={handleNewFile}
        onNewFolder={handleNewFolder}
        onSave={handleSave}
        onFormat={handleFormat}
        recentFiles={recentFiles}
        onOpenRecent={path => handleOpenPath(path)}
        hasActiveFile={!!activeTab}
        visualMode={visualMode}
        onToggleVisual={() => setVisualMode(v => !v)}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(d => !d)}
        onQuickAction={() => setShowCommandPalette(true)}
        onOpenProfile={() => setShowProfile(true)}
        currentUser={user}
        cheatsheetOpen={showCheatsheet}
        onToggleCheatsheet={() => setShowCheatsheet(v => !v)}
      />
      <div className={`workspace${sidebarVisible ? '' : ' sidebar-hidden'}${showPlanty && settings.plantyMode === 'sidebar' ? ' planty-open' : ''}`}>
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
          onShowHistory={node => setHistoryForPath(node.path)}
          onImportFile={handleImportFile}
          activeProject={activeProject}
          projects={projects}
          onProjectSwitch={setActiveProject}
          onProjectsChange={nextProjects => {
            setProjects(nextProjects);
            if (activeProject && !nextProjects.some(project => project.id === activeProject.id)) {
              setActiveProject(nextProjects[0] ?? null);
            }
          }}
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
            {visualMode ? (
              <VisualEditor source={source} onChange={handleChange} onExitVisual={() => setVisualMode(false)} />
            ) : (
              <EditorPane
                ref={editorRef}
                source={source}
                path={activeTab?.path ?? ''}
                dirty={dirty}
                onChange={handleChange}
                onSave={handleSave}
                maximized={paneMode === 'editor'}
                onMaximize={() => setPaneMode(m => m === 'editor' ? 'split' : 'editor')}
                projectId={activeProject?.id}
                user={user}
                collabEnabled={!!user && !!activeProject}
                readOnly={activeProject?.role === 'viewer'}
              />
            )}
            <div className="split-handle" onMouseDown={handleSplitMouseDown} onDoubleClick={() => setSplitPercent(50)} />
            <PreviewPane
              result={renderResult}
              rendering={rendering}
              onOpenExport={() => setShowExport(true)}
              maximized={paneMode === 'preview'}
              onMaximize={() => setPaneMode(m => m === 'preview' ? 'split' : 'preview')}
              renderMode={renderMode}
              onManualRender={handleManualRender}
              source={source}
              onApplyFix={fix => {
                if (!activeTab) return;
                let next = source;
                if (fix.inject_after_startuml) {
                  // Slot the directive in right after the @startuml line so
                  // it shows up before any of the user's body.
                  const lines = next.split('\n');
                  const idx = lines.findIndex(l => l.trim().toLowerCase().startsWith('@startuml'));
                  if (idx >= 0) {
                    lines.splice(idx + 1, 0, fix.inject_after_startuml);
                    next = lines.join('\n');
                  } else {
                    next = `@startuml\n${fix.inject_after_startuml}\n${next}`;
                  }
                } else if (fix.original && fix.replacement != null) {
                  next = next.replace(fix.original, fix.replacement);
                }
                if (next !== source) handleChange(next);
              }}
            />
          </div>
        </main>
        {showPlanty && user && (
          <PlantyPanel
            source={source}
            mode={settings.plantyMode}
            hasServerAccess={user.role === 'admin' || !!user.planty_enabled}
            onApplyDiagram={newSource => {
              handleChange(newSource);
              if (activeTab) {
                setSavedDocuments(s => ({ ...s, [activeTab.path]: newSource }));
              }
            }}
            onClose={() => setShowPlanty(false)}
            lastRenderError={renderResult && !renderResult.ok ? {
              error: renderResult.error ?? 'Render failed',
              line: renderResult.line ?? undefined,
              details: renderResult.details ?? undefined,
            } : null}
          />
        )}
      </div>
      <StatusBar line={1} col={1} renderMode={renderMode} message={statusMessage} />
      {showExport && (
        <ExportModal
          onClose={() => setShowExport(false)}
          onExport={handleExport}
          onExportAll={activeProject ? async fmt => {
            await projectsApi.exportAllZip(activeProject.id, activeProject.name, fmt as 'svg' | 'png' | 'pdf' | 'tex');
            setStatusMessage(`exported all as ${fmt.toUpperCase()}`);
            setShowExport(false);
          } : undefined}
          exporting={exporting}
        />
      )}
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
      {showAdminStorage && user?.role === 'admin' && (
        <div className="admin-page">
          <div className="admin-page-header">
            <div className="admin-page-title">
              <span className="hdr-logo">P</span>
              <h1>PlantPad Admin</h1>
            </div>
            <button className="btn" onClick={() => setShowAdminStorage(false)}>← Back to editor</button>
          </div>
          <div className="admin-page-body">
            <AdminStoragePanel />
          </div>
        </div>
      )}
      {dialog && <Dialog {...dialog} />}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} onOpenBilling={() => { setShowProfile(false); setShowBilling(true); }} />}
      {showBilling && <BillingModal onClose={() => setShowBilling(false)} />}
      {showCheatsheet && activeProject?.role !== 'viewer' && (
        <CheatsheetPanel
          currentSource={source}
          onInsert={text => editorRef.current?.insertAtCursor(text)}
          onClose={() => setShowCheatsheet(false)}
        />
      )}
      {historyForPath && activeProject && (
        <VersionHistoryModal
          path={historyForPath}
          projectId={activeProject.id}
          currentSource={documents[historyForPath] ?? ''}
          onRestored={restored => {
            setDocuments(d => ({ ...d, [historyForPath]: restored }));
            setSavedDocuments(s => ({ ...s, [historyForPath]: restored }));
            // Open the restored file as the active tab if not already.
            if (activeTab?.path !== historyForPath) {
              openTab(historyForPath, restored);
            }
          }}
          onClose={() => setHistoryForPath(null)}
        />
      )}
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
