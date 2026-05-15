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
}

export interface Member {
  id: number;
  email: string;
  role: 'editor' | 'viewer';
}
