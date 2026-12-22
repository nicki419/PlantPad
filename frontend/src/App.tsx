import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  openFile, saveFile, fetchWorkspaceTree, renderSvg, downloadExport, downloadWorkspaceItem,
  createFile, createFolder, deleteFile, deleteFolder, duplicateFile, renameFile,
  projectsApi, fetchPlantumlVersions,
} from './api/client';
import { useAuth } from './contexts/AuthContext';
import { LoginPage } from './components/LoginPage';
import { AcceptInvitePage } from './components/AcceptInvitePage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { AdminStoragePanel } from './components/AdminStoragePanel';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { EditorPane, type EditorPaneHandle } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { MarkdownPane } from './components/MarkdownPane';
import { DocsPage } from './components/DocsPage';
import { ExportModal } from './components/ExportModal';
import { StyleAssistant } from './components/StyleAssistant';
import { TemplateGallery } from './components/TemplateGallery';
import { SettingsModal } from './components/SettingsModal';
import { Dialog } from './components/Dialog';
import { CommandPalette } from './components/CommandPalette';
import { NewItemDialog } from './components/NewItemDialog';
import { ProfileModal } from './components/ProfileModal';
import { ProjectSettingsDialog } from './components/projects/ProjectSettingsDialog';
import { ProjectsLanding } from './components/projects/ProjectsLanding';
import { Toast, type Notice } from './components/Toast';
import { applyStylePreset, type StylePreset } from './editor/styleBlocks';
import { formatPlantUml } from './lib/plantumlFormatter';
import { isDownloadableSource } from './lib/download';
import { isMarkdownPath } from './lib/markdown';
import { isFindShortcut, isNativeFindTarget } from './lib/findShortcut';
import { useRoute, navigate, projectPath, OVERVIEW_PATH, DOCS_PATH } from './lib/router';
import { loadSettings, saveSettings, loadPlantumlChoice, savePlantumlChoice, type PlantPadSettings } from './settings';
import type { DiagramTemplate } from './editor/templates';
import type { DialogProps, FileNode, OpenTab, PaneMode, Project, RenderMode } from './types';
import type { ExportFormat, ExportOptions, PlantumlVersionsResponse, WorkspaceDownload } from './api/client';

function minimalPlantUml(path: string): string {
  const title = path.split('/').pop()?.replace(/\.[^.]+$/, '') || 'diagram';
  return `@startuml ${title}\ntitle ${title}\n\nAlice -> Bob: hello\n\n@enduml`;
}

