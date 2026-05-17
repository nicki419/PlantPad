import { useRef, useState, useEffect, useCallback } from 'react';
import type { FileNode, Project } from '../types';
import { Icon } from './Icon';
import { ProjectSwitcher } from './ProjectSwitcher';

// Persisted per-project collapse state. Stored in localStorage as a set of
// folder paths that are CLOSED (default = open). Keyed by project id so
// switching projects doesn't bleed state across.
function loadCollapsed(projectId: number | undefined): Set<string> {
  if (projectId === undefined) return new Set();
  try {
    const raw = localStorage.getItem(`plantpad.tree.collapsed.${projectId}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter(s => typeof s === 'string') : []);
  } catch { return new Set(); }
}
function saveCollapsed(projectId: number | undefined, collapsed: Set<string>) {
  if (projectId === undefined) return;
  try {
    localStorage.setItem(`plantpad.tree.collapsed.${projectId}`, JSON.stringify(Array.from(collapsed)));
  } catch { /* quota or disabled storage — silent */ }
}

interface SidebarProps {
  tree: FileNode[];
  activePath: string;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onPick: (node: FileNode) => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  onRename: (node: FileNode) => void;
  onDuplicate: (node: FileNode) => void;
  onDelete: (node: FileNode) => void;
  onDeleteFolder: (node: FileNode) => void;
  onMoveFile: (sourcePath: string, targetFolder: string) => void;
  onShowHistory: (node: FileNode) => void;
  /** Called when the user drops a .puml file from the OS onto the tree. */
  onImportFile?: (name: string, content: string) => void;
  activeProject: Project | null;
  projects: Project[];
  onProjectSwitch: (project: Project) => void;
  onProjectsChange: (projects: Project[]) => void;
}

function nodeMatches(node: FileNode, query: string): boolean {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
}

function filterTree(nodes: FileNode[], query: string): FileNode[] {
  if (!query.trim()) return nodes;
  return nodes.flatMap(node => {
    if (node.type === 'folder') {
      const children = filterTree(node.children ?? [], query);
      if (nodeMatches(node, query) || children.length > 0) return [{ ...node, open: true, children }];
      return [];
    }
    return nodeMatches(node, query) ? [node] : [];
  });
}

function TreeNode({ node, activePath, isCollapsed, onToggleCollapse, onPick, onRename, onDuplicate, onDelete, onDeleteFolder, onMoveFile, onShowHistory }: {
  node: FileNode; activePath: string;
  isCollapsed: (path: string) => boolean;
  onToggleCollapse: (path: string) => void;
  onPick: (n: FileNode) => void; onRename: (n: FileNode) => void;
  onDuplicate: (n: FileNode) => void; onDelete: (n: FileNode) => void;
  onDeleteFolder: (n: FileNode) => void; onMoveFile: (src: string, targetFolder: string) => void;
  onShowHistory: (n: FileNode) => void;
}) {
  if (node.type === 'folder') {
    // node.open === false comes from search filter (force-open). Otherwise use
    // the persisted collapse state for this folder.
    const collapsed = node.open === false ? false : isCollapsed(node.path);
    return (
      <div className="tree-group">
        <div
          className={`tree-row folder${collapsed ? ' collapsed' : ''}`}
          onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }}
          onDragLeave={e => {
            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
            e.currentTarget.classList.remove('drag-over');
          }}
          onDrop={e => {
            e.preventDefault();
            e.currentTarget.classList.remove('drag-over');
            const src = e.dataTransfer.getData('text/plain');
            if (src) onMoveFile(src, node.path);
          }}
        >
          <button
            type="button"
            className="tree-folder-toggle"
            onClick={() => onToggleCollapse(node.path)}
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand folder' : 'Collapse folder'}
            aria-expanded={!collapsed}
          >
            <span className={`tree-chevron${collapsed ? '' : ' open'}`}>▸</span>
            <Icon name="folder" size={13} /> {node.name}
          </button>
          <span className="tree-actions">
            <button className="tree-action" title="Rename" onClick={() => onRename(node)}><Icon name="edit" size={11} /></button>
            <button className="tree-action danger" title="Delete" onClick={() => onDeleteFolder(node)}><Icon name="x" size={11} /></button>
          </span>
        </div>
        {!collapsed && (
          <div className="tree-children">
            {node.children?.map(child => (
              <TreeNode key={child.path} node={child} activePath={activePath}
                isCollapsed={isCollapsed} onToggleCollapse={onToggleCollapse}
                onPick={onPick} onRename={onRename} onDuplicate={onDuplicate}
                onDelete={onDelete} onDeleteFolder={onDeleteFolder} onMoveFile={onMoveFile}
                onShowHistory={onShowHistory} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`tree-row file${node.path === activePath ? ' active' : ''}`}
      draggable
      onDragStart={e => e.dataTransfer.setData('text/plain', node.path)}
    >
      <button className="tree-open" onClick={() => onPick(node)} title={`Open ${node.path}`}>
        <Icon name="fileText" size={13} /> {node.name}
      </button>
      <span className="tree-actions">
        <button className="tree-action" title="Version history" onClick={() => onShowHistory(node)}><Icon name="clock" size={11} /></button>
        <button className="tree-action" title="Rename" onClick={() => onRename(node)}><Icon name="edit" size={11} /></button>
        <button className="tree-action" title="Duplicate" onClick={() => onDuplicate(node)}><Icon name="copy" size={11} /></button>
        <button className="tree-action danger" title="Delete" onClick={() => onDelete(node)}><Icon name="x" size={11} /></button>
      </span>
    </div>
  );
}

export function Sidebar({
  tree, activePath, searchQuery, onSearchQueryChange,
  onPick, onNewFile, onNewFolder, onRename, onDuplicate, onDelete, onDeleteFolder, onMoveFile,
  onShowHistory, onImportFile,
  activeProject, projects, onProjectSwitch, onProjectsChange,
}: SidebarProps) {
  const treeRef = useRef<HTMLDivElement>(null);
  const visibleTree = filterTree(tree, searchQuery);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => loadCollapsed(activeProject?.id));
  // Re-load collapse state whenever the active project changes.
  useEffect(() => { setCollapsed(loadCollapsed(activeProject?.id)); }, [activeProject?.id]);
  const toggleCollapse = useCallback((path: string) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      saveCollapsed(activeProject?.id, next);
      return next;
    });
  }, [activeProject?.id]);
  const isCollapsed = useCallback((path: string) => collapsed.has(path), [collapsed]);

  function handleDragOver(e: React.DragEvent) {
    // If the user is dragging files from the OS, accept the drop.
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
    const el = treeRef.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    const edge = 40;
    if (e.clientY < top + edge) el.scrollTop -= 8;
    else if (e.clientY > bottom - edge) el.scrollTop += 8;
  }

  async function handleFileDrop(e: React.DragEvent) {
    const files = e.dataTransfer.files;
    if (!files || files.length === 0 || !onImportFile) return;
    e.preventDefault();
    // Only PlantUML-ish files. Anything else is ignored to avoid surprising imports.
    const supported = /\.(puml|plantuml|wsd|iuml|txt)$/i;
    for (const file of Array.from(files)) {
      if (!supported.test(file.name)) continue;
      try {
        const text = await file.text();
        onImportFile(file.name, text);
      } catch { /* swallow per-file errors so other files still import */ }
    }
  }

  return (
    <aside className="sidebar">
      <ProjectSwitcher
        activeProject={activeProject}
        projects={projects}
        onSwitch={onProjectSwitch}
        onProjectsChange={onProjectsChange}
      />
      <div className="side-actions">
        <button className="btn sm" onClick={onNewFile}><Icon name="plus" size={12} /> File</button>
        <button className="btn sm" onClick={onNewFolder}><Icon name="folder" size={12} /> Folder</button>
      </div>
      <label className="searchbox">
        <Icon name="search" size={12} />
        <input placeholder="Find in project…" value={searchQuery} onChange={e => onSearchQueryChange(e.target.value)} />
      </label>
      <div className="tree" ref={treeRef} onDragOver={handleDragOver} onDrop={handleFileDrop}>
        {visibleTree.length > 0
          ? visibleTree.map(node => (
            <TreeNode key={node.path} node={node} activePath={activePath}
              isCollapsed={isCollapsed} onToggleCollapse={toggleCollapse}
              onPick={onPick} onRename={onRename} onDuplicate={onDuplicate}
              onDelete={onDelete} onDeleteFolder={onDeleteFolder} onMoveFile={onMoveFile}
              onShowHistory={onShowHistory} />
          ))
          : <div className="empty-tree">{searchQuery ? `No files match "${searchQuery}".` : 'No files yet.'}</div>}
      </div>
    </aside>
  );
}
