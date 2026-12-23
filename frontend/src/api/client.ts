import type { FileNode, Member, Project } from '../types';
import { clearCsrfMemo } from '../lib/csrf';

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
  plantuml_version?: string | null;
  plantuml_version_source?: PlantumlVersionSource | null;
}

type PlantumlVersionSource = 'project' | 'global' | 'legacy' | 'fallback' | 'explicit';

export interface PlantumlVersion {
  slug: string;
  version: string;
  display_name: string;
  supports_latex: boolean;
  notes: string | null;
  is_legacy: boolean;
  is_default: boolean;
}

export interface PlantumlVersionsResponse {
  default_slug: string | null;
  effective_slug: string | null;
  effective_source: PlantumlVersionSource | null;
  project_slug: string | null;
  warnings: string[];
  items: PlantumlVersion[];
}

export interface AdminPlantumlVersion extends Omit<PlantumlVersion, 'is_default'> {
  file_name: string;
  sha256: string | null;
  source_url: string | null;
  is_enabled: boolean;
  is_global_default: boolean;
  file_present: boolean;
  size_bytes: number | null;
  projects_using: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectSettings {
  default_plantuml_version: string | null;
  effective_plantuml_version: string | null;
  effective_plantuml_version_source: PlantumlVersionSource | null;
  warnings: string[];
}

export interface PlantumlProbeResult {
  slug: string;
  registered_version: string;
  matches_registered: boolean;
  java_ok: boolean;
  reported_version: string | null;
  supports_latex: boolean;
  elapsed_ms: number;
  error: string | null;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  await requireOk(response);
  return response.json() as Promise<T>;
}

async function requireOk(response: Response): Promise<void> {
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
}

function projectQuery(projectId: number): string {
  return `project=${encodeURIComponent(String(projectId))}`;
}

const ADMIN_PLANTUML_VERSIONS = '/api/admin/plantuml/versions';

export function fetchPlantumlVersions(projectId?: number): Promise<PlantumlVersionsResponse> {
  return request(`/api/plantuml/versions${projectId == null ? '' : `?${projectQuery(projectId)}`}`);
}

export function fetchAdminPlantumlVersions(): Promise<AdminPlantumlVersion[]> {
  return request(ADMIN_PLANTUML_VERSIONS);
}

export function updatePlantumlVersion(
  slug: string, updates: Partial<Pick<AdminPlantumlVersion, 'is_enabled' | 'display_name' | 'notes'>>,
): Promise<AdminPlantumlVersion> {
  return request(`${ADMIN_PLANTUML_VERSIONS}/${encodeURIComponent(slug)}`, {
    method: 'PATCH', body: JSON.stringify(updates),
  });
}

export function setPlantumlDefault(slug: string): Promise<{ default_slug: string }> {
  return request('/api/admin/plantuml/default', { method: 'PUT', body: JSON.stringify({ slug }) });
}

export function probePlantumlVersion(slug: string): Promise<PlantumlProbeResult> {
  return request(`${ADMIN_PLANTUML_VERSIONS}/${encodeURIComponent(slug)}/probe`, { method: 'POST' });
}

export function registerPlantumlVersion(
  fileName: string, { slug, displayName, notes }: { slug?: string; displayName?: string; notes?: string } = {},
): Promise<AdminPlantumlVersion> {
  return request(ADMIN_PLANTUML_VERSIONS, {
    method: 'POST', body: JSON.stringify({ file_name: fileName, slug, display_name: displayName, notes }),
  });
}

export function fetchProjectSettings(projectId: number): Promise<ProjectSettings> {
  return request(`/api/projects/${projectId}/settings`);
}

export function updateProjectSettings(projectId: number, defaultPlantumlVersion: string | null): Promise<ProjectSettings> {
  return request(`/api/projects/${projectId}/settings`, {
    method: 'PATCH', body: JSON.stringify({ default_plantuml_version: defaultPlantumlVersion }),
  });
}

export const projectsApi = {
  list: (options: { includeArchived?: boolean } = {}) =>
    request<Project[]>(`/api/projects${options.includeArchived ? '?include_archived=true' : ''}`),
  create: (name: string) =>
    request<Project>('/api/projects', { method: 'POST', body: JSON.stringify({ name }) }),
  rename: (id: number, name: string) =>
    request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  archive: (id: number, archived = true) =>
    request<Project>(`/api/projects/${id}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    }),
  remove: (id: number) => request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  members: (id: number) => request<Member[]>(`/api/projects/${id}/members`),
  addMember: (id: number, email: string, role: 'viewer' | 'editor') =>
    request<Member>(`/api/projects/${id}/members`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  updateMember: (id: number, userId: number, role: 'viewer' | 'editor') =>
    request<Member>(`/api/projects/${id}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ email: '', role }),
    }),
  removeMember: (id: number, userId: number) =>
    request<void>(`/api/projects/${id}/members/${userId}`, { method: 'DELETE' }),
};

