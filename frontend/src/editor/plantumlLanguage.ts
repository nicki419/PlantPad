import { StreamLanguage, syntaxHighlighting, HighlightStyle, foldService } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const KEYWORDS = new Set([
  'startuml','enduml','startsalt','endsalt','startmindmap','endmindmap',
  'startgantt','endgantt','startjson','endjson','startyaml','endyaml',
  'startwbs','endwbs','startregex','endregex',
  'class','interface','enum','abstract','package','namespace','note',
  'as','is','extends','implements','component','artifact','actor','boundary',
  'control','entity','database','collections','queue','node','cloud','frame',
  'folder','file','rectangle','storage','agent','card','hexagon','label',
  'participant','activate','deactivate','destroy','create','box','end',
  'loop','alt','else','opt','break','critical','group','ref','return',
  'title','header','footer','legend','newpage','autonumber','hide','show',
  'left','right','top','bottom','over','of','on','link','then','if','endif',
  'repeat','while','endwhile','fork','again','kill','detach','start','stop',
  'state','transition','concurrency','skinparam','scale',
  // Mermaid v11 graph types + common keywords. Sharing one highlighter
  // means a single .puml file can carry either dialect without us needing
  // to switch language extensions at runtime.
  'flowchart','graph','sequencediagram','classdiagram','classdiagram-v2',
  'statediagram','statediagram-v2','erdiagram','journey','gantt','pie',
  'requirementdiagram','mindmap','timeline','quadrantchart','xychart-beta',
  'sankey-beta','block-beta','subgraph','direction',
]);

const DIRECTIVES = new Set([
  'theme','include','include_many','includesub','pragma','define','undef',
  'ifdef','ifndef','endif','else','import','startsub','endsub',
]);

const PARTICIPANT_TYPES = new Set([
  'actor','boundary','control','entity','database','collections','queue','participant',
]);

export const plantumlLanguage = StreamLanguage.define({
  token(stream) {
    // Single-line comments
    if (stream.sol() && stream.match(/\s*'.*/)) return 'comment';
    if (stream.match(/'.*/)) return 'comment';

    // Directives
    if (stream.match(/![a-zA-Z_][\w-]*/i)) {
      const matched = stream.current().slice(1).toLowerCase();
      return DIRECTIVES.has(matched) ? 'meta' : 'meta';
    }

    // @ directives
    if (stream.match(/@(?:startuml|enduml|startsalt|endsalt|startmindmap|endmindmap|startgantt|endgantt|startjson|endjson|startyaml|endyaml|startwbs|endwbs|startregex|endregex)\b/i)) {
      return 'keyword';
    }

    // Strings in double quotes
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';

    // Stereotypes
    if (stream.match(/<<[^>]+>>/)) return 'typeName';

    // Hex colors
    if (stream.match(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[a-zA-Z][\w-]*)\b/)) return 'string';

    // Numbers
    if (stream.match(/\d+(?:\.\d+)?/)) return 'number';

    // Arrows
    if (stream.match(/[-xo*+#|<>=\[\]:]+/i)) return 'operator';

    // Keywords and identifiers
    if (stream.match(/[a-z_][\w-]*/i)) {
      const matched = stream.current().toLowerCase();
      if (KEYWORDS.has(matched)) return 'keyword';
      if (PARTICIPANT_TYPES.has(matched)) return 'typeName';
      return 'variableName';
    }

    // Type names (uppercase)
    if (stream.match(/[A-Z][\w-]*/)) return 'typeName';

    stream.next();
    return null;
  },
});

// Fold ranges: any line starting with `@startX` collapses through the matching
// `@endX` line. Supports nested blocks (each level matched independently).
export const plantumlFolding = foldService.of((state, lineStart, lineEnd) => {
  const line = state.doc.sliceString(lineStart, lineEnd);
  const start = line.match(/^\s*@start(\w+)\b/i);
  if (!start) return null;
  const tag = start[1].toLowerCase();
  const closer = new RegExp(`^\\s*@end${tag}\\b`, 'i');
  // Scan forward for matching @endX.
  for (let n = state.doc.lineAt(lineStart).number + 1; n <= state.doc.lines; n++) {
    const ln = state.doc.line(n);
    if (closer.test(ln.text)) return { from: lineEnd, to: ln.from - 1 };
  }
  return null;
});

export const plantumlHighlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: t.keyword, color: 'var(--cm-keyword)', fontWeight: '600' },
  { tag: t.meta, color: 'var(--cm-directive)', fontWeight: '600' },
  { tag: t.string, color: 'var(--cm-string)' },
  { tag: t.comment, color: 'var(--cm-comment)', fontStyle: 'italic' },
  { tag: t.number, color: 'var(--cm-number)' },
  { tag: t.operator, color: 'var(--cm-operator)' },
  { tag: t.typeName, color: 'var(--cm-type)' },
  { tag: t.variableName, color: 'var(--cm-variable)' },
]));
