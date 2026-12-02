export type RenderMode = 'live' | 'manual';

export interface FileNode {
  type: 'file' | 'folder';
  name: string;
  path: string;
  open?: boolean;
  dirty?: boolean;
  children?: FileNode[];
}

export interface OpenTab {
  id: string;
  name: string;
  path: string;
  dirty: boolean;
}
export interface DialogProps {
  title: string;
  message?: string;
  input?: { label: string; defaultValue?: string; placeholder?: string };
  confirmLabel?: string;
  confirmDanger?: boolean;
  onConfirm: (value?: string) => void;
  onCancel: () => void;
}
export type PaneMode = 'split' | 'editor' | 'preview';

export interface Project {
  id: number;
  name: string;
  owner_id: number;
  role: 'owner' | 'editor' | 'viewer';
  /** ISO timestamps, present once the backend exposes them (older servers omit them). */
  created_at?: string | null;
  updated_at?: string | null;
  /** Number of .puml files in the project directory. */
  file_count?: number | null;
  /** Set when the project is archived; archived projects are hidden from normal lists. */
  archived_at?: string | null;
}

export interface Member {
  id: number;
  email: string;
  role: 'editor' | 'viewer';
}