function minimalMarkdown(path: string): string {
  const stem = path.split('/').pop()?.replace(/\.(?:md|markdown)$/i, '') ?? '';
  const words = stem.replace(/[-_]+/g, ' ').trim();
  const heading = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Document';
  return `# ${heading}\n\n`;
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

/** Keep only characters that are safe in a Content-Disposition / download attribute. */
function downloadSafeName(name: string): string {
  // eslint-disable-next-line no-control-regex -- C0 controls are deliberate: they must be stripped from filenames
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'download';
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function collectFolderPaths(nodes: FileNode[]): string[] {
  return nodes.flatMap(n => n.type === 'folder' ? [n.path, ...collectFolderPaths(n.children ?? [])] : []);
}

type CachedRender = {
  source: string;
  globalStyle: string;
  version: string | null;
  effectiveSlug: string | null;
  result: Awaited<ReturnType<typeof renderSvg>>;
};

type WorkspaceVisit = { projectId: number; treeRequest: number };
type PendingSave = { visit: WorkspaceVisit; path: string; content: string };

export function App() {
  const [settings, setSettings] = useState<PlantPadSettings>(() => loadSettings());
  const [renderMode, setRenderMode] = useState<RenderMode>(() => loadSettings().renderMode);
  const [paneMode, setPaneMode] = useState<PaneMode>('split');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sidebarVisible, setSidebarVisible] = useState<boolean>(() => (loadSettings() as any).sidebarVisible ?? true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [splitPercent, setSplitPercent] = useState<number>(() => (loadSettings() as any).splitPercent ?? 50);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsStatus, setProjectsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const route = useRoute();
  const workspaceId = route.kind === 'workspace' ? route.id : null;
  const activeProject = workspaceId != null ? projects.find(p => p.id === workspaceId) ?? null : null;

  const projectId = activeProject?.id;
  const [plantumlVersions, setPlantumlVersions] = useState<PlantumlVersionsResponse | null>(null);
  const [plantumlVersionsStatus, setPlantumlVersionsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [plantumlVersionsError, setPlantumlVersionsError] = useState<string | null>(null);
  const [plantumlChoice, setPlantumlChoice] = useState<string | null>(null);
  const [plantumlReloadToken, setPlantumlReloadToken] = useState(0);
  const [plantumlVersionsProjectId, setPlantumlVersionsProjectId] = useState<number>();

  // Workspace caches belong to a single visit, even when returning to the same project.
  const [workspaceProjectId, setWorkspaceProjectId] = useState<number>();
  const workspaceVisitRef = useRef<WorkspaceVisit | null>(null);

  // Tabs
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const activeTab = workspaceProjectId === activeProject?.id
    ? openTabs.find(t => t.id === activeTabId) ?? null
    : null;
  const activeMarkdown = !!activeTab && isMarkdownPath(activeTab.path);
  const tabStripRef = useRef<HTMLDivElement | null>(null);

  // The tab strip scrolls horizontally once the tabs outgrow the pane; keep the
  // tab the user just opened/activated in view instead of leaving it off-screen.
  useEffect(() => {
    const strip = tabStripRef.current;
    if (!strip) return;
    const active = strip.querySelector<HTMLElement>('.tab.active');
    if (!active) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    if (tabRect.left < stripRect.left) strip.scrollLeft -= stripRect.left - tabRect.left;
    else if (tabRect.right > stripRect.right) strip.scrollLeft += tabRect.right - stripRect.right;
  }, [activeTabId, openTabs.length]);

  // Documents cache: path -> content
  const [documents, setDocuments] = useState<Record<string, string>>({});
  const [savedDocuments, setSavedDocuments] = useState<Record<string, string>>({});
  const pendingSaveRef = useRef<PendingSave | null>(null);
  const savingRef = useRef(new Map<string, { content: string; done: Promise<void> }>());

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
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [showAdminStorage, setShowAdminStorage] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportInitialFormat, setExportInitialFormat] = useState<ExportFormat>('svg');

  // Single entry point for Export Studio so every trigger (File > Export,
  // the preview pane button, the command palette, ⌘E) opens the same modal.
  function openExport(format: ExportFormat = 'svg') {
    setExportInitialFormat(format);
    setShowExport(true);
  }

  // Downloads (single file / folder archive / project archive)
  // Key format: `file:<path>`, `folder:<path>`, `project:<id>`.
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  function announce(message: string) {
    setNotice({ id: Date.now(), message });
  }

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

  const editorRef = useRef<EditorPaneHandle | null>(null);
  const renderCacheRef = useRef<Record<string, CachedRender>>({});
  const manualRenderRequestRef = useRef(0);

  const loadPlantumlVersions = useCallback(async (id: number, isCancelled: () => boolean) => {
    setPlantumlVersionsStatus('loading');
    setPlantumlVersionsError(null);
    try {
      const response = await fetchPlantumlVersions(id);
      if (isCancelled()) return;
      setPlantumlVersions(response);
      setPlantumlVersionsProjectId(id);
      setPlantumlVersionsStatus('ready');
    } catch (caught) {
      if (isCancelled()) return;
      setPlantumlVersionsStatus('error');
      setPlantumlVersionsError(caught instanceof Error ? caught.message : 'Could not load PlantUML versions');
    }
  }, []);

  useEffect(() => {
    if (projectId === undefined) {
      setPlantumlVersionsStatus('idle');
      setPlantumlVersions(null);
      setPlantumlVersionsProjectId(undefined);
      setPlantumlVersionsError(null);
      return;
    }
    let cancelled = false;
    void loadPlantumlVersions(projectId, () => cancelled);
    return () => { cancelled = true; };
  }, [projectId, plantumlReloadToken, loadPlantumlVersions]);

  useEffect(() => {
    setPlantumlChoice(projectId === undefined ? null : loadPlantumlChoice(projectId));
  }, [projectId]);

  const currentPlantumlVersions = plantumlVersionsProjectId === projectId ? plantumlVersions : null;
  const effectivePlantumlSlug = currentPlantumlVersions?.effective_slug ?? null;
  const renderPlantumlVersion = plantumlVersionsStatus === 'error' ? null : plantumlChoice;

  useEffect(() => {
    if (projectId === undefined || plantumlVersionsStatus !== 'ready' || !currentPlantumlVersions || !plantumlChoice) return;
    if (currentPlantumlVersions.items.some(version => version.slug === plantumlChoice)) return;
    savePlantumlChoice(projectId, null);
    setPlantumlChoice(null);
    manualRenderRequestRef.current++;
    setRendering(false);
    setStatusMessage(`PlantUML version ${plantumlChoice} is no longer available; using the default`);
  }, [projectId, plantumlVersionsStatus, currentPlantumlVersions, plantumlChoice]);

  const handlePlantumlChoice = (slug: string | null) => {
    if (projectId === undefined) return;
    setPlantumlChoice(slug);
    savePlantumlChoice(projectId, slug);
    renderCacheRef.current = {};
    manualRenderRequestRef.current++;
    setRendering(false);
    const version = currentPlantumlVersions?.items.find(item => item.slug === slug);
    setStatusMessage(slug ? `using ${version?.display_name ?? slug}` : 'using the default PlantUML version');
  };

  function refreshPlantumlSettings() {
    if (projectId === undefined || workspaceVisitRef.current?.projectId !== projectId) return;
    renderCacheRef.current = {};
    setPlantumlReloadToken(token => token + 1);
  }

  const plantumlSelectProps = {
    plantumlVersions: currentPlantumlVersions?.items,
    plantumlEffectiveSlug: effectivePlantumlSlug,
    plantumlEffectiveSource: currentPlantumlVersions?.effective_source,
    plantumlVersionsLoading: plantumlVersionsStatus === 'loading',
    plantumlVersionsError,
  };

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

  const loadProjects = useCallback(async () => {
    setProjectsStatus('loading');
    setProjectsError(null);
    try {
      const loaded = await projectsApi.list({ includeArchived: true });
      setProjects(loaded);
      setProjectsStatus('ready');
      return true;
    } catch (error) {
      setProjectsError(error instanceof Error ? error.message : 'Failed to load projects.');
      setProjectsStatus('error');
      return false;
    }
  }, []);

  useEffect(() => {
    if (authEnabled && !user) return;
    void loadProjects();
  }, [authEnabled, user, loadProjects]);

  useEffect(() => {
    if (window.location.pathname === '/') navigate(OVERVIEW_PATH, { replace: true });
  }, []);

  useEffect(() => {
    if (route.kind === 'notfound') {
      navigate(OVERVIEW_PATH, { replace: true });
    } else if (route.kind === 'workspace' && projectsStatus === 'ready' && !activeProject) {
      setRouteNotice('Project not found or you no longer have access.');
      navigate(OVERVIEW_PATH, { replace: true });
    } else if (route.kind !== 'overview') {
      setRouteNotice(null);
    }
  }, [route.kind, projectsStatus, activeProject]);

  useEffect(() => { setShowProjectSettings(false); }, [workspaceId]);

  // --- Project management (the switcher itself is navigation-only) ---
  const handleOpenProject = (id: number) => {
    setRouteNotice(null);
    navigate(projectPath(id));
  };

  const handleCreateProject = async (name: string) => {
    const created = await projectsApi.create(name);
    if (!await loadProjects()) setProjects(current => [...current, created]);
    setStatusMessage(`created project: ${created.name}`);
    handleOpenProject(created.id);
  };

  const handleRenameProjectById = async (id: number, name: string) => {
    const renamed = await projectsApi.rename(id, name);
    if (!await loadProjects()) setProjects(current => current.map(p => p.id === id ? renamed : p));
    setStatusMessage(`renamed project to ${name}`);
  };
  const handleRenameProject = (project: Project, name: string) => handleRenameProjectById(project.id, name);

  const handleDeleteProjectById = async (id: number) => {
    const project = projects.find(p => p.id === id);
    await projectsApi.remove(id);
    const refreshed = await loadProjects();
    setShowProjectSettings(false);
    if (id === workspaceId) navigate(OVERVIEW_PATH);
    if (!refreshed) setProjects(current => current.filter(p => p.id !== id));
    setStatusMessage(project ? `deleted project: ${project.name}` : 'deleted project');
  };
  const handleDeleteProject = (project: Project) => handleDeleteProjectById(project.id);

  const handleArchiveProject = async (project: Project | number, archived: boolean) => {
    const id = typeof project === 'number' ? project : project.id;
    const updated = await projectsApi.archive(id, archived);
    if (!await loadProjects()) setProjects(current => current.map(p => p.id === id ? updated : p));
    if (archived && id === workspaceId) navigate(OVERVIEW_PATH);
  };
  const handleRetryProjects = loadProjects;

  // --- Tree ---
  async function refreshTree(projectId = activeProject?.id): Promise<void> {
    const visit = workspaceVisitRef.current;
    if (!visit || visit.projectId !== projectId) return;
    const request = ++visit.treeRequest;
    const nodes = await fetchWorkspaceTree(visit.projectId);
    if (workspaceVisitRef.current === visit && visit.treeRequest === request) setTree(nodes);
  }

  // Reset the workspace before painting the new project.
  useLayoutEffect(() => {
    setTree([]);
    setOpenTabs([]);
    setActiveTabId(null);
    setDocuments({});
    setSavedDocuments({});
    setRenderResult(null);
    setRendering(false);
    renderCacheRef.current = {};
    setWorkspaceProjectId(activeProject?.id);
    if (!activeProject) return;

    const visit = { projectId: activeProject.id, treeRequest: 0 };
    workspaceVisitRef.current = visit;
    refreshTree(visit.projectId)
      .then(() => {
        if (workspaceVisitRef.current === visit) setStatusMessage(`project: ${activeProject.name}`);
      })
      .catch(() => {
        if (workspaceVisitRef.current === visit) setStatusMessage('backend offline');
      });
    return () => { workspaceVisitRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

  // --- Dark mode ---
  useEffect(() => {
    document.body.classList.toggle('dark', darkMode);
    try { localStorage.setItem('plantpad_dark', String(darkMode)); } catch {}
  }, [darkMode]);

  // --- Keyboard shortcuts ---
  // One window-level listener, capture phase. Ctrl/Cmd+F has to be taken here:
  // if the event is allowed to reach an <input> or the CodeMirror contentDOM the
  // browser has already opened its native find bar, which is exactly the bug
  // users hit whenever focus is outside the editor.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isFindShortcut(e) && !isNativeFindTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        if (!editorRef.current?.openFind()) setStatusMessage('Find is available in the code editor');
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'k') { e.preventDefault(); setShowCommandPalette(p => !p); }
      if (e.key === 'b') { e.preventDefault(); setSidebarVisible(v => !v); }
      if (e.key === 'e') { e.preventDefault(); openExport(); }
    }
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);

  // Shift+Cmd/Ctrl+F: Format current source.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        handleFormat();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId]);

  // --- Tab management ---
  const activeContent = activeTab ? documents[activeTab.path] : undefined;
  const source = activeContent ?? '';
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
  const persistDocument = useCallback(({ visit, path, content }: PendingSave) => {
    const pending = pendingSaveRef.current;
    if (pending?.visit === visit && pending.path === path && pending.content === content) {
      pendingSaveRef.current = null;
    }

    const key = `${visit.projectId}:${path}`;
    const saves = savingRef.current;
    const previous = saves.get(key);
    // Keep writes to one file ordered, and reuse an identical save already in flight.
    const write = previous?.content === content ? previous.done
      : previous ? previous.done.catch(() => {}).then(() => saveFile(path, content, visit.projectId))
      : saveFile(path, content, visit.projectId);
    const done = write.then(() => {
      if (workspaceVisitRef.current === visit) setSavedDocuments(s => ({ ...s, [path]: content }));
    }).finally(() => {
      if (saves.get(key)?.done === done) saves.delete(key);
    });
    saves.set(key, { content, done });
    return done;
  }, []);

  const handleOpenPath = async (path: string) => {
    const visit = workspaceVisitRef.current;
    if (!activeProject || visit?.projectId !== activeProject.id) return;
    if (documents[path] !== undefined) {
      openTab(path, documents[path]);
      return;
    }
    try {
      // A quick return to a project must not read before its departure save lands.
      await savingRef.current.get(`${visit.projectId}:${path}`)?.done.catch(() => {});
      if (workspaceVisitRef.current !== visit) return;
      const content = await openFile(path, visit.projectId);
      if (workspaceVisitRef.current !== visit) return;
      openTab(path, content);
      setStatusMessage(`opened ${path}`);
    } catch (error) {
      if (workspaceVisitRef.current === visit) {
        setStatusMessage(error instanceof Error ? error.message : 'failed to open file');
      }
    }
  };

  const handleSave = async () => {
    const visit = workspaceVisitRef.current;
    if (!activeTab || !activeProject || visit?.projectId !== activeProject.id) return;
    try {
      await persistDocument({ visit, path: activeTab.path, content: source });
      if (workspaceVisitRef.current === visit) setStatusMessage(`saved ${activeTab.path}`);
    } catch (error) {
      if (workspaceVisitRef.current === visit) {
        setStatusMessage(error instanceof Error ? error.message : 'save failed');
      }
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

  function runAutosave(pending: PendingSave) {
    if (pendingSaveRef.current !== pending) return;
    void persistDocument(pending)
      .then(() => {
        if (workspaceVisitRef.current === pending.visit) setStatusMessage('autosaved');
      })
      .catch(err => {
        if (workspaceVisitRef.current === pending.visit) {
          setStatusMessage(err instanceof Error ? `autosave failed: ${err.message}` : 'autosave failed');
        }
      });
  }

  // Flush only when the project/tab is left, not when an edit resets the debounce.
  useEffect(() => {
    const visit = workspaceVisitRef.current;
    const path = activeTab?.path;
    if (!visit || path === undefined) return;
    return () => {
      const pending = pendingSaveRef.current;
      if (pending?.visit === visit && pending.path === path) runAutosave(pending);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, activeTab?.path]);

  // A save already queued for this file is the next baseline. In particular,
  // undoing back to the last saved text while a newer write is in flight needs a save.
  useEffect(() => {
    const visit = workspaceVisitRef.current;
    if (!activeTab || !activeProject || visit?.projectId !== activeProject.id || activeContent === undefined) return;
    const path = activeTab.path;
    const baseline = savingRef.current.get(`${visit.projectId}:${path}`)?.content ?? savedDocuments[path];
    if (baseline === activeContent) {
      pendingSaveRef.current = null;
      return;
    }
    const pending = { visit, path, content: activeContent };
    pendingSaveRef.current = pending;
    const timer = window.setTimeout(() => runAutosave(pending), 1500);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, activeTab?.path, activeContent]);

  const handleManualRender = () => {
    const visit = workspaceVisitRef.current;
    if (!activeTab || !activeProject || visit?.projectId !== activeProject.id) return;
    const request = ++manualRenderRequestRef.current;
    const isCurrent = () => workspaceVisitRef.current === visit && manualRenderRequestRef.current === request;
    const path = activeTab.path;
    const filename = path.split('/').pop() ?? 'diagram.puml';
    setRendering(true);
    const globalStyle = settings.globalStyleSource ?? '';
    // The global source already contains the resolved class sheet; passing classes again would compose it twice.
    renderSvg(source, filename, globalStyle || undefined, activeProject.id, undefined, renderPlantumlVersion)
      .then(result => {
        if (!isCurrent()) return;
        setRenderResult(result);
        renderCacheRef.current[path] = { source, globalStyle, version: renderPlantumlVersion, effectiveSlug: effectivePlantumlSlug, result };
        setStatusMessage(result.ok
          ? (result.warnings?.length ? 'rendered — ' + result.warnings.join('; ') : 'rendered')
          : (result.error ?? 'render failed'));
      })
      .catch(caught => {
        if (!isCurrent()) return;
        const error = caught instanceof Error && caught.message ? caught.message : 'Preview unavailable';
        setRenderResult({ ok: false, error, details: '' });
        setStatusMessage(error);
      })
      .finally(() => { if (isCurrent()) setRendering(false); });
  };

  const handleNewFile = () => setNewItemMode('file');

  const handleNewFolder = () => setNewItemMode('folder');

  const handleNewItemConfirm = async (path: string) => {
    const mode = newItemMode; // capture before clearing
    setNewItemMode(null);
    if (!activeProject) return;
    if (mode === 'file') {
      const content = isMarkdownPath(path) ? minimalMarkdown(path) : minimalPlantUml(path);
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

  // A file mutation that already succeeded must not flush to its old path.
  function discardPendingSave(projectId: number, path: string, folder = false) {
    const pending = pendingSaveRef.current;
    if (pending?.visit.projectId === projectId && (folder ? pending.path.startsWith(path + '/') : pending.path === path)) {
      pendingSaveRef.current = null;
    }
  }

  const handleRename = async (node: FileNode) => {
    if (node.type !== 'file' || !activeProject) return;
    let requestedPath: string;
    try { requestedPath = await showPrompt('Rename file', 'New path', node.path); }
    catch { return; }
    const newPath = normalizeDiagramPath(requestedPath);
    if (!newPath || newPath === node.path) return;
    try {
      const payload = await renameFile(node.path, newPath, activeProject.id);
      discardPendingSave(activeProject.id, node.path);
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
      discardPendingSave(activeProject.id, node.path);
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
      discardPendingSave(activeProject.id, node.path, true);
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
    if (!activeProject) return;
    const filename = sourcePath.split('/').pop() ?? sourcePath;
    const newPath = `${targetFolder}/${filename}`;
    if (newPath === sourcePath) return;
    try {
      const payload = await renameFile(sourcePath, newPath, activeProject.id);
      discardPendingSave(activeProject.id, sourcePath);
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

  // --- Downloads ---
  const runDownload = async (
    key: string,
    target: WorkspaceDownload,
    successMessage: string,
    before?: () => Promise<void>
  ) => {
    if (downloadingKey) return;
    setDownloadingKey(key);
    try {
      if (before) await before();
      await downloadWorkspaceItem(target);
      setStatusMessage(successMessage);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'download failed';
      setStatusMessage(`download failed: ${message}`);
      announce(`Download failed: ${message}`);
    } finally {
      setDownloadingKey(null);
    }
  };

  const activeFileDownloadable = !!activeTab && isDownloadableSource(activeTab.name);

  const handleDownloadNode = (node: FileNode) => {
    if (!activeProject || downloadingKey) return;
    if (node.type === 'file' && !isDownloadableSource(node.name)) return;
    const fallbackName = node.type === 'folder' ? `${downloadSafeName(node.name)}.zip` : downloadSafeName(node.name);
    void runDownload(
      `${node.type}:${node.path}`,
      { kind: node.type, projectId: activeProject.id, path: node.path, fallbackName },
      `downloaded ${node.path}`
    );
  };

  const handleDownloadFile = () => {
    const visit = workspaceVisitRef.current;
    if (!activeProject || !activeTab || !activeFileDownloadable || downloadingKey || visit?.projectId !== activeProject.id) return;
    const path = activeTab.path;
    const content = documents[path] ?? '';
    void runDownload(
      `file:${path}`,
      { kind: 'file', projectId: activeProject.id, path, fallbackName: downloadSafeName(activeTab.name) },
      `downloaded ${path}`,
      // Download what the editor shows, not a stale copy on disk.
      async () => {
        const saving = savingRef.current.get(`${visit.projectId}:${path}`);
        if ((saving?.content ?? savedDocuments[path]) !== content) {
          await persistDocument({ visit, path, content });
        } else {
          await saving?.done;
        }
      }
    );
  };

  const handleDownloadProject = (project?: Project | null) => {
    const target = project ?? activeProject;
    if (!target || downloadingKey) return;
    void runDownload(
      `project:${target.id}`,
      { kind: 'project', projectId: target.id, fallbackName: `${downloadSafeName(target.name)}.zip` },
      `downloaded project ${target.name}`
    );
  };

  // --- Render ---
  const renderPath = activeTab?.path;
  useEffect(() => {
    if (!renderPath || projectId === undefined) return;
    // Markdown files are rendered by MarkdownViewer, never sent to PlantUML.
    if (isMarkdownPath(renderPath)) {
      setRendering(false);
      return;
    }
    const path = renderPath;
    const filename = path.split('/').pop() ?? 'diagram.puml';

    const globalStyle = settings.globalStyleSource ?? '';

    // A cached preview belongs to this source, style, and jar selection (including a resolved default).
    const cached = renderCacheRef.current[path];
    if (cached && cached.source === source && cached.globalStyle === globalStyle &&
      cached.version === renderPlantumlVersion && cached.effectiveSlug === effectivePlantumlSlug) {
      setRenderResult(cached.result);
      setRendering(false);
      return;
    }

    // Manual mode: never auto-render — user clicks the Render button in PreviewPane.
    if (renderMode === 'manual') return;
    manualRenderRequestRef.current++;

    // Live mode: debounce 450 ms, then render and update cache.
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRendering(true);
      // The global source already contains the resolved class sheet; passing classes again would compose it twice.
      renderSvg(source, filename, globalStyle || undefined, projectId, undefined, renderPlantumlVersion)
        .then(result => {
          if (!cancelled) {
            setRenderResult(result);
            renderCacheRef.current[path] = { source, globalStyle, version: renderPlantumlVersion, effectiveSlug: effectivePlantumlSlug, result };
            setStatusMessage(result.ok
              ? (result.warnings?.length ? 'rendered — ' + result.warnings.join('; ') : 'rendered')
              : (result.error ?? 'render failed'));
          }
        })
        .catch(caught => {
          if (cancelled) return;
          const error = caught instanceof Error && caught.message ? caught.message : 'Preview unavailable';
          setRenderResult({ ok: false, error, details: '' });
          setStatusMessage(error);
        })
        .finally(() => { if (!cancelled) setRendering(false); });
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [renderPath, source, renderMode, projectId, settings.globalStyleSource, renderPlantumlVersion, effectivePlantumlSlug]);

  // --- Export ---
  const handleExport = async (format: ExportFormat, options?: ExportOptions, plantumlVersion?: string | null) => {
    if (!activeProject) return;
    setExporting(format);
    try {
      await downloadExport(format, source, activeTab?.path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'diagram', options, activeProject.id, settings.globalStyleSource, plantumlVersion ?? undefined);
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
  const token = new URLSearchParams(window.location.search).get('token');
  if (route.kind === 'invite' && token) return <AcceptInvitePage token={token} />;
  if (route.kind === 'reset' && token) return <ResetPasswordPage token={token} />;

  if (authEnabled && authLoading) return <div className="app-loading">Loading…</div>;
  if (authEnabled && !user) return <LoginPage />;

  if (route.kind === 'docs') {
    return (
      <DocsPage
        slug={route.slug}
        settings={settings}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(d => !d)}
        onSettingsChange={handleSettingsChange}
      />
    );
  }

  if (route.kind !== 'workspace') {
    return (
      <ProjectsLanding
        projects={projects}
        status={projectsStatus}
        error={projectsError}
        notice={routeNotice}
        settings={settings}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(d => !d)}
        onSettingsChange={handleSettingsChange}
        onRetry={handleRetryProjects}
        onOpen={handleOpenProject}
        onCreate={handleCreateProject}
        onRename={handleRenameProjectById}
        onDelete={handleDeleteProjectById}
        onArchive={handleArchiveProject}
        onOpenDocs={() => navigate(DOCS_PATH)}
      />
    );
  }
  if (!activeProject) return <div className="app-loading">Loading…</div>;

  // minmax(0, …) keeps each track shrinkable: bare `fr` tracks take their automatic
  // minimum from the pane's min-content, which let a wide preview toolbar force the
  // split (and the whole page) wider than the viewport below ~1160px.
  const splitStyle = paneMode === 'editor' ? { gridTemplateColumns: 'minmax(0, 1fr) 0px 0px' }
    : paneMode === 'preview' ? { gridTemplateColumns: '0px 0px minmax(0, 1fr)' }
    : { gridTemplateColumns: `minmax(0, ${splitPercent}fr) 6px minmax(0, ${100 - splitPercent}fr)` };

  const downloadingProjectId = downloadingKey?.startsWith('project:')
    ? Number(downloadingKey.slice('project:'.length))
    : null;

  const commands = [
    { id: 'new-file', label: 'New File', kbd: '⌘N', onRun: handleNewFile },
    { id: 'new-folder', label: 'New Folder', onRun: handleNewFolder },
    { id: 'save', label: 'Save', kbd: '⌘S', onRun: handleSave },
    { id: 'export', label: 'Export…', kbd: '⌘E', onRun: () => openExport() },
    ...(activeFileDownloadable
      ? [{ id: 'download-file', label: 'Download current file', onRun: handleDownloadFile }]
      : []),
    { id: 'download-project', label: 'Download project (.zip)', onRun: () => handleDownloadProject() },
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
        onOpenExport={() => openExport()}
        onExportFormat={openExport}
        onOpenStyle={() => setShowStyle(true)}
        onOpenTemplates={() => setShowTemplates(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenProjectSettings={activeProject ? () => setShowProjectSettings(true) : undefined}
        onOpenAdminStorage={user?.role === 'admin' ? () => setShowAdminStorage(true) : undefined}
        onOpenDocs={() => navigate(DOCS_PATH)}
        sidebarVisible={sidebarVisible}
        onToggleSidebar={() => setSidebarVisible(v => !v)}
        onNewFile={handleNewFile}
        onNewFolder={handleNewFolder}
        onSave={handleSave}
        onFormat={handleFormat}
        onDownloadFile={handleDownloadFile}
        onDownloadProject={() => handleDownloadProject()}
        downloadBusy={!!downloadingKey}
        hasActiveFile={!!activeTab}
        canDownloadFile={activeFileDownloadable}
        hasProject={!!activeProject}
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
          onDownload={handleDownloadNode}
          downloadingKey={downloadingKey}
          onMoveFile={handleMoveFile}
          onOpenProjects={() => navigate(OVERVIEW_PATH)}
        />
        <main className="main">
          <div
            className="tabs"
            ref={tabStripRef}
            onWheel={e => {
              // The tab strip scrolls horizontally; map vertical wheel input onto it
              // so overflow tabs stay reachable without a visible scrollbar.
              const el = e.currentTarget;
              if (el.scrollWidth <= el.clientWidth) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
            }}
          >
            {openTabs.map(tab => {
              const isDirty = (documents[tab.path] ?? '') !== (savedDocuments[tab.path] ?? '');
              return (
                <div key={tab.id} className={`tab${tab.id === activeTabId ? ' active' : ''}`} onClick={() => setActiveTabId(tab.id)}>
                  {isDirty && <span className="dirty" />}
                  <span className="tab-label" title={tab.name}>{tab.name}</span>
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
            {activeMarkdown ? (
              <MarkdownPane
                source={source}
                path={activeTab?.path ?? ''}
                maximized={paneMode === 'preview'}
                onMaximize={() => setPaneMode(m => m === 'preview' ? 'split' : 'preview')}
              />
            ) : (
              <PreviewPane
                result={renderResult}
                rendering={rendering}
                onOpenExport={() => openExport()}
                maximized={paneMode === 'preview'}
                onMaximize={() => setPaneMode(m => m === 'preview' ? 'split' : 'preview')}
                renderMode={renderMode}
                onManualRender={handleManualRender}
                {...plantumlSelectProps}
                plantumlVersion={plantumlChoice}
                onPlantumlVersionChange={handlePlantumlChoice}
              />
            )}
          </div>
        </main>
      </div>
      <StatusBar line={1} col={1} renderMode={renderMode} message={statusMessage} />
      {notice && <Toast key={notice.id} notice={notice} onDismiss={() => setNotice((current: Notice | null) => current?.id === notice.id ? null : current)} />}
      {showExport && (
        <ExportModal
          onClose={() => setShowExport(false)}
          onExport={handleExport}
          exporting={exporting}
          initialFormat={exportInitialFormat}
          {...plantumlSelectProps}
          initialPlantumlVersion={plantumlChoice}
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
      {showProjectSettings && activeProject && (
        <ProjectSettingsDialog
          project={activeProject}
          onClose={() => setShowProjectSettings(false)}
          onRename={handleRenameProject}
          onDelete={handleDeleteProject}
          archiveSupported={true}
          onArchive={handleArchiveProject}
          onProjectSettingsChange={refreshPlantumlSettings}
        />
      )}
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
            <AdminStoragePanel onPlantumlVersionsChange={refreshPlantumlSettings} />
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
