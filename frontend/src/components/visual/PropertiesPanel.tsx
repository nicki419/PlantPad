// packages/plantpad/frontend/src/components/visual/PropertiesPanel.tsx
import { makeId } from '../../lib/visualModel';
import type { VisualDiagram, SequenceParticipant, SequenceMessage, ClassElement, ClassRelationship, ParticipantKind, ArrowStyle, Visibility } from '../../lib/visualModel';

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

  return <div className="properties-panel empty"><p>Unknown selection.</p></div>;
}
