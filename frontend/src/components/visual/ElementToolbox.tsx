// packages/plantpad/frontend/src/components/visual/ElementToolbox.tsx
import type { ParticipantKind, ClassKind } from '../../lib/visualModel';

interface SequenceToolboxProps {
  onAddParticipant: (kind: ParticipantKind) => void;
  onAddMessage: () => void;
  onAddGroup: (type: 'loop' | 'alt' | 'opt') => void;
}

interface ClassToolboxProps {
  onAddClass: (kind: ClassKind) => void;
  onAddRelationship: (type: 'extends' | 'implements' | 'composition' | 'aggregation' | 'association') => void;
}

const PARTICIPANT_ICONS: Record<ParticipantKind, string> = {
  participant: '□',
  actor: '☺',
  boundary: '⊕',
  control: '○',
  entity: '◉',
  database: '▣',
  queue: '▷',
  collections: '▤',
};

export function SequenceToolbox({ onAddParticipant, onAddMessage, onAddGroup }: SequenceToolboxProps) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Participants</div>
      {(Object.entries(PARTICIPANT_ICONS) as [ParticipantKind, string][]).map(([kind, icon]) => (
        <button
          key={kind}
          className="toolbox-btn"
          title={`Add ${kind}`}
          onClick={() => onAddParticipant(kind)}
        >
          <span className="toolbox-icon">{icon}</span>
          <span>{kind}</span>
        </button>
      ))}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">Messages</div>
      <button className="toolbox-btn" onClick={() => onAddMessage()}>
        <span className="toolbox-icon">→</span>
        <span>Message</span>
      </button>
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">Groups</div>
      {(['loop', 'alt', 'opt'] as const).map(g => (
        <button key={g} className="toolbox-btn" onClick={() => onAddGroup(g)}>
          <span className="toolbox-icon">[ ]</span>
          <span>{g}</span>
        </button>
      ))}
    </div>
  );
}

export function ClassToolbox({ onAddClass, onAddRelationship }: ClassToolboxProps) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Elements</div>
      {(['class', 'abstract class', 'interface', 'enum'] as ClassKind[]).map(kind => (
        <button key={kind} className="toolbox-btn" onClick={() => onAddClass(kind)}>
          <span className="toolbox-icon">⬜</span>
          <span>{kind}</span>
        </button>
      ))}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">Relationships</div>
      {([
        { type: 'extends', label: 'Extends', icon: '◁—' },
        { type: 'implements', label: 'Implements', icon: '◁··' },
        { type: 'composition', label: 'Composition', icon: '◆—' },
        { type: 'aggregation', label: 'Aggregation', icon: '◇—' },
        { type: 'association', label: 'Association', icon: '——' },
      ] as const).map(r => (
        <button key={r.type} className="toolbox-btn" onClick={() => onAddRelationship(r.type)}>
          <span className="toolbox-icon">{r.icon}</span>
          <span>{r.label}</span>
        </button>
      ))}
    </div>
  );
}
