// packages/plantpad/frontend/src/lib/plantumlParser.ts
import {
  type SequenceDiagram, type ClassDiagram, type VisualDiagram,
  type SequenceParticipant, type ClassElement, type ClassRelationship,
  type ParticipantKind, type ClassKind, type ArrowStyle, type RelationshipType,
  type Visibility, type ClassMember,
  emptySequenceDiagram, emptyClassDiagram, detectDiagramType, makeId,
} from './visualModel';

const PARTICIPANT_KINDS: ParticipantKind[] = ['actor', 'boundary', 'control', 'entity', 'database', 'queue', 'collections', 'participant'];

function parseSequence(lines: string[]): SequenceDiagram {
  const diagram = emptySequenceDiagram();
  const participantIndex: Record<string, string> = {};

  function getOrCreateParticipant(name: string): string {
    const clean = name.replace(/^"|"$/g, '');
    if (participantIndex[clean]) return participantIndex[clean];
    const id = makeId();
    diagram.participants.push({ id, kind: 'participant', name: clean });
    participantIndex[clean] = id;
    return id;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // participant / actor / etc.
    for (const kind of PARTICIPANT_KINDS) {
      const m = line.match(new RegExp(`^${kind}\\s+"?([^"\\n]+?)"?(?:\\s+as\\s+"?([^"\\n]+?)"?)?(?:\\s+#[\\w]+)?$`, 'i'));
      if (m) {
        const displayName = m[1].trim();
        const alias = m[2]?.trim();
        const id = makeId();
        diagram.participants.push({ id, kind: kind as ParticipantKind, name: displayName, alias });
        participantIndex[displayName] = id;
        if (alias) participantIndex[alias] = id;
        break;
      }
    }

    // messages: "A -> B: label" or "A --> B: label" etc.
    const msgMatch = line.match(/^"?([^">\-<]+?)"?\s*(->+|-->+|<-+|<--+|-\\|-\/)\s*"?([^":]+?)"?\s*:\s*(.*)$/);
    if (msgMatch) {
      const fromId = getOrCreateParticipant(msgMatch[1].trim());
      const toId = getOrCreateParticipant(msgMatch[3].trim());
      diagram.messages.push({
        id: makeId(),
        from: fromId,
        to: toId,
        label: msgMatch[4].trim(),
        style: msgMatch[2] as ArrowStyle,
      });
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) diagram.title = titleMatch[1];
  }

  return diagram;
}

function parseClass(lines: string[]): ClassDiagram {
  const diagram = emptyClassDiagram();
  let current: ClassElement | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;

    // class / interface / abstract class / enum
    const classMatch = line.match(/^(abstract\s+class|class|interface|enum)\s+"?(\w+)"?(?:\s+<<(.+?)>>)?(?:\s+#([\w]+))?(?:\s*\{)?$/i);
    if (classMatch) {
      current = {
        id: makeId(),
        kind: classMatch[1].toLowerCase() as ClassKind,
        name: classMatch[2],
        stereotype: classMatch[3],
        color: classMatch[4] ? `#${classMatch[4]}` : undefined,
        members: [],
      };
      diagram.classes.push(current);
      continue;
    }

    if (line === '}') { current = null; continue; }

    // member inside class block
    if (current) {
      const memberMatch = line.match(/^([+\-#~])\s*(?:\{(static|abstract)\}\s*)?(?:\{(static|abstract)\}\s*)?(\w+)(\(\))?\s*(?::\s*(.+))?$/);
      if (memberMatch) {
        current.members.push({
          id: makeId(),
          visibility: memberMatch[1] as Visibility,
          isStatic: memberMatch[2] === 'static' || memberMatch[3] === 'static',
          isAbstract: memberMatch[2] === 'abstract' || memberMatch[3] === 'abstract',
          name: memberMatch[4],
          isMethod: !!memberMatch[5],
          type: memberMatch[6],
        });
      }
      continue;
    }

    // relationship: "A <|-- B" or "A --> B : label"
    const relMatch = line.match(/^"?(\w+)"?\s+(<\|--|<\|\.\.|o--|o\.\.|--|\*--|--\*|\.\.\|>|\.\.|\.\.>|-->) "?(\w+)"?(?:\s*:\s*(.+))?$/);
    if (relMatch) {
      const symToType: Record<string, RelationshipType> = {
        '<|--': 'extends', '<|..': 'implements', '*--': 'composition',
        'o--': 'aggregation', '-->': 'association', '..>': 'dependency', '..|>': 'realization',
      };
      const fromClass = diagram.classes.find(c => c.name === relMatch[1]);
      const toClass = diagram.classes.find(c => c.name === relMatch[3]);
      if (fromClass && toClass) {
        diagram.relationships.push({
          id: makeId(),
          from: fromClass.id,
          to: toClass.id,
          type: symToType[relMatch[2]] ?? 'association',
          centerLabel: relMatch[4],
        });
      }
    }

    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) diagram.title = titleMatch[1];
  }

  return diagram;
}

export function parsePlantUML(source: string): VisualDiagram | null {
  const lines = source.split('\n');
  const type = detectDiagramType(source);
  if (type === 'sequence') return parseSequence(lines);
  if (type === 'class') return parseClass(lines);
  return null;
}
