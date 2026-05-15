// packages/plantpad/frontend/src/components/VisualEditor.tsx
import { useState } from 'react';
import { SequenceCanvas } from './visual/SequenceCanvas';
import { ClassCanvas } from './visual/ClassCanvas';
import { SequenceToolbox, ClassToolbox } from './visual/ElementToolbox';
import { PropertiesPanel } from './visual/PropertiesPanel';
import { parsePlantUML } from '../lib/plantumlParser';
import { generatePlantUML } from '../lib/plantumlCodegen';
import {
  type VisualDiagram, type SequenceDiagram, type ClassDiagram,
  type ParticipantKind, type ClassKind, type RelationshipType,
  emptySequenceDiagram, emptyClassDiagram, makeId, detectDiagramType,
} from '../lib/visualModel';

interface Props {
  source: string;
  onChange: (source: string) => void;
  onExitVisual: () => void;
}

export function VisualEditor({ source, onChange, onExitVisual }: Props) {
  const [diagram, setDiagram] = useState<VisualDiagram>(() => {
    return parsePlantUML(source) ?? emptySequenceDiagram();
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const diagramType = detectDiagramType(source);
  const canVisualize = diagramType !== 'unknown';

  function handleDiagramChange(next: VisualDiagram) {
    setDiagram(next);
    onChange(generatePlantUML(next));
  }

  function addParticipant(kind: ParticipantKind) {
    if (diagram.type !== 'sequence') return;
    const next: SequenceDiagram = {
      ...diagram,
      participants: [...diagram.participants, { id: makeId(), kind, name: `${kind}${diagram.participants.length + 1}` }],
    };
    handleDiagramChange(next);
  }

  function addMessage() {
    if (diagram.type !== 'sequence' || diagram.participants.length < 2) return;
    const next: SequenceDiagram = {
      ...diagram,
      messages: [...diagram.messages, {
        id: makeId(),
        from: diagram.participants[0].id,
        to: diagram.participants[1].id,
        label: 'message',
        style: '->',
      }],
    };
    handleDiagramChange(next);
  }

  function addClass(kind: ClassKind) {
    if (diagram.type !== 'class') return;
    const next: ClassDiagram = {
      ...diagram,
      classes: [...diagram.classes, { id: makeId(), kind, name: `Class${diagram.classes.length + 1}`, members: [] }],
    };
    handleDiagramChange(next);
  }

  function addRelationship(type: RelationshipType) {
    if (diagram.type !== 'class' || diagram.classes.length < 2) return;
    const next: ClassDiagram = {
      ...diagram,
      relationships: [...diagram.relationships, {
        id: makeId(),
        from: diagram.classes[0].id,
        to: diagram.classes[1].id,
        type,
      }],
    };
    handleDiagramChange(next);
  }

  function switchDiagramType(type: 'sequence' | 'class') {
    if (diagram.type === type) return;
    const next = type === 'sequence' ? emptySequenceDiagram() : emptyClassDiagram();
    handleDiagramChange(next);
  }

  return (
    <div className="visual-editor">
      <div className="visual-editor-toolbar">
        <div className="ve-type-toggle">
          <button className={diagram.type === 'sequence' ? 'active' : ''} onClick={() => switchDiagramType('sequence')}>Sequence</button>
          <button className={diagram.type === 'class' ? 'active' : ''} onClick={() => switchDiagramType('class')}>Class</button>
        </div>
        <div className="ve-toolbar-spacer" />
        <button className="btn sm" onClick={onExitVisual} title="Switch back to text editor">← Text mode</button>
      </div>

      <div className="visual-editor-body">
        {diagram.type === 'sequence' ? (
          <SequenceToolbox
            onAddParticipant={addParticipant}
            onAddMessage={addMessage}
            onAddGroup={() => {}}
          />
        ) : (
          <ClassToolbox
            onAddClass={addClass}
            onAddRelationship={addRelationship}
          />
        )}

        <div className="visual-canvas-area">
          {!canVisualize ? (
            <div className="visual-unsupported">
              <p>This diagram type can't be edited visually yet.</p>
              <p>Supported: sequence and class diagrams.</p>
            </div>
          ) : (
            <>
              {diagram.type === 'sequence' && (
                <SequenceCanvas
                  diagram={diagram}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onChange={handleDiagramChange}
                />
              )}
              {diagram.type === 'class' && (
                <ClassCanvas
                  diagram={diagram}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onChange={handleDiagramChange}
                />
              )}
            </>
          )}
        </div>

        <PropertiesPanel
          diagram={diagram}
          selectedId={selectedId}
          onChange={handleDiagramChange}
        />
      </div>
    </div>
  );
}