export async function fetchWorkspaceTree(projectId: number): Promise<FileNode[]> {
  const payload = await request<{ nodes: FileNode[] }>(`/api/workspace/tree?${projectQuery(projectId)}`);
  return payload.nodes;
}

export async function openFile(path: string, projectId: number): Promise<string> {
  const payload = await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}&${projectQuery(projectId)}`);
  return payload.content ?? '';
}

export async function saveFile(path: string, content: string, projectId: number): Promise<void> {
  await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}&${projectQuery(projectId)}`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
}

export interface StyleDeclaration {
  property: string;
  value: string;
}

export interface StyleClass {
  name: string;
  description?: string;
  declarations: StyleDeclaration[];
  scopes?: string[];
}

export async function renderSvg(
  source: string,
  filename?: string,
  globalStyle?: string,
  projectId?: number,
  classes?: StyleClass[],
  plantumlVersion?: string | null,
): Promise<RenderResult> {
  return request<RenderResult>(`/api/render/svg${projectId ? `?${projectQuery(projectId)}` : ''}`, {
    method: 'POST',
    body: JSON.stringify({
      source,
      filename: filename ?? 'diagram.puml',
      global_style: globalStyle ?? null,
      classes: classes ?? null,
      plantuml_version: plantumlVersion ?? null,
    }),
  });
}

export type ExportFormat = 'svg' | 'png' | 'pdf' | 'pdf-1to1' | 'tex';

export interface ExportOptions {
  scale?: number;
  transparent?: boolean;
}

function apiErrorMessage(payload: unknown, fallback: string): string {
  const detail = (payload as { detail?: unknown })?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') {
    const detailObject = detail as { details?: unknown; error?: unknown };
    if (typeof detailObject.details === 'string') return detailObject.details;
    if (typeof detailObject.error === 'string') return detailObject.error;
  }
  return fallback;
}

/** Read the file name a response asks the browser to save, falling back to `fallback`. */
function filenameFromDisposition(disposition: string | null, fallback: string): string {
  const match = (disposition ?? '').match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const raw = match?.[1]?.trim();
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Hand a blob to the browser as a download without leaving the current page. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoke after the click has been dispatched so the download isn't cancelled.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExport(
  format: ExportFormat, source: string, filename: string, options: ExportOptions = {},
  projectId?: number, globalStyle?: string, plantumlVersion?: string | null,
): Promise<void> {
  const response = await fetch(`/api/export/${format}${projectId ? `?${projectQuery(projectId)}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, filename, options, global_style: globalStyle ?? null, plantuml_version: plantumlVersion ?? null }),
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      detail = apiErrorMessage(await response.json(), detail);
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail);
  }
  saveBlob(
    await response.blob(),
    filenameFromDisposition(
      response.headers.get('content-disposition'),
      `${filename.replace(/\.[^.]+$/, '')}.${format}`
    )
  );
}

export type DownloadKind = 'file' | 'folder' | 'project';

export interface WorkspaceDownload {
  kind: DownloadKind;
  projectId: number;
  /** Workspace-relative path — required for files and folders. */
  path?: string;
  /** Name used when the response carries no Content-Disposition filename. */
  fallbackName: string;
}

