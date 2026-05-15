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

export async function renderSvg(
  source: string,
  filename?: string,
  globalStyle?: string
): Promise<RenderResult> {
  return request<RenderResult>('/api/render/svg', {
    method: 'POST',
    body: JSON.stringify({
      source,
      filename: filename ?? 'diagram.puml',
      global_style: globalStyle ?? null,
    }),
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

export interface AuthUser {
  id: number;
  email: string;
  display_name: string | null;
  role: string;
}

export async function fetchMe(): Promise<AuthUser> {
  const r = await fetch('/api/auth/me');
  if (!r.ok) throw new Error('Not authenticated');
  return r.json();
}

export async function apiLogin(email: string, password: string): Promise<AuthUser> {
  const r = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Login failed');
  return r.json();
}

export async function apiLogout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

export async function updateProfile(data: {
  display_name?: string;
  current_password?: string;
  new_password?: string;
}): Promise<AuthUser> {
  const r = await fetch('/api/auth/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Update failed');
  return r.json();
}

export async function searchUsers(q: string): Promise<AuthUser[]> {
  const r = await fetch(`/api/admin/users/search?q=${encodeURIComponent(q)}`);
  if (!r.ok) return [];
  return r.json();
}

export async function createInvite(
  email: string,
  role: string
): Promise<{ token: string; email: string }> {
  const r = await fetch('/api/admin/users/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, role }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Invite failed');
  return r.json();
}

export interface ServerStyle {
  id: string;
  name: string;
  description: string | null;
  source: string;
  is_global: boolean;
  share_token: string | null;
  created_at: string;
  updated_at: string;
}

export async function fetchStyles(): Promise<ServerStyle[]> {
  const r = await fetch('/api/styles');
  if (!r.ok) return [];
  return r.json();
}

export async function createServerStyle(name: string, source: string, description?: string): Promise<ServerStyle> {
  const r = await fetch('/api/styles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, source, description }),
  });
  if (!r.ok) throw new Error('Failed to save style');
  return r.json();
}

export async function updateServerStyle(
  id: string,
  updates: Partial<Pick<ServerStyle, 'name' | 'source' | 'description' | 'is_global'>>
): Promise<ServerStyle> {
  const r = await fetch(`/api/styles/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!r.ok) throw new Error('Failed to update style');
  return r.json();
}

export async function deleteServerStyle(id: string): Promise<void> {
  await fetch(`/api/styles/${id}`, { method: 'DELETE' });
}

export async function generateShareToken(id: string): Promise<string> {
  const r = await fetch(`/api/styles/${id}/share`, { method: 'POST' });
  if (!r.ok) throw new Error('Failed to generate share link');
  return (await r.json()).token;
}

export async function fetchSharedStyle(token: string): Promise<ServerStyle> {
  const r = await fetch(`/api/styles/shared/${token}`);
  if (!r.ok) throw new Error('Shared style not found');
  return r.json();
}

export async function shareStyleWithUser(styleId: string, userId: number): Promise<void> {
  await fetch(`/api/styles/${styleId}/share-with`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  });
}
