/**
 * Detects whether a source blob is PlantUML or Mermaid by sniffing the first
 * meaningful (non-comment, non-blank) line. We intentionally keep this dumb
 * and conservative: anything not clearly Mermaid falls back to PlantUML so
 * the existing backend renderer keeps handling unknown content.
 */
export type DiagramFormat = 'plantuml' | 'mermaid';

// Mermaid v11 keywords for graph-type lines. Order matters — `flowchart` and
// `graph` accept a direction suffix (TB/LR/etc), the others stand alone.
const MERMAID_OPENERS = [
  /^\s*flowchart(\s+(TB|BT|LR|RL|TD))?/i,
  /^\s*graph(\s+(TB|BT|LR|RL|TD))?/i,
  /^\s*sequenceDiagram\b/i,
  /^\s*classDiagram(-v2)?\b/i,
  /^\s*stateDiagram(-v2)?\b/i,
  /^\s*erDiagram\b/i,
  /^\s*journey\b/i,
  /^\s*gantt\b/i,
  /^\s*pie\b/i,
  /^\s*requirementDiagram\b/i,
  /^\s*mindmap\b/i,
  /^\s*timeline\b/i,
  /^\s*quadrantChart\b/i,
  /^\s*xychart-beta\b/i,
  /^\s*sankey-beta\b/i,
  /^\s*block-beta\b/i,
];

export function detectFormat(source: string): DiagramFormat {
  // PlantUML wins immediately if there's an @startxxx directive anywhere
  // near the top — Mermaid never uses these and a stray @startuml inside
  // a comment is vanishingly rare in real diagrams.
  const head = source.slice(0, 4096);
  if (/^\s*@start[a-z]+\b/im.test(head)) return 'plantuml';

  // Otherwise look for a Mermaid opener on the first meaningful line.
  for (const raw of head.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('%%') || line.startsWith('//')) continue; // mermaid + js-style comments
    if (line.startsWith("'")) return 'plantuml'; // PlantUML single-line comment
    for (const re of MERMAID_OPENERS) {
      if (re.test(line)) return 'mermaid';
    }
    // First meaningful line wasn't a known Mermaid opener → treat as PlantUML.
    break;
  }
  return 'plantuml';
}
