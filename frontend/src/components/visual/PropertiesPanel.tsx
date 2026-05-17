// packages/plantpad/frontend/src/components/visual/PropertiesPanel.tsx
import { makeId } from '../../lib/visualModel';
import type {
  VisualDiagram, SequenceParticipant, SequenceMessage, SequenceNote, NoteSide,
  ClassElement, ClassRelationship,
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
    const note = (diagram.notes ?? []).find(n => n.id === selectedId);
    const group = (diagram.groups ?? []).find(g => g.id === selectedId);

    if (group) {
      const updateGroup = (patch: Partial<typeof group>) => {
        onChange({
          ...diagram,
          groups: diagram.groups.map(g => g.id === selectedId ? { ...g, ...patch } : g),
        });
      };
      const removeGroup = () => {
        onChange({ ...diagram, groups: diagram.groups.filter(g => g.id !== selectedId) });
      };
      const GROUP_TYPES = ['loop', 'alt', 'opt', 'group', 'critical', 'break', 'ref'] as const;
      const messagesInOrder = diagram.messages;
      const memberSet = new Set(group.messageIds);
      return (
        <div className="properties-panel">
          <div className="prop-title">{group.type} group</div>
          <label className="field-label">
            Type
            <select value={group.type} onChange={e => updateGroup({ type: e.target.value as typeof group.type })}>
              {GROUP_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="field-label">
            Label <small>(condition / count)</small>
            <input value={group.label} onChange={e => updateGroup({ label: e.target.value })} placeholder="e.g. 1..N or [valid]" />
          </label>
          <div className="field-section">Messages in this group</div>
          <div className="prop-dep-list">
            {messagesInOrder.map(m => (
              <label key={m.id} className="prop-checkbox-row">
                <input
                  type="checkbox"
                  checked={memberSet.has(m.id)}
                  onChange={() => {
                    const next = memberSet.has(m.id)
                      ? group.messageIds.filter(id => id !== m.id)
                      : [...group.messageIds, m.id];
                    updateGroup({ messageIds: next });
                  }}
                />
                <span>{m.label || '(message)'}</span>
              </label>
            ))}
          </div>
          <button type="button" className="btn sm danger prop-delete-btn" onClick={removeGroup}>🗑 Delete group</button>
        </div>
      );
    }

    if (note) {
      const updateNote = (patch: Partial<SequenceNote>) => {
        onChange({
          ...diagram,
          notes: (diagram.notes ?? []).map(n => n.id === selectedId ? { ...n, ...patch } : n),
        });
      };
      const NOTE_SIDES: NoteSide[] = ['left', 'right', 'over'];
      return (
        <div className="properties-panel">
          <div className="prop-title">Note</div>
          <label className="field-label">
            Text
            <textarea
              value={note.text}
              onChange={e => updateNote({ text: e.target.value })}
              rows={3}
              placeholder="Note text (multi-line ok)"
            />
          </label>
          <label className="field-label">
            Attached to
            <select value={note.participantId} onChange={e => updateNote({ participantId: e.target.value })}>
              {diagram.participants.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field-label">
            Side
            <select value={note.side} onChange={e => updateNote({ side: e.target.value as NoteSide })}>
              {NOTE_SIDES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          {note.side === 'over' && diagram.participants.length > 1 && (
            <label className="field-label">
              Spans across <small>(in addition to attached)</small>
              <select
                multiple
                value={note.overParticipantIds ?? []}
                onChange={e => {
                  const values = Array.from(e.target.selectedOptions).map(o => o.value);
                  updateNote({ overParticipantIds: values.length > 0 ? values : undefined });
                }}
                style={{ minHeight: 70 }}
              >
                {diagram.participants
                  .filter(p => p.id !== note.participantId)
                  .map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="field-label">Color<input type="color" value={note.color ?? '#FEF3C7'} onChange={e => updateNote({ color: e.target.value })} /></label>
        </div>
      );
    }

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
          <div className="field-toggles">
            <label className="field-toggle">
              <input
                type="checkbox"
                checked={!!message.activate}
                onChange={e => update('activate', e.target.checked || undefined)}
              />
              activate target
            </label>
            <label className="field-toggle">
              <input
                type="checkbox"
                checked={!!message.deactivate}
                onChange={e => update('deactivate', e.target.checked || undefined)}
              />
              deactivate target
            </label>
          </div>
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
          <label className="field-label">
            Note <small>(shown next to class)</small>
            <textarea
              value={classEl.note ?? ''}
              onChange={e => updateClass('note', e.target.value || undefined)}
              placeholder="Optional note text"
              rows={2}
            />
          </label>
          <label className="field-label">
            Package <small>(grouping)</small>
            <input
              list="class-packages"
              value={classEl.packageName ?? ''}
              onChange={e => updateClass('packageName', e.target.value || undefined)}
              placeholder="(none) or type a package name"
            />
            <datalist id="class-packages">
              {Array.from(new Set([
                ...(diagram.classes.map(c => c.packageName).filter(Boolean) as string[]),
                ...((diagram.packages ?? []).map(p => p.name)),
              ])).map(name => <option key={name} value={name} />)}
            </datalist>
          </label>
          <div className="field-section">Members</div>
          {classEl.members.map((m, mi) => {
            const patchMember = (patch: Partial<typeof m>) => {
              const next = classEl.members.map((x, i) => i === mi ? { ...x, ...patch } : x);
              updateClass('members', next);
            };
            return (
              <div key={m.id} className="member-row">
                <div className="member-row-top">
                  <select
                    value={m.visibility}
                    style={{ width: 40 }}
                    title="Visibility"
                    onChange={e => patchMember({ visibility: e.target.value as Visibility })}
                  >
                    {VISIBILITIES.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <input value={m.name} placeholder="name" onChange={e => patchMember({ name: e.target.value })} />
                  <input value={m.type ?? ''} placeholder="type" style={{ width: 80 }} onChange={e => patchMember({ type: e.target.value || undefined })} />
                  <button className="btn sm danger" title="Remove member" onClick={() => updateClass('members', classEl.members.filter((_, i) => i !== mi))}>×</button>
                </div>
                <div className="member-row-flags">
                  <label className="field-toggle">
                    <input type="checkbox" checked={m.isMethod} onChange={e => patchMember({ isMethod: e.target.checked })} />
                    method ()
                  </label>
                  <label className="field-toggle">
                    <input type="checkbox" checked={!!m.isStatic} onChange={e => patchMember({ isStatic: e.target.checked || undefined })} />
                    static
                  </label>
                  <label className="field-toggle">
                    <input type="checkbox" checked={!!m.isAbstract} onChange={e => patchMember({ isAbstract: e.target.checked || undefined })} />
                    abstract
                  </label>
                </div>
              </div>
            );
          })}
          <button className="btn sm" style={{ marginTop: 4, alignSelf: 'flex-start' }} onClick={() => {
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
      const kinds: ActivityNodeKind[] = ['start', 'stop', 'action', 'decision', 'merge', 'fork', 'join', 'note'];
      const existingLanes = Array.from(new Set([
        ...(diagram.swimlanes ?? []),
        ...diagram.nodes.map(n => n.swimlane).filter(Boolean) as string[],
      ]));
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
          <label className="field-label">
            Swim lane <small>(free-form column)</small>
            <input
              list="activity-swimlanes"
              value={node.swimlane ?? ''}
              onChange={e => update('swimlane', e.target.value || undefined)}
              placeholder="(none) or e.g. Backend, Client"
            />
            <datalist id="activity-swimlanes">
              {existingLanes.map(l => <option key={l} value={l} />)}
            </datalist>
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
      const isPlainState = node.kind === 'state';
      return (
        <div className="properties-panel">
          <div className="prop-title">{node.kind}</div>
          {isPlainState && (
            <label className="field-label">Label<input value={node.label} onChange={e => update('label', e.target.value)} /></label>
          )}
          <label className="field-label">Kind
            <select value={node.kind} onChange={e => update('kind', e.target.value as StateNodeKind)}>
              {kinds.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          {isPlainState && (() => {
            // Build descendants set so a state can't pick itself or a descendant
            // as its parent (would create an infinite loop).
            const descendants = new Set<string>([node.id]);
            let changed = true;
            while (changed) {
              changed = false;
              for (const n of diagram.nodes) {
                if (n.parent && descendants.has(n.parent) && !descendants.has(n.id)) {
                  descendants.add(n.id);
                  changed = true;
                }
              }
            }
            const eligibleParents = diagram.nodes.filter(
              n => n.kind === 'state' && !descendants.has(n.id),
            );
            return (
              <>
                {eligibleParents.length > 0 && (
                  <label className="field-label">
                    Parent state <small>(nest inside)</small>
                    <select
                      value={node.parent ?? ''}
                      onChange={e => update('parent', e.target.value || undefined)}
                    >
                      <option value="">(top level)</option>
                      {eligibleParents.map(p => (
                        <option key={p.id} value={p.id}>{p.label || '(unnamed)'}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            );
          })()}
          {isPlainState && (
            <>
              <label className="field-label">
                Entry action <small>(on enter)</small>
                <input
                  value={node.entryAction ?? ''}
                  onChange={e => update('entryAction', e.target.value || undefined)}
                  placeholder='e.g. log("entered")'
                />
              </label>
              <label className="field-label">
                Exit action <small>(on leave)</small>
                <input
                  value={node.exitAction ?? ''}
                  onChange={e => update('exitAction', e.target.value || undefined)}
                  placeholder="e.g. cleanup()"
                />
              </label>
              <label className="field-label">
                Internal activities <small>(one per line)</small>
                <textarea
                  value={node.body ?? ''}
                  onChange={e => update('body', e.target.value || undefined)}
                  rows={3}
                  placeholder={'e.g.\ndo / poll(server)\nevent / handleClick'}
                />
              </label>
            </>
          )}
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
          <div className="field-toggles">
            <label className="field-toggle">
              <input
                type="checkbox"
                checked={!!task.milestone}
                onChange={e => update({ milestone: e.target.checked || undefined })}
              />
              milestone
              <small style={{ marginLeft: 4, color: 'var(--text-3)' }}>(◆ single day)</small>
            </label>
          </div>
          {!task.milestone && (
            <label className="field-label">
              Progress: {task.progress ?? 0}%
              <input
                type="range"
                min={0} max={100} step={5}
                value={task.progress ?? 0}
                onChange={e => {
                  const v = parseInt(e.target.value, 10);
                  update({ progress: v === 0 ? undefined : v });
                }}
              />
            </label>
          )}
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
    // Nothing selected — show calendar settings instead of empty state.
    const update = (patch: Partial<typeof diagram>) => onChange({ ...diagram, ...patch });
    return (
      <div className="properties-panel">
        <div className="prop-title">Calendar</div>
        <label className="field-label">Project start
          <input
            type="date"
            value={diagram.projectStart ?? ''}
            onChange={e => update({ projectStart: e.target.value || undefined })}
          />
        </label>
        <div className="field-toggles">
          <label className="field-toggle">
            <input
              type="checkbox"
              checked={!!diagram.skipWeekends}
              onChange={e => update({ skipWeekends: e.target.checked || undefined })}
            />
            Skip weekends
          </label>
        </div>
        <label className="field-label">
          Holidays <small>(YYYY-MM-DD, one per line)</small>
          <textarea
            value={(diagram.holidays ?? []).join('\n')}
            onChange={e => {
              const dates = e.target.value
                .split('\n')
                .map(s => s.trim())
                .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s));
              update({ holidays: dates.length > 0 ? dates : undefined });
            }}
            placeholder={'2026-12-25\n2026-12-26'}
            rows={3}
          />
        </label>
      </div>
    );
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
