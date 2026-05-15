import type { FileNode } from '../types';

export interface FilePayload {
  path: string;
  content?: string;
}

export interface RenderResult {
  ok: boolean;
  svg?: string | null;
  width?: number | null;
  height?: number | null;
  render_ms?: number | null;
  warnings?: string[];
  error?: string | null;
  line?: number | null;
  details?: string | null;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const payload = await response.json();
      detail = payload.detail ?? detail;
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export async function fetchWorkspaceTree(): Promise<FileNode[]> {
  const payload = await request<{ nodes: FileNode[] }>('/api/workspace/tree');
  return payload.nodes;
}

export async function openFile(path: string): Promise<string> {
  const payload = await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}`);
  return payload.content ?? '';
}

export async function saveFile(path: string, content: string): Promise<void> {
  await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
}

export async function renderSvg(source: string, filename: string): Promise<RenderResult> {
  return request<RenderResult>('/api/render/svg', {
    method: 'POST',
    body: JSON.stringify({ source, filename }),
  });
}

export type ExportFormat = 'svg' | 'png' | 'pdf' | 'tex';

export interface ExportOptions {
  scale?: number;
  transparent?: boolean;
}

function exportErrorMessage(payload: unknown, fallback: string): string {
  const detail = (payload as { detail?: unknown })?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') {
    const detailObject = detail as { details?: unknown; error?: unknown };
    if (typeof detailObject.details === 'string') return detailObject.details;
    if (typeof detailObject.error === 'string') return detailObject.error;
  }
  return fallback;
}

export async function downloadExport(format: ExportFormat, source: string, filename: string, options: ExportOptions = {}): Promise<void> {
  const response = await fetch(`/api/export/${format}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, filename, options }),
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      detail = exportErrorMessage(await response.json(), detail);
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
  const downloadName = filenameMatch?.[1] ?? `${filename.replace(/\.[^.]+$/, '')}.${format}`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = downloadName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function createFile(path: string, content: string): Promise<FilePayload> {
  return request<FilePayload>('/api/files', {
    method: 'POST',
    body: JSON.stringify({ path, content }),
  });
}

export async function createFolder(path: string): Promise<FilePayload> {
  return request<FilePayload>('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}

export async function duplicateFile(sourcePath: string, targetPath: string): Promise<FilePayload> {
  return request<FilePayload>('/api/files/duplicate', {
    method: 'POST',
    body: JSON.stringify({ source_path: sourcePath, target_path: targetPath }),
  });
}

export async function deleteFile(path: string): Promise<void> {
  await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export async function deleteFolder(path: string): Promise<void> {
  await request<FilePayload>(`/api/folders?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export async function renameFile(oldPath: string, newPath: string): Promise<FilePayload> {
  return request<FilePayload>('/api/files/rename', {
    method: 'POST',
    body: JSON.stringify({ old_path: oldPath, new_path: newPath }),
  });
}

export interface UserStorageStats {
  user_id: number;
  email: string | null;
  display_name: string | null;
  file_count: number;
  total_bytes: number;
}

export interface StorageOverview {
  users: UserStorageStats[];
  total_bytes: number;
}

export async function fetchStorageOverview(): Promise<StorageOverview> {
  return request<StorageOverview>('/api/admin/storage');
}

export async function fetchAdminUserFiles(userId: number): Promise<FileNode[]> {
  const payload = await request<FileNode[]>(`/api/admin/files?user_id=${userId}`);
  return Array.isArray(payload) ? payload : [];
}

export async function adminDeleteFile(userId: number, path: string): Promise<void> {
  await request<unknown>(`/api/admin/files?user_id=${userId}&path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export async function adminDeleteFolder(userId: number, path: string): Promise<void> {
  await request<unknown>(`/api/admin/folders?user_id=${userId}&path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}
