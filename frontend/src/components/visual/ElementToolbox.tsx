// packages/plantpad/frontend/src/components/visual/ElementToolbox.tsx
import type {
  ParticipantKind, ClassKind, RelationshipType, ComponentKind, ComponentLinkStyle,
  ActivityNodeKind, StateNodeKind, UseCaseNodeKind, UseCaseLinkKind,
} from '../../lib/visualModel';

interface SequenceToolboxProps {
  onAddParticipant: (kind: ParticipantKind) => void;
  onAddMessage: () => void;
  onAddGroup: (type: 'loop' | 'alt' | 'opt' | 'group' | 'critical') => void;
  onAddNote?: () => void;
}

interface ClassToolboxProps {
  onAddClass: (kind: ClassKind) => void;
  /** Current relationship type used when the user hover-drags between two classes. */
  currentRelType?: RelationshipType;
  onSelectRelType?: (type: RelationshipType) => void;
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

const CLASS_ICONS: Record<ClassKind, string> = {
  class: '⬜',
  'abstract class': '𝒜',
  interface: '◯',
  enum: '⋮',
};

export function SequenceToolbox({ onAddParticipant, onAddMessage, onAddGroup, onAddNote }: SequenceToolboxProps) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Participants <small>· drag onto canvas</small></div>
      {(Object.entries(PARTICIPANT_ICONS) as [ParticipantKind, string][]).map(([kind, icon]) => (
        <button
          key={kind}
          className="toolbox-btn"
          title={`Add ${kind} (click or drag onto canvas)`}
          draggable
          onDragStart={e => {
            e.dataTransfer.setData('application/x-plantpad-participant', kind);
            e.dataTransfer.effectAllowed = 'copy';
          }}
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
      {onAddNote && (
        <button className="toolbox-btn" onClick={() => onAddNote()}>
          <span className="toolbox-icon">📝</span>
          <span>Note</span>
        </button>
      )}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">Groups <small>· wrap selected msgs</small></div>
      {(['loop', 'alt', 'opt', 'group', 'critical'] as const).map(g => (
        <button
          key={g}
          className="toolbox-btn"
          title={`Wrap selected messages in a ${g} block (wraps all messages if none selected)`}
          onClick={() => onAddGroup(g)}
        >
          <span className="toolbox-icon">[ ]</span>
          <span>{g}</span>
        </button>
      ))}
    </div>
  );
}

const RELATIONSHIPS: { type: RelationshipType; label: string; icon: string }[] = [
  { type: 'extends',     label: 'Extends',     icon: '◁—' },
  { type: 'implements',  label: 'Implements',  icon: '◁··' },
  { type: 'realization', label: 'Realization', icon: '◁..' },
  { type: 'composition', label: 'Composition', icon: '◆—' },
  { type: 'aggregation', label: 'Aggregation', icon: '◇—' },
  { type: 'association', label: 'Association', icon: '——' },
  { type: 'dependency',  label: 'Dependency',  icon: '⇢' },
];

interface ComponentToolboxProps {
  onAddComponent: (kind: ComponentKind) => void;
  currentLinkStyle?: ComponentLinkStyle;
  onSelectLinkStyle?: (s: ComponentLinkStyle) => void;
}

const COMPONENT_ICONS: Record<ComponentKind, string> = {
  component: '⬜',
  interface: '◯',
  database: '▣',
  cloud: '☁',
  node: '⬣',
  queue: '▷',
  actor: '☺',
  package: '▦',
  person: '🧑',
  system: '◆',
  container: '▭',
  // Deployment-flavored kinds. Available in the same palette so users
  // building deployment diagrams (which PlantUML treats as component
  // diagrams syntactically) get the cubes/folders/artifacts they need.
  artifact: '📄',
  executable: '▶',
  folder: '📁',
  frame: '⊟',
  rectangle: '▭',
  storage: '🗄',
};

const COMP_LINK_STYLES: { style: ComponentLinkStyle; label: string; icon: string }[] = [
  { style: '-->', label: 'Solid arrow',   icon: '——▶' },
  { style: '->',  label: 'Short arrow',   icon: '—▶'  },
  { style: '--',  label: 'Solid line',    icon: '——'  },
  { style: '..>', label: 'Dashed arrow',  icon: '··▶' },
  { style: '..',  label: 'Dashed line',   icon: '····'},
];

export function ComponentToolbox({ onAddComponent, currentLinkStyle = '-->', onSelectLinkStyle }: ComponentToolboxProps) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Elements <small>· drag onto canvas</small></div>
      {(Object.entries(COMPONENT_ICONS) as [ComponentKind, string][]).map(([kind, icon]) => (
        <button
          key={kind}
          className="toolbox-btn"
          title={`Add ${kind} (click or drag)`}
          draggable
          onDragStart={e => {
            e.dataTransfer.setData('application/x-plantpad-component', kind);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => onAddComponent(kind)}
        >
          <span className="toolbox-icon">{icon}</span>
          <span>{kind}</span>
        </button>
      ))}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">
        Link style
        <small>· used when you drag between two boxes</small>
      </div>
      {COMP_LINK_STYLES.map(s => (
        <button
          key={s.style}
          className={`toolbox-btn${currentLinkStyle === s.style ? ' active' : ''}`}
          onClick={() => onSelectLinkStyle?.(s.style)}
        >
          <span className="toolbox-icon">{s.icon}</span>
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

// ── Activity / State / Use case toolboxes ─────────────────────────────────

const ACTIVITY_KINDS: { kind: ActivityNodeKind; label: string; icon: string }[] = [
  { kind: 'start',    label: 'Start',    icon: '●' },
  { kind: 'action',   label: 'Action',   icon: '▭' },
  { kind: 'decision', label: 'Decision', icon: '◆' },
  { kind: 'merge',    label: 'Merge',    icon: '◇' },
  { kind: 'fork',     label: 'Fork',     icon: '━' },
  { kind: 'join',     label: 'Join',     icon: '━' },
  { kind: 'note',     label: 'Note',     icon: '✏️' },
  { kind: 'stop',     label: 'Stop',     icon: '◉' },
];

export function ActivityToolbox({ onAddNode }: { onAddNode: (kind: ActivityNodeKind) => void }) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Activity nodes <small>· drag onto canvas</small></div>
      {ACTIVITY_KINDS.map(k => (
        <button key={k.kind} className="toolbox-btn"
          draggable
          onDragStart={e => { e.dataTransfer.setData('application/x-plantpad-activity', k.kind); e.dataTransfer.effectAllowed = 'copy'; }}
          onClick={() => onAddNode(k.kind)}>
          <span className="toolbox-icon">{k.icon}</span>
          <span>{k.label}</span>
        </button>
      ))}
    </div>
  );
}

const STATE_KINDS: { kind: StateNodeKind; label: string; icon: string }[] = [
  { kind: 'start',  label: 'Start',  icon: '●' },
  { kind: 'state',  label: 'State',  icon: '▭' },
  { kind: 'choice', label: 'Choice', icon: '◆' },
  { kind: 'fork',   label: 'Fork',   icon: '━' },
  { kind: 'join',   label: 'Join',   icon: '━' },
  { kind: 'stop',   label: 'Stop',   icon: '◉' },
];

export function StateToolbox({ onAddNode }: { onAddNode: (kind: StateNodeKind) => void }) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">State nodes <small>· drag onto canvas</small></div>
      {STATE_KINDS.map(k => (
        <button key={k.kind} className="toolbox-btn"
          draggable
          onDragStart={e => { e.dataTransfer.setData('application/x-plantpad-state', k.kind); e.dataTransfer.effectAllowed = 'copy'; }}
          onClick={() => onAddNode(k.kind)}>
          <span className="toolbox-icon">{k.icon}</span>
          <span>{k.label}</span>
        </button>
      ))}
    </div>
  );
}

const USECASE_KINDS: { kind: UseCaseNodeKind; label: string; icon: string }[] = [
  { kind: 'actor',   label: 'Actor',          icon: '☺' },
  { kind: 'usecase', label: 'Use case',       icon: '◯' },
  { kind: 'boundary',label: 'System boundary',icon: '▦' },
];

const USECASE_LINK_KINDS: { kind: UseCaseLinkKind; label: string; icon: string }[] = [
  { kind: 'association',    label: 'Association',    icon: '——▶' },
  { kind: 'include',        label: '<<include>>',    icon: '··▶' },
  { kind: 'extend',         label: '<<extend>>',     icon: '··▶' },
  { kind: 'generalization', label: 'Generalization', icon: '◁——' },
];

export function MindmapToolbox({ onAddChildToRoot }: { onAddChildToRoot: () => void }) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Mindmap</div>
      <p className="toolbox-hint">Select a node to see its <strong>+</strong>, <strong>×</strong>, and <strong>⇄</strong> buttons. Double-click to rename.</p>
      <button className="toolbox-btn" onClick={onAddChildToRoot}>
        <span className="toolbox-icon">＋</span>
        <span>Add child to root</span>
      </button>
    </div>
  );
}

