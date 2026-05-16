import { useEffect, useState } from 'react';
import type { Member, Project } from '../types';
import { projectsApi, searchUsers, type AuthUser } from '../api/client';
import { Avatar } from './Avatar';

interface Props {
  project: Project;
  onClose: () => void;
}

export function MemberModal({ project, onClose }: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AuthUser[]>([]);
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<number | null>(null);

  useEffect(() => {
    projectsApi.members(project.id).then(setMembers).catch(() => {});
  }, [project.id]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try { setResults(await searchUsers(query.trim())); } catch { setResults([]); }
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  const memberIds = new Set(members.map(m => m.id));

  async function handleAddUser(u: AuthUser) {
    setError('');
    setAdding(u.id);
    try {
      await projectsApi.addMember(project.id, u.email, role);
      const updated = await projectsApi.members(project.id);
      setMembers(updated);
      setQuery('');
      setResults([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add member');
    } finally {
      setAdding(null);
    }
  }

  async function handleRoleChange(userId: number, newRole: 'editor' | 'viewer') {
    await projectsApi.updateMember(project.id, userId, newRole);
    setMembers(m => m.map(x => x.id === userId ? { ...x, role: newRole } : x));
  }

  async function handleRemove(userId: number) {
    await projectsApi.removeMember(project.id, userId);
    setMembers(m => m.filter(x => x.id !== userId));
  }

  return (
    <div className="scrim" onMouseDown={onClose} style={{ zIndex: 400 }}>
      <div className="modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Members — {project.name}</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <table className="member-table">
            <thead><tr><th>Email</th><th>Role</th><th></th></tr></thead>
            <tbody>
              {members.map(m => (
                <tr key={m.id}>
                  <td>{m.email}</td>
                  <td>
                    <select value={m.role} onChange={e => handleRoleChange(m.id, e.target.value as 'editor' | 'viewer')}>
                      <option value="viewer">Viewer</option>
                      <option value="editor">Editor</option>
                    </select>
                  </td>
                  <td>
                    <button className="btn sm danger" onClick={() => handleRemove(m.id)}>Remove</button>
                  </td>
                </tr>
              ))}
              {members.length === 0 && (
                <tr><td colSpan={3} style={{ textAlign: 'center', opacity: 0.6 }}>No members yet</td></tr>
              )}
            </tbody>
          </table>
          <div className="member-add-form">
            <input
              type="text"
              placeholder="Search users by name or email…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <select value={role} onChange={e => setRole(e.target.value as 'editor' | 'viewer')}>
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </div>
          {results.length > 0 && (
            <div className="user-search-results">
              {results.map(u => {
                const already = memberIds.has(u.id);
                return (
                  <div key={u.id} className="user-card">
                    <Avatar email={u.email} nickname={u.display_name} gravatarUrl={u.avatar_url ?? undefined} size={32} inline className="user-avatar-img" />
                    <div className="user-card-info">
                      <strong>{u.display_name ?? u.email}</strong>
                      <small> {u.email} · {u.role}</small>
                    </div>
                    <button
                      className="btn solid sm"
                      disabled={already || adding === u.id}
                      onClick={() => handleAddUser(u)}
                    >
                      {already ? 'Already a member' : (adding === u.id ? 'Adding…' : 'Add')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {query.trim().length >= 2 && results.length === 0 && (
            <div className="empty-tree" style={{ marginTop: 8 }}>
              No users match. To bring a new person on board, ask an admin to invite them first.
            </div>
          )}
          {error && <div className="new-item-error">{error}</div>}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
