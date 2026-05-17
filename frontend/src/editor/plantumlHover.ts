// Hover tooltips for PlantUML keywords. Shows a short description on mouse
// hover so users learn the syntax without flipping to docs.

import { hoverTooltip } from '@codemirror/view';

// Most common keywords + brief descriptions. Keep concise — the tooltip is
// a hint, not full documentation. Link out for more.
const KEYWORD_DESCRIPTIONS: Record<string, string> = {
  // Block markers
  '@startuml': 'Begin a UML diagram. Pair with @enduml.',
  '@enduml': 'End the UML diagram.',
  '@startmindmap': 'Begin a mind map. Use * for first-level branches.',
  '@endmindmap': 'End the mind map.',
  '@startgantt': 'Begin a Gantt chart. Tasks declared with [Name] syntax.',
  '@endgantt': 'End the Gantt chart.',
  '@startjson': 'Begin a JSON diagram.',
  '@endjson': 'End the JSON diagram.',
  '@startwbs': 'Begin a Work Breakdown Structure.',
  '@endwbs': 'End the WBS.',

  // Sequence
  participant: 'Declare a sequence participant. Example: `participant Alice`.',
  actor: 'Declare a sequence actor (stick figure).',
  boundary: 'Declare a boundary (system edge).',
  control: 'Declare a control (orchestrator).',
  entity: 'Declare an entity (data object).',
  database: 'Declare a database (cylinder).',
  collections: 'Declare a collections participant (stacked rectangles).',
  queue: 'Declare a queue participant.',
  activate: 'Show activation bar starting on a lifeline. Pair with `deactivate`.',
  deactivate: 'End the activation bar.',
  destroy: 'Destroy a participant (X mark on lifeline).',
  create: 'Mark the next message as creating the target participant.',
  alt: 'Alternative fragment. Pair with `else` / `end`. Example: `alt success` ... `else failure` ... `end`.',
  opt: 'Optional fragment. Pair with `end`.',
  loop: 'Loop fragment. Example: `loop 1..N` ... `end`.',
  group: 'Group label fragment. Pair with `end`.',
  critical: 'Critical-region fragment. Pair with `end`.',
  ref: 'Reference fragment — points to a named sub-sequence.',
  break: 'Break fragment — early exit branch.',
  autonumber: 'Auto-number messages: `autonumber` or `autonumber 10 10`.',
  return: 'Return-message keyword (after `activate`).',

  // Class
  class: 'Declare a class. Example: `class User { +name: String }`.',
  interface: 'Declare an interface.',
  enum: 'Declare an enum.',
  abstract: 'Declare an abstract class.',
  package: 'Group classes into a package. Example: `package "Models" { ... }`.',
  namespace: 'Group classes into a namespace (like package, dotted access).',
  extends: 'Class inheritance (alternative to `<|--`).',
  implements: 'Interface implementation (alternative to `<|..`).',

  // Component
  component: 'Declare a component. Example: `component [Frontend]`.',
  cloud: 'Cloud-shaped container.',
  node: 'Node (server / VM).',
  artifact: 'Artifact (file / library).',
  folder: 'Folder container.',
  frame: 'Frame container.',
  rectangle: 'Rectangle container.',
  storage: 'Storage container.',
  agent: 'Agent (running service).',
  card: 'Card container.',
  hexagon: 'Hexagon shape.',

  // Activity
  start: 'Activity start (filled circle).',
  stop: 'Activity stop (bullseye).',
  if: 'Decision branch. Use `if (condition) then (yes)` ... `else (no)` ... `endif`.',
  endif: 'End an if/else block.',
  repeat: 'Repeat-until loop. Use `repeat` ... `repeat while (cond)`.',
  while: 'While loop. Use `while (cond)` ... `endwhile`.',
  endwhile: 'End a while loop.',
  fork: 'Parallel-branch start. Pair with `fork again` and `end fork`.',
  again: 'Next parallel branch in a fork. Used as `fork again`.',
  detach: 'Detach (no merge) for an activity branch.',
  kill: 'Kill an activity branch.',

  // State
  state: 'Declare a state. Composite: `state Outer { state Inner }`.',
  concurrency: 'Concurrency separator inside a composite state.',

  // Notes / labels
  note: 'Note. Examples: `note left of X : text` or `note over A, B : text`.',
  title: 'Diagram title.',
  header: 'Page header text.',
  footer: 'Page footer text.',
  legend: 'Legend block. Pair with `end legend`.',
  newpage: 'Force a page break in the rendered output.',
  hide: 'Hide elements. Example: `hide empty members`.',
  show: 'Show elements. Example: `show members`.',
  scale: 'Scale the output. Example: `scale 1.5` or `scale 800 width`.',

  // Skin / style
  skinparam: 'Set a style property (legacy). Prefer the `<style>` block.',

  // Directives
  '!include': 'Include another PlantUML file.',
  '!includeurl': 'Include from a URL.',
  '!theme': 'Apply a theme. Example: `!theme cerulean`.',
  '!define': 'Define a macro.',
  '!pragma': 'Set a pragma. Example: `!pragma layout smetana`.',
  '!option': 'Set a render option. Example: `!option handwritten true`.',
};

function tokenAt(text: string, pos: number): { text: string; from: number; to: number } | null {
  // Find a word/identifier or @keyword or !keyword around pos.
  let start = pos;
  let end = pos;
  // Walk backwards while character is part of a token.
  while (start > 0 && /[\w@!]/.test(text[start - 1])) start--;
  while (end < text.length && /[\w@!]/.test(text[end])) end++;
  if (start === end) return null;
  return { text: text.slice(start, end), from: start, to: end };
}

export const plantumlHover = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos);
  const token = tokenAt(line.text, pos - line.from);
  if (!token) return null;
  const key = token.text.toLowerCase();
  const desc = KEYWORD_DESCRIPTIONS[key] ?? KEYWORD_DESCRIPTIONS[token.text];
  if (!desc) return null;
  return {
    pos: line.from + token.from,
    end: line.from + token.to,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-plantuml-tooltip';
      const name = document.createElement('strong');
      name.textContent = token.text;
      const body = document.createElement('div');
      body.textContent = desc;
      dom.append(name, body);
      return { dom };
    },
  };
});
