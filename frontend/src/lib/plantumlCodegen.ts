// packages/plantpad/frontend/src/lib/plantumlCodegen.ts
import type { SequenceDiagram, ClassDiagram, VisualDiagram, SequenceParticipant, ClassElement, ClassRelationship } from './visualModel';

const RELATIONSHIP_SYMBOLS: Record<string, string> = {
  extends: '<|--',
  implements: '<|..',
  composition: '*--',
  aggregation: 'o--',
  association: '-->',
  dependency: '..>',
  realization: '..|>',
};

function generateParticipant(p: SequenceParticipant): string {
  const hasAlias = p.alias && p.alias !== p.name;
  const displayPart = `"${p.name}"`;
  const aliasPart = hasAlias ? ` as ${p.alias}` : '';
  const color = p.color ? ` #${p.color.replace('#', '')}` : '';
  return `${p.kind} ${displayPart}${aliasPart}${color}`;
}

function generateClass(c: ClassElement): string {
  const lines: string[] = [];
  const stereotype = c.stereotype ? ` <<${c.stereotype}>>` : '';
  const color = c.color ? ` #${c.color.replace('#', '')}` : '';
  lines.push(`${c.kind} "${c.name}"${stereotype}${color} {`);
  for (const m of c.members) {
    const static_ = m.isStatic ? '{static} ' : '';
    const abstract_ = m.isAbstract ? '{abstract} ' : '';
    const type_ = m.type ? `: ${m.type}` : '';
    const parens = m.isMethod ? '()' : '';
    lines.push(`  ${m.visibility}${static_}${abstract_}${m.name}${parens}${type_}`);
  }
  lines.push('}');
  return lines.join('\n');
}

function generateRelationship(r: ClassRelationship): string {
  const sym = RELATIONSHIP_SYMBOLS[r.type] ?? '--';
  const fromLabel = r.fromLabel ? ` "${r.fromLabel}"` : '';
  const toLabel = r.toLabel ? ` "${r.toLabel}"` : '';
  const centerLabel = r.centerLabel ? ` : ${r.centerLabel}` : '';
  return `"${r.from}"${fromLabel} ${sym}${toLabel} "${r.to}"${centerLabel}`;
}

export function generateSequence(diagram: SequenceDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  lines.push('');
  for (const p of diagram.participants) {
    lines.push(generateParticipant(p));
  }
  if (diagram.participants.length > 0) lines.push('');
  for (const msg of diagram.messages) {
    const fromParticipant = diagram.participants.find(p => p.id === msg.from);
    const toParticipant = diagram.participants.find(p => p.id === msg.to);
    const fromName = fromParticipant
      ? (fromParticipant.alias && fromParticipant.alias !== fromParticipant.name
          ? fromParticipant.alias
          : `"${fromParticipant.name}"`)
      : msg.from;
    const toName = toParticipant
      ? (toParticipant.alias && toParticipant.alias !== toParticipant.name
          ? toParticipant.alias
          : `"${toParticipant.name}"`)
      : msg.to;
    if (msg.activate) lines.push(`activate ${toName}`);
    lines.push(`${fromName} ${msg.style} ${toName}: ${msg.label}`);
    if (msg.deactivate) lines.push(`deactivate ${toName}`);
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

export function generateClass_(diagram: ClassDiagram): string {
  const lines: string[] = ['@startuml'];
  if (diagram.title) lines.push(`title ${diagram.title}`);
  lines.push('');
  for (const c of diagram.classes) {
    lines.push(generateClass(c));
    lines.push('');
  }
  for (const r of diagram.relationships) {
    const fromClass = diagram.classes.find(c => c.id === r.from);
    const toClass = diagram.classes.find(c => c.id === r.to);
    const rel: ClassRelationship = {
      ...r,
      from: fromClass?.name ?? r.from,
      to: toClass?.name ?? r.to,
    };
    lines.push(generateRelationship(rel));
  }
  lines.push('');
  lines.push('@enduml');
  return lines.join('\n');
}

export function generatePlantUML(diagram: VisualDiagram): string {
  if (diagram.type === 'sequence') return generateSequence(diagram);
  if (diagram.type === 'class') return generateClass_(diagram);
  return '@startuml\n@enduml';
}