export function GanttToolbox({ onAddTask }: { onAddTask: () => void }) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Gantt</div>
      <p className="toolbox-hint">Drag a bar to move it, drag its right edge to resize. Select a row for the delete button.</p>
      <button className="toolbox-btn" onClick={onAddTask}>
        <span className="toolbox-icon">＋</span>
        <span>Add task</span>
      </button>
    </div>
  );
}

export function UseCaseToolbox({ onAddNode, currentLinkKind, onSelectLinkKind }: {
  onAddNode: (kind: UseCaseNodeKind) => void;
  currentLinkKind: UseCaseLinkKind;
  onSelectLinkKind: (k: UseCaseLinkKind) => void;
}) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Elements <small>· drag onto canvas</small></div>
      {USECASE_KINDS.map(k => (
        <button key={k.kind} className="toolbox-btn"
          draggable
          onDragStart={e => { e.dataTransfer.setData('application/x-plantpad-usecase', k.kind); e.dataTransfer.effectAllowed = 'copy'; }}
          onClick={() => onAddNode(k.kind)}>
          <span className="toolbox-icon">{k.icon}</span>
          <span>{k.label}</span>
        </button>
      ))}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">Link kind <small>· used when you drag between two nodes</small></div>
      {USECASE_LINK_KINDS.map(l => (
        <button key={l.kind} className={`toolbox-btn${currentLinkKind === l.kind ? ' active' : ''}`}
          onClick={() => onSelectLinkKind(l.kind)}>
          <span className="toolbox-icon">{l.icon}</span>
          <span>{l.label}</span>
        </button>
      ))}
    </div>
  );
}

export function ClassToolbox({ onAddClass, currentRelType = 'association', onSelectRelType }: ClassToolboxProps) {
  return (
    <div className="visual-toolbox">
      <div className="toolbox-section-label">Elements <small>· drag onto canvas</small></div>
      {(Object.entries(CLASS_ICONS) as [ClassKind, string][]).map(([kind, icon]) => (
        <button
          key={kind}
          className="toolbox-btn"
          title={`Add ${kind} (click or drag onto canvas)`}
          draggable
          onDragStart={e => {
            e.dataTransfer.setData('application/x-plantpad-class', kind);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => onAddClass(kind)}
        >
          <span className="toolbox-icon">{icon}</span>
          <span>{kind}</span>
        </button>
      ))}
      <div className="toolbox-divider" />
      <div className="toolbox-section-label">
        Relationship style
        <small>· used when you drag between two classes</small>
      </div>
      {RELATIONSHIPS.map(r => (
        <button
          key={r.type}
          className={`toolbox-btn${currentRelType === r.type ? ' active' : ''}`}
          onClick={() => onSelectRelType?.(r.type)}
        >
          <span className="toolbox-icon">{r.icon}</span>
          <span>{r.label}</span>
        </button>
      ))}
    </div>
  );
}
