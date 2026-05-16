// packages/plantpad/frontend/src/components/visual/PropertiesPanel.tsx
import { makeId } from '../../lib/visualModel';
import type {
  VisualDiagram, SequenceParticipant, SequenceMessage, ClassElement, ClassRelationship,
  ParticipantKind, ArrowStyle, Visibility,
  ComponentElement, ComponentLink, ComponentKind, ComponentLinkStyle,
  ActivityNode, ActivityEdge, ActivityNodeKind,
  StateNode, StateTransition, StateNodeKind,
  UseCaseNode, UseCaseLink, UseCaseNodeKind, UseCaseLinkKind,
  GanttTask, MindmapNode,
} from '../../lib/visualModel';

interface Props {
  diagram: VisualDiagram;
  selectedId: string | null;
  onChange: (diagram: VisualDiagram) => void;
}

const ARROW_STYLES: ArrowStyle[] = ['->', '-->', '->>', '-->>', '-\\', '-/'];
const PARTICIPANT_KINDS: ParticipantKind[] = ['participant', 'actor', 'boundary', 'control', 'entity', 'database', 'queue', 'collections'];
const VISIBILITIES: Visibility[] = ['+', '-', '#', '~'];

export function PropertiesPanel({ diagram, selectedId, onChange }: Props) {
  if (!selectedId) {
    return <div className="properties-panel empty"><p>Select an element to edit its properties.</p></div>;
  }

  if (diagram.type === 'sequence') {
    const participant = diagram.participants.find(p => p.id === selectedId);
    const message = diagram.messages.find(m => m.id === selectedId);

    if (participant) {
      const update = (field: keyof SequenceParticipant, value: unknown) => {
        onChange({
          ...diagram,
          participants: diagram.participants.map(p => p.id === selectedId ? { ...p, [field]: value } : p),
        });
      };
      return (
        <div className="properties-panel">
          <div className="prop-title">Participant</div>
          <label className="field-label">Name<input value={participant.name} onChange={e => update('name', e.target.value)} /></label>
          <label className="field-label">Alias<input value={participant.alias ?? ''} onChange={e => update('alias', e.target.value || undefined)} placeholder="Optional short alias" /></label>
          <label className="field-label">
            Kind
            <select value={participant.kind} onChange={e => update('kind', e.target.value as ParticipantKind)}>
              {PARTICIPANT_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="field-label">Color<input type="color" value={participant.color ?? '#ffffff'} onChange={e => update('color', e.target.value)} /></label>
        </div>
      );
    }

    if (message) {
      const update = (field: keyof SequenceMessage, value: unknown) => {
        onChange({
          ...diagram,
          messages: diagram.messages.map(m => m.id === selectedId ? { ...m, [field]: value } : m),
        });
      };
      const participantOptions = diagram.participants.map(p => ({ id: p.id, name: p.name }));
      return (
        <div className="properties-panel">
          <div className="prop-title">Message</div>
          <label className="field-label">Label<input value={message.label} onChange={e => update('label', e.target.value)} /></label>
          <label className="field-label">
            From
            <select value={message.from} onChange={e => update('from', e.target.value)}>
              {participantOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field-label">
            To
            <select value={message.to} onChange={e => update('to', e.target.value)}>
              {participantOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field-label">
            Arrow style
            <select value={message.style} onChange={e => update('style', e.target.value as ArrowStyle)}>
              {ARROW_STYLES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>
      );
    }
  }

  if (diagram.type === 'class') {
    const classEl = diagram.classes.find(c => c.id === selectedId);
    const rel = diagram.relationships.find(r => r.id === selectedId);

    if (classEl) {
      const updateClass = (field: keyof ClassElement, value: unknown) => {
        onChange({
          ...diagram,
          classes: diagram.classes.map(c => c.id === selectedId ? { ...c, [field]: value } : c),
        });
      };
      return (
        <div className="properties-panel">
          <div className="prop-title">{classEl.kind}</div>
          <label className="field-label">Name<input value={classEl.name} onChange={e => updateClass('name', e.target.value)} /></label>
          <label className="field-label">Stereotype<input value={classEl.stereotype ?? ''} onChange={e => updateClass('stereotype', e.target.value || undefined)} placeholder="e.g. Service" /></label>
          <label className="field-label">Color<input type="color" value={classEl.color ?? '#ffffff'} onChange={e => updateClass('color', e.target.value)} /></label>
          <div className="prop-title" style={{ marginTop: 8 }}>Members</div>
          {classEl.members.map((m, mi) => (
            <div key={m.id} className="member-row">
              <select value={m.visibility} style={{ width: 36 }} onChange={e => {
                const next = classEl.members.map((x, i) => i === mi ? { ...x, visibility: e.target.value as Visibility } : x);
                updateClass('members', next);
              }}>
                {VISIBILITIES.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
              <input value={m.name} placeholder="name" onChange={e => {
                const next = classEl.members.map((x, i) => i === mi ? { ...x, name: e.target.value } : x);
                updateClass('members', next);
              }} />
              <input value={m.type ?? ''} placeholder="type" style={{ width: 70 }} onChange={e => {
                const next = classEl.members.map((x, i) => i === mi ? { ...x, type: e.target.value || undefined } : x);
                updateClass('members', next);
              }} />
              <label><input type="checkbox" checked={m.isMethod} onChange={e => {
                const next = classEl.members.map((x, i) => i === mi ? { ...x, isMethod: e.target.checked } : x);
                updateClass('members', next);
              }} /> ()</label>
              <button className="btn sm danger" onClick={() => updateClass('members', classEl.members.filter((_, i) => i !== mi))}>×</button>
            </div>
          ))}
          <button className="btn sm" style={{ marginTop: 4 }} onClick={() => {
            updateClass('members', [...classEl.members, { id: makeId(), visibility: '+' as Visibility, name: 'newField', isMethod: false }]);
          }}>+ Add member</button>
        </div>
      );
    }

    if (rel) {
      return (
        <div className="properties-panel">
          <div className="prop-title">Relationship</div>
          <label className="field-label">
            Type
            <select value={rel.type} onChange={e => onChange({
              ...diagram,
              relationships: diagram.relationships.map(r => r.id === selectedId ? { ...r, type: e.target.value as ClassRelationship['type'] } : r),
            })}>
              {(['extends', 'implements', 'composition', 'aggregation', 'association', 'dependency', 'realization'] as const).map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Label
            <input value={rel.centerLabel ?? ''} onChange={e => onChange({
              ...diagram,
              relationships: diagram.relationships.map(r => r.id === selectedId ? { ...r, centerLabel: e.target.value || undefined } : r),
            })} />
          </label>
        </div>
      );
    }
  }

  if (diagram.type === 'component') {
    const el = diagram.elements.find(e => e.id === selectedId);
    const link = diagram.links.find(l => l.id === selectedId);

    if (el) {
      const update = (field: keyof ComponentElement, value: unknown) => {
        onChange({
          ...diagram,
          elements: diagram.elements.map(x => x.id === selectedId ? { ...x, [field]: value } : x),
        });
      };
      const kinds: ComponentKind[] = ['component', 'interface', 'database', 'cloud', 'node', 'queue', 'actor', 'package', 'person', 'system', 'container'];
      const isC4 = el.kind === 'person' || el.kind === 'system' || el.kind === 'container';
      const packageOptions = diagram.elements.filter(x => x.kind === 'package' && x.id !== el.id);
      return (
        <div className="properties-panel">
          <div className="prop-title">{el.kind}</div>
          <label className="field-label">Name<input value={el.name} onChange={e => update('name', e.target.value)} /></label>
          <label className="field-label">Alias<input value={el.alias ?? ''} onChange={e => update('alias', e.target.value || undefined)} placeholder="Optional short alias" /></label>
          <label className="field-label">
            Kind
            <select value={el.kind} onChange={e => update('kind', e.target.value as ComponentKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          {isC4 && (
            <>
              <label className="field-label">
                Description
                <input
                  value={el.description ?? ''}
                  onChange={e => update('description', e.target.value || undefined)}
                  placeholder="Short description (C4)"
                />
              </label>
              {el.kind === 'container' && (
                <label className="field-label">
                  Technology
                  <input
                    value={el.technology ?? ''}
                    onChange={e => update('technology', e.target.value || undefined)}
                    placeholder="e.g. React, Postgres"
                  />
                </label>
              )}
            </>
          )}
          <label className="field-label">
            Sprite
            <input
              value={el.sprite ?? ''}
              onChange={e => update('sprite', e.target.value || undefined)}
              placeholder="e.g. AWS_LAMBDA (C4/AWS sprite name)"
            />
          </label>
          {packageOptions.length > 0 && el.kind !== 'package' && (
            <label className="field-label">
              Parent package
              <select
                value={el.parent ?? ''}
                onChange={e => update('parent', e.target.value || undefined)}
              >
                <option value="">(none)</option>
                {packageOptions.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="field-label">Color<input type="color" value={el.color ?? '#ffffff'} onChange={e => update('color', e.target.value)} /></label>
        </div>
      );
    }

    if (link) {
      const update = (field: keyof ComponentLink, value: unknown) => {
        onChange({
          ...diagram,
          links: diagram.links.map(l => l.id === selectedId ? { ...l, [field]: value } : l),
        });
      };
      const styles: ComponentLinkStyle[] = ['-->', '->', '--', '..>', '..'];
      return (
        <div className="properties-panel">
          <div className="prop-title">Link</div>
          <label className="field-label">
            Style
            <select value={link.style} onChange={e => update('style', e.target.value as ComponentLinkStyle)}>
              {styles.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="field-label">Label<input value={link.label ?? ''} onChange={e => update('label', e.target.value || undefined)} /></label>
        </div>
      );
    }
  }

  // ── Activity ──────────────────────────────────────────────────────────
  if (diagram.type === 'activity') {
    const node = diagram.nodes.find(n => n.id === selectedId);
    const edge = diagram.edges.find(e => e.id === selectedId);
    if (node) {
      const update = (field: keyof ActivityNode, value: unknown) => {
        onChange({ ...diagram, nodes: diagram.nodes.map(n => n.id === selectedId ? { ...n, [field]: value } : n) });
      };
      const kinds: ActivityNodeKind[] = ['start', 'stop', 'action', 'decision', 'merge', 'note'];
      return (
        <div className="properties-panel">
          <div className="prop-title">{node.kind}</div>
          {(node.kind === 'action' || node.kind === 'decision' || node.kind === 'note') && (
            <label className="field-label">Label<input value={node.label} onChange={e => update('label', e.target.value)} /></label>
          )}
          <label className="field-label">Kind
            <select value={node.kind} onChange={e => update('kind', e.target.value as ActivityNodeKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        </div>
      );
    }
    if (edge) {
      const update = (field: keyof ActivityEdge, value: unknown) => {
        onChange({ ...diagram, edges: diagram.edges.map(e => e.id === selectedId ? { ...e, [field]: value } : e) });
      };
      return (
        <div className="properties-panel">
          <div className="prop-title">Flow</div>
          <label className="field-label">Branch label<input value={edge.label ?? ''} onChange={e => update('label', e.target.value || undefined)} placeholder="yes / no / condition" /></label>
        </div>
      );
    }
  }

  // ── State ─────────────────────────────────────────────────────────────
  if (diagram.type === 'state') {
    const node = diagram.nodes.find(n => n.id === selectedId);
    const trans = diagram.transitions.find(t => t.id === selectedId);
    if (node) {
      const update = (field: keyof StateNode, value: unknown) => {
        onChange({ ...diagram, nodes: diagram.nodes.map(n => n.id === selectedId ? { ...n, [field]: value } : n) });
      };
      const kinds: StateNodeKind[] = ['start', 'stop', 'state', 'choice', 'fork', 'join'];
      return (
        <div className="properties-panel">
          <div className="prop-title">{node.kind}</div>
          {node.kind === 'state' && (
            <label className="field-label">Label<input value={node.label} onChange={e => update('label', e.target.value)} /></label>
          )}
          <label className="field-label">Kind
            <select value={node.kind} onChange={e => update('kind', e.target.value as StateNodeKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        </div>
      );
    }
    if (trans) {
      const update = (field: keyof StateTransition, value: unknown) => {
        onChange({ ...diagram, transitions: diagram.transitions.map(t => t.id === selectedId ? { ...t, [field]: value } : t) });
      };
      return (
        <div className="properties-panel">
          <div className="prop-title">Transition</div>
          <label className="field-label">Event / guard<input value={trans.label ?? ''} onChange={e => update('label', e.target.value || undefined)} placeholder="e.g. submit [valid]" /></label>
        </div>
      );
    }
  }

  // ── Use case ──────────────────────────────────────────────────────────
  if (diagram.type === 'usecase') {
    const node = diagram.nodes.find(n => n.id === selectedId);
    const link = diagram.links.find(l => l.id === selectedId);
    if (node) {
      const update = (field: keyof UseCaseNode, value: unknown) => {
        onChange({ ...diagram, nodes: diagram.nodes.map(n => n.id === selectedId ? { ...n, [field]: value } : n) });
      };
      const kinds: UseCaseNodeKind[] = ['actor', 'usecase', 'boundary'];
      return (
        <div className="properties-panel">
          <div className="prop-title">{node.kind}</div>
          <label className="field-label">Label<input value={node.label} onChange={e => update('label', e.target.value)} /></label>
          <label className="field-label">Alias<input value={node.alias ?? ''} onChange={e => update('alias', e.target.value || undefined)} placeholder="short id used in code" /></label>
          <label className="field-label">Kind
            <select value={node.kind} onChange={e => update('kind', e.target.value as UseCaseNodeKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        </div>
      );
    }
    if (link) {
      const update = (field: keyof UseCaseLink, value: unknown) => {
        onChange({ ...diagram, links: diagram.links.map(l => l.id === selectedId ? { ...l, [field]: value } : l) });
      };
      const kinds: UseCaseLinkKind[] = ['association', 'include', 'extend', 'generalization'];
      return (
        <div className="properties-panel">
          <div className="prop-title">{link.kind}</div>
          <label className="field-label">Kind
            <select value={link.kind} onChange={e => update('kind', e.target.value as UseCaseLinkKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="field-label">Label<input value={link.label ?? ''} onChange={e => update('label', e.target.value || undefined)} /></label>
        </div>
      );
    }
  }

  // ── Gantt ─────────────────────────────────────────────────────────────
  if (diagram.type === 'gantt') {
    const task = diagram.tasks.find(t => t.id === selectedId);
    if (task) {
      const update = (patch: Partial<GanttTask>) => {
        onChange({ ...diagram, tasks: diagram.tasks.map(t => t.id === selectedId ? { ...t, ...patch } : t) });
      };
      const remove = () => {
        onChange({
          ...diagram,
          tasks: diagram.tasks
            .filter(t => t.id !== selectedId)
            .map(t => ({ ...t, after: t.after?.filter(d => d !== selectedId) })),
        });
      };
      const otherTasks = diagram.tasks.filter(t => t.id !== selectedId);
      const after = task.after ?? [];
      function toggleDep(depId: string) {
        const next = after.includes(depId) ? after.filter(d => d !== depId) : [...after, depId];
        // Clearing `start` when adding a dep so the dep actually drives the start.
        update({ after: next.length ? next : undefined, start: next.length ? undefined : task!.start });
      }
      return (
        <div className="properties-panel">
          <div className="prop-title">Task</div>
          <label className="field-label">Name<input value={task.label} onChange={e => update({ label: e.target.value })} placeholder="Task name" /></label>
          <label className="field-label">Start
            <input
              type="date"
              value={task.start ?? ''}
              onChange={e => update({ start: e.target.value || undefined, after: undefined })}
            />
          </label>
          <label className="field-label">End
            <input
              type="date"
              value={task.end ?? ''}
              onChange={e => update({ end: e.target.value || undefined })}
            />
          </label>
          <label className="field-label">Duration (days)
            <input
              type="number"
              min={1}
              value={task.durationDays ?? ''}
              onChange={e => {
                const v = e.target.value;
                update({ durationDays: v === '' ? undefined : Math.max(1, parseInt(v, 10) || 1) });
              }}
              placeholder="used when no explicit end"
            />
          </label>
          <label className="field-label">Color
            <input
              type="color"
              value={task.color ?? '#0ea5e9'}
              onChange={e => update({ color: e.target.value })}
            />
          </label>
          {otherTasks.length > 0 && (
            <div className="field-label">
              <div style={{ marginBottom: 4 }}>Depends on <small style={{ color: 'var(--text-3)' }}>(starts after)</small></div>
              <div className="prop-dep-list">
                {otherTasks.map(t => (
                  <label key={t.id} className="prop-checkbox-row">
                    <input
                      type="checkbox"
                      checked={after.includes(t.id)}
                      onChange={() => toggleDep(t.id)}
                    />
                    <span>{t.label || '(unnamed)'}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <button type="button" className="btn sm danger prop-delete-btn" onClick={remove}>🗑 Delete task</button>
        </div>
      );
    }
  }

  // ── Mindmap ───────────────────────────────────────────────────────────
  if (diagram.type === 'mindmap') {
    const node = diagram.nodes.find(n => n.id === selectedId);
    if (node) {
      const update = (patch: Partial<MindmapNode>) => {
        onChange({ ...diagram, nodes: diagram.nodes.map(n => n.id === selectedId ? { ...n, ...patch } : n) });
      };
      const remove = () => {
        // Remove this node and all descendants (cascade).
        const toRemove = new Set<string>([selectedId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const n of diagram.nodes) {
            if (n.parent && toRemove.has(n.parent) && !toRemove.has(n.id)) {
              toRemove.add(n.id); grew = true;
            }
          }
        }
        onChange({ ...diagram, nodes: diagram.nodes.filter(n => !toRemove.has(n.id)) });
      };
      const isRoot = node.parent === null;
      return (
        <div className="properties-panel">
          <div className="prop-title">{isRoot ? 'Root' : 'Branch'}</div>
          <label className="field-label">Label<input value={node.label} onChange={e => update({ label: e.target.value })} /></label>
          {!isRoot && (
            <label className="field-label">Side
              <select value={node.side ?? 'right'} onChange={e => update({ side: e.target.value as 'left' | 'right' })}>
                <option value="right">right</option>
                <option value="left">left</option>
              </select>
            </label>
          )}
          <label className="field-label">Color
            <input
              type="color"
              value={node.color ?? '#0ea5e9'}
              onChange={e => update({ color: e.target.value })}
            />
          </label>
          {!isRoot && (
            <button type="button" className="btn sm danger prop-delete-btn" onClick={remove}>🗑 Delete branch (+ children)</button>
          )}
        </div>
      );
    }
  }

  return <div className="properties-panel empty"><p>Unknown selection.</p></div>;
}