/**
 * Backend download routes.
 *
 * `GET /api/files/download?path=&project=` streams one file; the archive route
 * `GET /api/download?path=&project=` streams a zip — `path` selects a folder,
 * omitting it means the whole project.
 */
function downloadUrl({ kind, projectId, path }: WorkspaceDownload): string {
  const query = new URLSearchParams({ project: String(projectId) });
  if (kind === 'file') {
    query.set('path', path ?? '');
    return `/api/files/download?${query}`;
  }
  if (kind === 'folder' && path !== undefined) query.set('path', path);
  return `/api/download?${query}`;
}

/** Fetch a .puml file, folder archive or project archive and save it to disk. */
export async function downloadWorkspaceItem(target: WorkspaceDownload): Promise<void> {
  const response = await fetch(downloadUrl(target), { headers: { Accept: '*/*' } });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      detail = apiErrorMessage(await response.json(), detail);
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail || `Download failed (${response.status})`);
  }
  saveBlob(
    await response.blob(),
    filenameFromDisposition(response.headers.get('content-disposition'), target.fallbackName)
  );
}

export async function createFile(path: string, content: string, projectId: number): Promise<FilePayload> {
  return request<FilePayload>(`/api/files?${projectQuery(projectId)}`, {
    method: 'POST',
    body: JSON.stringify({ path, content }),
  });
}

