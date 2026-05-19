import type { FileNode, Member, Project } from '../types';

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
  /** Forgiveness-pass: backend auto-fixed N issues before render
   *  (eg. resolved <azure/Database/AzureSQL.puml> → upstream, added
   *  1-arg overload for AzureAppService, auto-included <c4/...>). */
  auto_fixes?: string[];
  /** Actionable diagnostics: hints for things the backend auto-fixed
   *  so the user learns the right syntax, and explicit "here's what's
   *  wrong + how to fix it" cards when render failed. */
  diagnostics?: RenderDiagnostic[];
  error?: string | null;
  line?: number | null;
  details?: string | null;
}

export interface RenderDiagnostic {
  title: string;
  body: string;
  severity: 'hint' | 'warning' | 'error';
  line?: number;
  ref?: string;
  fix?: {
    description?: string;
    /** If present, the frontend offers a one-click button that prepends
     *  this directive right after the `@startuml` line. */
    inject_after_startuml?: string;
    /** Or: a literal find/replace pair. */
    original?: string;
    replacement?: string;
  };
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

function projectQuery(projectId: number): string {
  return `project=${encodeURIComponent(String(projectId))}`;
}

export const projectsApi = {
  list: () => request<Project[]>('/api/projects'),
  create: (name: string) =>
    request<Project>('/api/projects', { method: 'POST', body: JSON.stringify({ name }) }),
  rename: (id: number, name: string) =>
    request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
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
  // ── Share links ─────────────────────────────────────────────────────────
  createShare: (id: number, payload: { access: 'viewer' | 'editor'; password?: string; expires_in_days?: number }) =>
    request<ProjectShare>(`/api/projects/${id}/shares`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listShares: (id: number) => request<ProjectShare[]>(`/api/projects/${id}/shares`),
  listShareMembers: (shareId: number) =>
    request<ShareMember[]>(`/api/projects/shares/${shareId}/members`),
  revokeShare: (shareId: number) =>
    request<{ ok: boolean; members_kicked: number }>(`/api/projects/shares/${shareId}`, {
      method: 'DELETE',
    }),
  // Public — no auth required.
  previewShare: (token: string) =>
    request<SharedProjectPreview>(`/api/projects/shared/${token}`),
  acceptShare: (token: string, password?: string) =>
    request<Project>(`/api/projects/shared/${token}/accept`, {
      method: 'POST',
      body: JSON.stringify({ password: password || null }),
    }),
  /** Trigger a browser download of the project as a .zip. */
  exportZip: async (id: number, name: string): Promise<void> => {
    const resp = await fetch(`/api/projects/${id}/export.zip`, { credentials: 'include' });
    if (!resp.ok) throw new Error(`Export failed: ${resp.statusText}`);
    const blob = await resp.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/[^A-Za-z0-9._-]/g, '-')}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
  /** Trigger a browser download of every diagram in the project rendered to the
   *  given format, packaged as a single .zip. Files that fail to render get a
   *  `<path>.error.txt` entry in the zip so the user still gets the rest. */
  exportAllZip: async (id: number, name: string, format: 'svg' | 'png' | 'pdf' | 'tex'): Promise<void> => {
    const resp = await fetch(`/api/projects/${id}/export-all.zip?format=${format}`, { credentials: 'include' });
    if (!resp.ok) throw new Error(`Batch export failed: ${resp.statusText}`);
    const blob = await resp.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/[^A-Za-z0-9._-]/g, '-')}-${format}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
  /** Create a new project from an uploaded .zip; returns the new project. */
  importZip: async (name: string, file: File): Promise<Project> => {
    const form = new FormData();
    form.append('archive', file);
    const resp = await fetch(
      `/api/projects/import-zip?name=${encodeURIComponent(name)}`,
      { method: 'POST', body: form, credentials: 'include' },
    );
    if (!resp.ok) throw new Error(await resp.text() || `Import failed: ${resp.statusText}`);
    return resp.json() as Promise<Project>;
  },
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

export async function renderSvg(
  source: string,
  filename?: string,
  globalStyle?: string,
  projectId?: number
): Promise<RenderResult> {
  return request<RenderResult>(`/api/render/svg${projectId ? `?${projectQuery(projectId)}` : ''}`, {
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

export async function downloadExport(format: ExportFormat, source: string, filename: string, options: ExportOptions = {}, projectId?: number, globalStyle?: string): Promise<void> {
  const response = await fetch(`/api/export/${format}${projectId ? `?${projectQuery(projectId)}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, filename, options, global_style: globalStyle ?? null }),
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

// ── Version history ────────────────────────────────────────────────────────
// Backend stores a copy of every saved version under
// data/projects/<pid>/.versions/<path>/<id>. `id` is a sortable timestamp
// string returned by /api/files/versions; pass it to /api/files/restore
// to overwrite the live file with that snapshot's content.
// ── Project share types ────────────────────────────────────────────────────
export interface ProjectShare {
  id: number;
  project_id: number;
  token: string;
  access: 'viewer' | 'editor';
  expires_at: string | null;
  has_password: boolean;
  created_at: string;
  revoked: boolean;
}
export interface ShareMember {
  user_id: number;
  email: string;
  display_name: string | null;
  joined_at: string | null;
}
export interface SharedProjectPreview {
  project_name: string;
  owner_email: string;
  access: 'viewer' | 'editor';
  requires_password: boolean;
  expires_at: string | null;
  file_count: number;
}

export interface VersionInfo {
  id: string;
  created_at: string;
  size: number;
}
export async function fetchVersions(path: string, projectId: number): Promise<VersionInfo[]> {
  const resp = await request<{ path: string; versions: VersionInfo[] }>(
    `/api/files/versions?path=${encodeURIComponent(path)}&${projectQuery(projectId)}`,
  );
  return resp.versions;
}
export async function fetchVersionContent(path: string, versionId: string, projectId: number): Promise<string> {
  // Non-destructive read of a specific version — used by the diff modal.
  // Different endpoint from `restoreVersion` which actually overwrites the
  // live file on disk.
  const resp = await request<FilePayload>(
    `/api/files/version-content?path=${encodeURIComponent(path)}&version_id=${encodeURIComponent(versionId)}&${projectQuery(projectId)}`,
  );
  return resp.content ?? '';
}
export async function restoreVersion(path: string, versionId: string, projectId: number): Promise<string> {
  const resp = await request<FilePayload>(`/api/files/restore?${projectQuery(projectId)}`, {
    method: 'POST',
    body: JSON.stringify({ path, version_id: versionId }),
  });
  return resp.content ?? '';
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
  planty_enabled?: boolean;
  has_password?: boolean;
  has_google?: boolean;
  avatar_url?: string | null;
  // Sprint 11: surfaced in admin user management.
  plan?: 'free' | 'pro' | 'team';
  subscription_status?: string | null;
  plan_renews_at?: string | null;
  last_login?: string | null;
  created_at?: string | null;
}

// ── Admin: per-user plan/role + redemption codes ─────────────────────
export async function setUserPlan(userId: number, plan: 'free' | 'pro' | 'team', durationDays?: number | null): Promise<AuthUser> {
  const r = await fetch(`/api/admin/users/${userId}/plan`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ plan, duration_days: durationDays ?? null }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Set plan failed');
  return r.json();
}

export async function setUserRole(userId: number, role: 'user' | 'admin'): Promise<AuthUser> {
  const r = await fetch(`/api/admin/users/${userId}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ role }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Set role failed');
  return r.json();
}

export interface RedemptionCode {
  code: string;
  plan: 'pro' | 'team';
  duration_days: number | null;
  max_uses: number;
  used_count: number;
  expires_at: string | null;
  revoked: boolean;
  created_at: string;
  note: string | null;
}

export const redemptionCodesApi = {
  list: async (): Promise<RedemptionCode[]> => {
    const r = await fetch('/api/admin/redemption-codes', { credentials: 'include' });
    if (!r.ok) throw new Error('Failed to load codes');
    return r.json();
  },
  create: async (payload: {
    plan: 'pro' | 'team';
    duration_days?: number | null;
    max_uses?: number;
    expires_at?: string | null;
    note?: string | null;
    custom_code?: string | null;
  }): Promise<RedemptionCode> => {
    const r = await fetch('/api/admin/redemption-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    if (!r.ok) throw new Error((await r.json()).detail ?? 'Create failed');
    return r.json();
  },
  revoke: async (code: string): Promise<void> => {
    const r = await fetch(`/api/admin/redemption-codes/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!r.ok) throw new Error('Revoke failed');
  },
};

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

export async function fetchAuthConfig(): Promise<{ google_enabled: boolean; auth_enabled: boolean }> {
  const r = await fetch('/api/auth/config');
  if (!r.ok) return { google_enabled: false, auth_enabled: true };
  return r.json();
}

export async function startGoogleSignIn(): Promise<void> {
  const r = await fetch('/api/auth/google/url');
  if (!r.ok) throw new Error('Google sign-in is not configured');
  const { url } = await r.json();
  window.location.href = url;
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

export async function setUserPlanty(userId: number, enabled: boolean): Promise<AuthUser> {
  const r = await fetch(`/api/admin/users/${userId}/planty`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planty_enabled: enabled }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Update failed');
  return r.json();
}

export async function adminDeleteUser(userId: number): Promise<void> {
  await request<unknown>(`/api/admin/users/${userId}`, { method: 'DELETE' });
}

export async function setBillingEnabled(enabled: boolean): Promise<{ billing_enabled: boolean }> {
  const r = await fetch('/api/admin/settings/billing_enabled', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ value: enabled ? '1' : '0' }),
  });
  if (!r.ok) throw new Error((await r.json()).detail ?? 'Save failed');
  return r.json();
}

export async function fetchAdminSettings(): Promise<{ byok_planty_enabled: boolean; billing_enabled: boolean; billing_stripe_configured: boolean }> {
  const r = await fetch('/api/admin/settings');
  if (!r.ok) throw new Error('Failed to load settings');
  return r.json();
}

export async function setByokPlanty(enabled: boolean): Promise<{ byok_planty_enabled: boolean }> {
  const r = await fetch('/api/admin/settings/byok_planty', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: enabled ? '1' : '0' }),
  });
  if (!r.ok) throw new Error('Failed to update setting');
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

