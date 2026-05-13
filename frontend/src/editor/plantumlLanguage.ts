import { StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const keywords = /^(startuml|enduml|class|abstract|interface|enum|package|note|actor|participant|database|queue|entity|control|boundary|activate|deactivate|skinparam|title|caption|legend|header|footer|ref|over|of|right|left|up|down|as|extends|implements|return|autonumber|group|alt|opt|loop|par|critical|break|detach|label|goto|start|stop|if|then|else|elseif|endif|repeat|while)\b/i;

export const plantumlLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.sol() && stream.match(/\s*'.*/)) return 'comment';
    if (stream.match(/'.*/)) return 'comment';
    if (stream.match(/@(?:startuml|enduml|startsalt|endsalt|startmindmap|endmindmap)\b/i)) return 'keyword';
    if (stream.match(/![a-zA-Z_][\w-]*/)) return 'atom';
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';
    if (stream.match(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[a-zA-Z][\w-]*)\b/)) return 'number';
    if (stream.match(/<<[^>]+>>/)) return 'attribute';
    if (stream.match(/[-.xo*+#|<>=\[\]:]+(?:left|right|up|down)?[-.xo*+#|<>=\[\]:]*/i)) return 'operator';
    if (stream.match(keywords)) return 'keyword';
    if (stream.match(/[A-Z][\w-]*/)) return 'typeName';
    if (stream.match(/[a-z_][\w-]*/i)) return 'variableName';
    stream.next();
    return null;
  },
});

export const plantumlHighlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: t.keyword, color: 'var(--cm-keyword)', fontWeight: '600' },
  { tag: t.atom, color: 'var(--cm-directive)', fontWeight: '600' },
  { tag: t.string, color: 'var(--cm-string)' },
  { tag: t.comment, color: 'var(--cm-comment)', fontStyle: 'italic' },
  { tag: t.number, color: 'var(--cm-number)' },
  { tag: t.operator, color: 'var(--cm-operator)' },
  { tag: t.attributeName, color: 'var(--cm-attribute)' },
  { tag: t.typeName, color: 'var(--cm-type)' },
  { tag: t.variableName, color: 'var(--cm-variable)' },
]));
