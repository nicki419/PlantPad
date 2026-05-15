import React, { useEffect, useRef, useState } from 'react';
import type { FileNode } from '../types';
import {
  fetchStorageOverview, fetchAdminUserFiles, adminDeleteFile, adminDeleteFolder,
  type StorageOverview,
} from '../api/client';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function FileTree({
  nodes,
  userId,
  onDeleted,
}: {
  nodes: FileNode[];
  userId: number;
  onDeleted: () => void;
}) {
  async function handleDeleteFile(path: string) {
    if (!window.confirm(`Delete ${path}?`)) return;
    await adminDeleteFile(userId, path);
    onDeleted();
  }

  async function handleDeleteFolder(path: string) {
    if (!window.confirm(`Delete folder "${path}" and all its contents?`)) return;
    await adminDeleteFolder(userId, path);
    onDeleted();
  }

  function renderNode(node: FileNode, depth: number): React.ReactNode {
    const indent = depth * 14;
    if (node.type === 'folder') {
      return (
        <div key={node.path}>
          <div className="admin-tree-row" style={{ paddingLeft: indent }}>
            <span className="admin-tree-icon">📁</span>
            <span className="admin-tree-name">{node.name}</span>
            <button
              className="btn sm danger admin-tree-delete"
              onClick={() => handleDeleteFolder(node.path)}
              title="Delete folder"
            >
              Delete
            </button>
          </div>
          {node.children?.map(child => renderNode(child, depth + 1))}
        </div>
      );
    }
    return (
      <div key={node.path} className="admin-tree-row" style={{ paddingLeft: indent }}>
        <span className="admin-tree-icon">📄</span>
        <span className="admin-tree-name">{node.name}</span>
        <button
          className="btn sm danger admin-tree-delete"
          onClick={() => handleDeleteFile(node.path)}
          title="Delete file"
        >
          Delete
        </button>
      </div>
    );
  }

  if (nodes.length === 0) return <div className="admin-tree-empty">No files.</div>;
  return <div className="admin-tree">{nodes.map(n => renderNode(n, 1))}</div>;
}

export function AdminStoragePanel() {
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [userFiles, setUserFiles] = useState<FileNode[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [error, setError] = useState('');
  const loadingForRef = useRef<number | null>(null);

  async function load() {
    try {
      setOverview(await fetchStorageOverview());
      setError('');
    } catch {
      setError('Could not load storage data. Are you logged in as admin?');
    }
  }

  useEffect(() => { load(); }, []);

  async function toggleUser(userId: number) {
    if (expanded === userId) {
      setExpanded(null);
      setUserFiles([]);
      loadingForRef.current = null;
      return;
    }
    setExpanded(userId);
    setLoadingFiles(true);
    loadingForRef.current = userId;
    try {
      const files = await fetchAdminUserFiles(userId);
      if (loadingForRef.current === userId) {
        setUserFiles(files);
      }
    } catch {
      if (loadingForRef.current === userId) {
        setUserFiles([]);
        setError('Failed to load files for this user.');
      }
    } finally {
      if (loadingForRef.current === userId) {
        setLoadingFiles(false);
      }
    }
  }

  async function handleFileDeleted() {
    try {
      if (expanded !== null) {
        setUserFiles(await fetchAdminUserFiles(expanded));
      }
      await load();
    } catch {
      setError('File deleted, but failed to refresh data.');
    }
  }

  if (error) return <div className="admin-storage-error">{error}</div>;
  if (!overview) return <div className="admin-storage-loading">Loading storage data…</div>;

  return (
    <div className="admin-storage-panel">
      <div className="admin-storage-header">
        <h2>Storage</h2>
        <span className="admin-storage-total">Total: {formatBytes(overview.total_bytes)}</span>
      </div>

      <table className="admin-storage-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Files</th>
            <th>Size</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {overview.users.map(u => (
            <React.Fragment key={u.user_id}>
              <tr
                className={`admin-storage-row${expanded === u.user_id ? ' expanded' : ''}`}
                onClick={() => toggleUser(u.user_id)}
                style={{ cursor: 'pointer' }}
              >
                <td>
                  <span className="user-avatar-sm">
                    {((u.display_name || u.email || `User ${u.user_id}`)[0]).toUpperCase()}
                  </span>
                  <span>
                    <strong>{u.display_name || u.email || `User ${u.user_id}`}</strong>
                    {u.email && u.display_name && <small> {u.email}</small>}
                  </span>
                </td>
                <td>{u.file_count}</td>
                <td>{formatBytes(u.total_bytes)}</td>
                <td>
                  <span className="tree-expand-icon">{expanded === u.user_id ? '▾' : '▸'}</span>
                </td>
              </tr>
              {expanded === u.user_id && (
                <tr className="admin-storage-files-row">
                  <td colSpan={4}>
                    {loadingFiles ? (
                      <div className="admin-tree-loading">Loading…</div>
                    ) : (
                      <FileTree nodes={userFiles} userId={u.user_id} onDeleted={handleFileDeleted} />
                    )}
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
          {overview.users.length === 0 && (
            <tr><td colSpan={4} style={{ textAlign: 'center' }}>No user data found.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