// ── Sprint 11 — Billing ────────────────────────────────────────────────
export type PlanTier = 'free' | 'pro' | 'team';

export interface BillingStatus {
  /** True when the instance has Stripe configured. Frontend hides upgrade
   *  controls when false so self-hosters don't see dangling buttons. */
  enabled: boolean;
  plan: PlanTier;
  plan_renews_at: string | null;
  subscription_status: string | null;
  limits: {
    max_projects: number | null;
    max_files_per_project: number | null;
    ai_requests_per_day: number | null;
    max_members_per_project: number | null;
  };
  usage: {
    projects: number;
    ai_requests_today: number;
  };
}

// ── Privacy & data ────────────────────────────────────────────────────
// ── Admin: error log ─────────────────────────────────────────────────
export interface ErrorLogSample {
  id: number;
  error_code: string;
  severity: string;
  origin: string;
  user_id: number | null;
  user_email: string | null;
  message: string;
  stack: string | null;
  url: string | null;
  user_agent: string | null;
  context: Record<string, unknown> | string | null;
  ip: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ErrorLogGroup {
  error_code: string;
  severity: string;
  origin: string;
  message: string;
  last_seen: string;
  first_seen: string;
  occurrences: number;
  distinct_users: number;
  sample: ErrorLogSample;
}

export const errorLogApi = {
  list: async (severity?: string): Promise<ErrorLogGroup[]> => {
    const q = severity ? `?severity=${encodeURIComponent(severity)}` : '';
    const r = await fetch(`/api/admin/errors${q}`, { credentials: 'include' });
    if (!r.ok) throw new Error('Failed to load error log');
    const d = await r.json();
    return d.groups ?? [];
  },
  detail: async (code: string): Promise<ErrorLogSample[]> => {
    const r = await fetch(`/api/admin/errors/${encodeURIComponent(code)}`, { credentials: 'include' });
    if (!r.ok) throw new Error('Failed to load detail');
    const d = await r.json();
    return d.rows ?? [];
  },
  resolve: async (code: string): Promise<{ resolved: number }> => {
    const r = await fetch(`/api/admin/errors/${encodeURIComponent(code)}/resolve`, {
      method: 'POST', credentials: 'include',
    });
    if (!r.ok) throw new Error('Failed to resolve');
    return r.json();
  },
};

export const privacyApi = {
  /** Self-service hard delete. The session cookie is cleared by the
   *  backend response; caller should redirect to /login afterwards. */
  deleteAccount: async (): Promise<{ ok: boolean; projects_deleted: number; stripe_warning?: string }> => {
    const r = await fetch('/api/privacy/account', { method: 'DELETE', credentials: 'include' });
    if (!r.ok) throw new Error((await r.json()).detail ?? 'Delete failed');
    return r.json();
  },
  /** Trigger a browser download of the user's full data zip. */
  exportData: async (): Promise<void> => {
    const r = await fetch('/api/privacy/export.zip', { credentials: 'include' });
    if (!r.ok) throw new Error(`Export failed: ${r.statusText}`);
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plantpad-export-${new Date().toISOString().slice(0,10)}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
  listAudit: async (limit: number = 200): Promise<AuditEntry[]> => {
    const r = await fetch(`/api/privacy/audit-log?limit=${limit}`, { credentials: 'include' });
    if (!r.ok) throw new Error('Failed to load audit log');
    return r.json();
  },
};

export interface AuditEntry {
  id: number;
  actor_id: number | null;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string | null;
  ip: string | null;
  created_at: string;
}

export const billingApi = {
  status: () => request<BillingStatus>('/api/billing/status'),
  startCheckout: (plan: 'pro' | 'team') =>
    request<{ url: string; session_id: string }>('/api/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),
  openPortal: () => request<{ url: string }>('/api/billing/portal', { method: 'POST' }),
  redeem: (code: string) =>
    request<{ plan: PlanTier; plan_renews_at: string | null; message: string }>(
      '/api/billing/redeem',
      { method: 'POST', body: JSON.stringify({ code }) },
    ),
};