export async function createFolder(path: string, projectId: number): Promise<FilePayload> {
  return request<FilePayload>(`/api/folders?${projectQuery(projectId)}`, {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}

export async function duplicateFile(sourcePath: string, targetPath: string, projectId: number): Promise<FilePayload> {
  return request<FilePayload>(`/api/files/duplicate?${projectQuery(projectId)}`, {
    method: 'POST',
    body: JSON.stringify({ source_path: sourcePath, target_path: targetPath }),
  });
}

export async function deleteFile(path: string, projectId: number): Promise<void> {
  await request<FilePayload>(`/api/files?path=${encodeURIComponent(path)}&${projectQuery(projectId)}`, { method: 'DELETE' });
}

export async function deleteFolder(path: string, projectId: number): Promise<void> {
  await request<FilePayload>(`/api/folders?path=${encodeURIComponent(path)}&${projectQuery(projectId)}`, { method: 'DELETE' });
}

export async function renameFile(oldPath: string, newPath: string, projectId: number): Promise<FilePayload> {
  return request<FilePayload>(`/api/files/rename?${projectQuery(projectId)}`, {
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
  has_password?: boolean;
  has_google?: boolean;
  /** Resolved display avatar (custom URL, else Gravatar, else null). */
  avatar_url?: string | null;
  /** Custom avatar URL stored on the account; blank when using Gravatar. */
  custom_avatar_url?: string | null;
  has_custom_avatar?: boolean;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await fetch('/api/auth/password-reset/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

export async function completePasswordReset(token: string, newPassword: string): Promise<AuthUser> {
  const r = await fetch('/api/auth/password-reset/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, new_password: newPassword }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Reset failed');
  return r.json();
}

export async function fetchMe(): Promise<AuthUser> {
  const r = await fetch('/api/auth/me');
  if (!r.ok) throw new Error('Not authenticated');
  return r.json();
}

export async function fetchAuthConfig(): Promise<{ google_enabled: boolean; microsoft_enabled: boolean; auth_enabled: boolean }> {
  const r = await fetch('/api/auth/config');
  if (!r.ok) return { google_enabled: false, microsoft_enabled: false, auth_enabled: true };
  return r.json();
}

export async function startGoogleSignIn(): Promise<void> {
  const r = await fetch('/api/auth/google/url');
  if (!r.ok) throw new Error('Google sign-in is not configured');
  const { url } = await r.json();
  window.location.href = url;
}

export async function startMicrosoftSignIn(): Promise<void> {
  const r = await fetch('/api/auth/microsoft/url');
  if (!r.ok) throw new Error('Microsoft sign-in is not configured');
  const { url } = await r.json();
  window.location.href = url;
}

export interface LoginResponse extends AuthUser {
  csrf_token?: string;
  expires_at?: string;
  session_ttl_seconds?: number;
}

export async function apiLogin(email: string, password: string): Promise<LoginResponse> {
  try {
    const r = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) throw new Error((await r.json()).detail ?? 'Login failed');
    return r.json();
  } finally {
    clearCsrfMemo();
  }
}

export async function apiLogout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } finally {
    clearCsrfMemo();
  }
}

export interface SessionInfo {
  authenticated: true;
  user: AuthUser;
  session: {
    id: number;
    kind: string;
    auth_via: string;
    issued_at: string;
    expires_at: string;
    ttl_seconds: number;
    remaining_seconds: number;
  };
}

export interface ListedSession {
  id: number;
  kind: string;
  created_at: string;
  expires_at: string;
  current: boolean;
}

export interface McpSessionToken {
  token: string;
  token_type: 'Bearer';
  audience: 'plantpad-mcp';
  expires_at: string;
  ttl_seconds: number;
  usage: string;
}

export function createMcpSessionToken(): Promise<McpSessionToken> {
  return request('/api/auth/session/mcp-token', { method: 'POST' });
}

export function fetchSessionInfo(): Promise<SessionInfo> {
  return request('/api/auth/session');
}

export function listSessions(): Promise<ListedSession[]> {
  return request('/api/auth/sessions');
}

export async function revokeSession(id: number | string): Promise<void> {
  const response = await fetch(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await requireOk(response);
}

export async function updateProfile(data: {
  display_name?: string;
  current_password?: string;
  new_password?: string;
  avatar_url?: string;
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

export interface InviteResult {
  id: number;
  email: string;
  role: string;
  token: string;
  accepted: boolean;
}

export async function createInvite(
  email: string,
  role: string,
  password?: string,
): Promise<InviteResult> {
  const r = await fetch('/api/admin/users/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, role, password: password || undefined }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Invite failed');
  return r.json();
}

export async function listAdminUsers(): Promise<AuthUser[]> {
  const r = await fetch('/api/admin/users');
  if (!r.ok) throw new Error('Failed to list users');
  return r.json();
}

export async function listAdminInvites(): Promise<InviteResult[]> {
  const r = await fetch('/api/admin/users/invites');
  if (!r.ok) throw new Error('Failed to list invites');
  return r.json();
}

export async function deleteInvite(inviteId: number): Promise<void> {
  await request<unknown>(`/api/admin/users/invites/${inviteId}`, { method: 'DELETE' });
}

export async function resendInvite(inviteId: number): Promise<InviteResult> {
  const r = await fetch(`/api/admin/users/invites/${inviteId}/resend`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Resend failed');
  return r.json();
}

export async function adminDeleteUser(userId: number): Promise<void> {
  await request<unknown>(`/api/admin/users/${userId}`, { method: 'DELETE' });
}

export interface ServerStyle {
  id: string;
  name: string;
  description: string | null;
  source: string;
  classes: StyleClass[];
  resolved_source: string;
  warnings?: string[];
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

async function styleResponse(response: Response, fallback: string): Promise<ServerStyle> {
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => undefined);
    throw new Error(apiErrorMessage(payload, fallback));
  }
  return response.json();
}

export async function createServerStyle(name: string, source: string, description?: string, classes?: StyleClass[]): Promise<ServerStyle> {
  const r = await fetch('/api/styles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, source, description, ...(classes?.length ? { classes } : {}) }),
  });
  return styleResponse(r, 'Failed to save style');
}

export async function updateServerStyle(
  id: string,
  updates: Partial<Pick<ServerStyle, 'name' | 'source' | 'description' | 'is_global' | 'classes'>>
): Promise<ServerStyle> {
  const r = await fetch(`/api/styles/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return styleResponse(r, 'Failed to update style');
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
  return styleResponse(r, 'Shared style not found');
}

export async function shareStyleWithUser(styleId: string, userId: number): Promise<void> {
  await fetch(`/api/styles/${styleId}/share-with`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  });
}
