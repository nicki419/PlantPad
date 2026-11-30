import { useRef } from 'react';
import type { FileNode, Project } from '../types';
import { Icon } from './Icon';
import { ProjectSwitcher } from './ProjectSwitcher';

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
  onDownload: (node: FileNode) => void;
  /** `${type}:${path}` key of the node whose download is in flight. */
  downloadingKey: string | null;
  onMoveFile: (sourcePath: string, targetFolder: string) => void;
  activeProject: Project | null;
  projects: Project[];
  onProjectSwitch: (project: Project) => void;
  onProjectsChange: (projects: Project[]) => void;
  onDownloadProject: (project: Project) => void;
  /** Project id whose download is in flight, if any. */
  downloadingProjectId: number | null;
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

function DownloadButton({ node, downloading, onDownload }: {
  node: FileNode; downloading: boolean; onDownload: (n: FileNode) => void;
}) {
  const label = node.type === 'folder' ? `Download folder ${node.path}` : `Download file ${node.path}`;
  return (
    <button
      className="tree-action"
      title={label}
      aria-label={label}
      aria-busy={downloading || undefined}
      disabled={downloading}
      onClick={() => onDownload(node)}
    >
      {downloading ? <span className="download-spinner" aria-hidden="true" /> : <Icon name="download" size={11} />}
    </button>
  );
}

function TreeNode({ node, activePath, downloadingKey, onPick, onRename, onDuplicate, onDelete, onDeleteFolder, onDownload, onMoveFile }: {
  node: FileNode; activePath: string; downloadingKey: string | null;
  onPick: (n: FileNode) => void; onRename: (n: FileNode) => void;
  onDuplicate: (n: FileNode) => void; onDelete: (n: FileNode) => void;
  onDeleteFolder: (n: FileNode) => void; onDownload: (n: FileNode) => void;
  onMoveFile: (src: string, targetFolder: string) => void;
}) {
  const downloading = downloadingKey === `${node.type}:${node.path}`;
  if (node.type === 'folder') {
    return (
      <div className="tree-group">
        <div
          className="tree-row folder"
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
          <span className="tree-label"><Icon name="folder" size={13} /> {node.name}</span>
          <span className="tree-actions">
            <DownloadButton node={node} downloading={downloading} onDownload={onDownload} />
            <button className="tree-action" title="Rename" onClick={() => onRename(node)}><Icon name="edit" size={11} /></button>
            <button className="tree-action danger" title="Delete" onClick={() => onDeleteFolder(node)}><Icon name="x" size={11} /></button>
          </span>
        </div>
        {node.open !== false && (
          <div className="tree-children">
            {node.children?.map(child => (
              <TreeNode key={child.path} node={child} activePath={activePath} downloadingKey={downloadingKey}
                onPick={onPick} onRename={onRename} onDuplicate={onDuplicate}
                onDelete={onDelete} onDeleteFolder={onDeleteFolder} onDownload={onDownload} onMoveFile={onMoveFile} />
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
        <DownloadButton node={node} downloading={downloading} onDownload={onDownload} />
        <button className="tree-action" title="Rename" onClick={() => onRename(node)}><Icon name="edit" size={11} /></button>
        <button className="tree-action" title="Duplicate" onClick={() => onDuplicate(node)}><Icon name="copy" size={11} /></button>
        <button className="tree-action danger" title="Delete" onClick={() => onDelete(node)}><Icon name="x" size={11} /></button>
      </span>
    </div>
  );
}

export function Sidebar({
  tree, activePath, searchQuery, onSearchQueryChange,
  onPick, onNewFile, onNewFolder, onRename, onDuplicate, onDelete, onDeleteFolder, onDownload, downloadingKey, onMoveFile,
  activeProject, projects, onProjectSwitch, onProjectsChange, onDownloadProject, downloadingProjectId,
}: SidebarProps) {
  const treeRef = useRef<HTMLDivElement>(null);
  const visibleTree = filterTree(tree, searchQuery);

  function handleDragOver(e: React.DragEvent) {
    const el = treeRef.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    const edge = 40;
    if (e.clientY < top + edge) el.scrollTop -= 8;
    else if (e.clientY > bottom - edge) el.scrollTop += 8;
  }

  return (
    <aside className="sidebar">
      <ProjectSwitcher
        activeProject={activeProject}
        projects={projects}
        onSwitch={onProjectSwitch}
        onProjectsChange={onProjectsChange}
        onDownloadProject={onDownloadProject}
        downloadingProjectId={downloadingProjectId}
      />
      <div className="side-actions">
        <button className="btn sm" onClick={onNewFile}><Icon name="plus" size={12} /> File</button>
        <button className="btn sm" onClick={onNewFolder}><Icon name="folder" size={12} /> Folder</button>
      </div>
      <label className="searchbox">
        <Icon name="search" size={12} />
        <input placeholder="Find in project…" value={searchQuery} onChange={e => onSearchQueryChange(e.target.value)} />
      </label>
      <div className="tree" ref={treeRef} onDragOver={handleDragOver}>
        {visibleTree.length > 0
          ? visibleTree.map(node => (
            <TreeNode key={node.path} node={node} activePath={activePath} downloadingKey={downloadingKey}
              onPick={onPick} onRename={onRename} onDuplicate={onDuplicate}
              onDelete={onDelete} onDeleteFolder={onDeleteFolder} onDownload={onDownload} onMoveFile={onMoveFile} />
          ))
          : <div className="empty-tree">{searchQuery ? `No files match "${searchQuery}".` : 'No files yet.'}</div>}
      </div>
    </aside>
  );
}
