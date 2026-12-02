import type { Project } from '../../types';

/** Human-readable relative time ("2 h ago"). Returns null for missing/invalid input. */
export function timeAgo(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  const diffMs = Date.now() - parsed;
  if (diffMs < 0) return 'just now';
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} mo ago`;
  return `${Math.round(months / 12)} y ago`;
}

/**
 * Card/row meta line. Degrades gracefully when the backend does not expose
 * file counts or timestamps (older servers): it simply renders nothing.
 */
export function projectMeta(project: Project): string | null {
  const bits: string[] = [];
  if (typeof project.file_count === 'number') {
    bits.push(`${project.file_count} file${project.file_count === 1 ? '' : 's'}`);
  }
  const edited = timeAgo(project.updated_at);
  if (edited) {
    bits.push(`edited ${edited}`);
  } else {
    const created = timeAgo(project.created_at);
    if (created) bits.push(`created ${created}`);
  }
  return bits.length > 0 ? bits.join(' · ') : null;
}

export function isOwner(project: Project): boolean {
  return project.role === 'owner';
}
