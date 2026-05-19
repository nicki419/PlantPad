export interface StyleProperties {
  global: {
    backgroundColor: string;
    fontName: string;
    fontSize: number;
    fontColor: string;
    arrowColor: string;
    arrowThickness: number;
    arrowFontColor: string;
    arrowFontSize: number;
    shadowing: boolean;
    lineType: 'ortho' | 'polyline' | '';
    roundCorner: number;
    padding: number;
    nodesep: number;
    ranksep: number;
    defaultBorderColor: string;
    titleFontColor: string;
    titleFontSize: number;
  };
  sequence: {
    participantBg: string;
    participantBorder: string;
    participantFontColor: string;
    actorBg: string;
    actorBorder: string;
    actorFontColor: string;
    arrowColor: string;
    arrowFontColor: string;
    arrowFontSize: number;
    lifelineBorder: string;
    lifelineBackground: string;
    groupBg: string;
    groupBorder: string;
    groupHeaderFontColor: string;
    dividerBg: string;
    dividerBorder: string;
    boxBg: string;
    boxBorder: string;
  };
  classdiagram: {
    classBg: string;
    classBorder: string;
    classFontColor: string;
    classHeaderBg: string;
    classAttributeFontSize: number;
    classAttributeFontColor: string;
    interfaceBg: string;
    interfaceBorder: string;
    abstractBg: string;
    abstractBorder: string;
    enumBg: string;
    enumBorder: string;
    arrowColor: string;
    arrowFontColor: string;
    stereotypeABg: string;
    stereotypeCBg: string;
    stereotypeEBg: string;
    stereotypeIBg: string;
    packageBg: string;
    packageBorder: string;
  };
  activity: {
    bg: string;
    border: string;
    fontColor: string;
    diamondBg: string;
    diamondBorder: string;
    diamondFontColor: string;
    startColor: string;
    endColor: string;
    barColor: string;
    arrowColor: string;
    arrowFontColor: string;
  };
  component: {
    componentBg: string;
    componentBorder: string;
    componentFontColor: string;
    packageBg: string;
    packageBorder: string;
    packageStyle: 'rectangle' | 'folder' | 'frame' | 'cloud' | 'node' | '';
    interfaceBg: string;
    interfaceBorder: string;
    databaseBg: string;
    databaseBorder: string;
    cloudBg: string;
    cloudBorder: string;
    nodeBg: string;
    nodeBorder: string;
  };
  state: {
    stateBg: string;
    stateBorder: string;
    stateFontColor: string;
    startColor: string;
    endColor: string;
    arrowColor: string;
  };
  usecase: {
    actorBg: string;
    actorBorder: string;
    usecaseBg: string;
    usecaseBorder: string;
    usecaseFontColor: string;
    arrowColor: string;
  };
  notes: {
    bg: string;
    border: string;
    fontColor: string;
    fontSize: number;
  };
}

export const DEFAULT_PROPERTIES: StyleProperties = {
  global: {
    backgroundColor: '#FFFFFF',
    fontName: 'Arial',
    fontSize: 13,
    fontColor: '#1F2937',
    arrowColor: '#374151',
    arrowThickness: 1,
    arrowFontColor: '#374151',
    arrowFontSize: 11,
    shadowing: false,
    lineType: '',
    roundCorner: 8,
    padding: 4,
    nodesep: 40,
    ranksep: 40,
    defaultBorderColor: '#CBD5E1',
    titleFontColor: '#0F172A',
    titleFontSize: 18,
  },
  sequence: {
    participantBg: '#E8F4FF',
    participantBorder: '#5B9BD5',
    participantFontColor: '#0F172A',
    actorBg: '#FFF3E0',
    actorBorder: '#D97706',
    actorFontColor: '#0F172A',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
    arrowFontSize: 11,
    lifelineBorder: '#9CA3AF',
    lifelineBackground: '#F3F4F6',
    groupBg: '#F3F4F6',
    groupBorder: '#9CA3AF',
    groupHeaderFontColor: '#0F172A',
    dividerBg: '#E5E7EB',
    dividerBorder: '#9CA3AF',
    boxBg: '#FFFFFF',
    boxBorder: '#D1D5DB',
  },
  classdiagram: {
    classBg: '#FFFFF0',
    classBorder: '#94A3B8',
    classFontColor: '#0F172A',
    classHeaderBg: '#E8E8FF',
    classAttributeFontSize: 12,
    classAttributeFontColor: '#374151',
    interfaceBg: '#F0FFF0',
    interfaceBorder: '#10B981',
    abstractBg: '#FFF0F0',
    abstractBorder: '#94A3B8',
    enumBg: '#F0F9FF',
    enumBorder: '#94A3B8',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
    stereotypeABg: '#FFE0B2',
    stereotypeCBg: '#FFFFE0',
    stereotypeEBg: '#FFE4E1',
    stereotypeIBg: '#E0F7FA',
    packageBg: '#FAFAFA',
    packageBorder: '#94A3B8',
  },
  activity: {
    bg: '#E8F4FF',
    border: '#5B9BD5',
    fontColor: '#0F172A',
    diamondBg: '#FFF3E0',
    diamondBorder: '#D97706',
    diamondFontColor: '#0F172A',
    startColor: '#22C55E',
    endColor: '#EF4444',
    barColor: '#374151',
    arrowColor: '#374151',
    arrowFontColor: '#374151',
  },
  component: {
    componentBg: '#FFFFFF',
    componentBorder: '#5B9BD5',
    componentFontColor: '#0F172A',
    packageBg: '#FAFAFA',
    packageBorder: '#94A3B8',
    packageStyle: '',
    interfaceBg: '#F0FFF0',
    interfaceBorder: '#10B981',
    databaseBg: '#FEF3C7',
    databaseBorder: '#D97706',
    cloudBg: '#F3F4F6',
    cloudBorder: '#9CA3AF',
    nodeBg: '#E0E7FF',
    nodeBorder: '#6366F1',
  },
  state: {
    stateBg: '#F0F9FF',
    stateBorder: '#0EA5E9',
    stateFontColor: '#0F172A',
    startColor: '#22C55E',
    endColor: '#EF4444',
    arrowColor: '#374151',
  },
  usecase: {
    actorBg: '#FFF3E0',
    actorBorder: '#D97706',
    usecaseBg: '#E8F4FF',
    usecaseBorder: '#5B9BD5',
    usecaseFontColor: '#0F172A',
    arrowColor: '#374151',
  },
  notes: {
    bg: '#FFFFE0',
    border: '#CA8A04',
    fontColor: '#374151',
    fontSize: 11,
  },
};

const FONT_OPTIONS = [
  'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana',
  'Trebuchet MS', 'IBM Plex Sans', 'Inter', 'Roboto', 'monospace',
];
export { FONT_OPTIONS };

/**
 * Modern CSS-style block. PlantUML 1.2025+ deprecated `skinparam padding`
 * (printed a yellow warning right on top of the rendered PNG) and recommends
 * the `<style>` block form documented at https://plantuml.com/style.
 *
 * We emit pure CSS — no skinparam, full stop. The old `generateSkinparams`
 * has been removed; if you need to bring back skinparam-only properties
 * (linetype, Nodesep, Ranksep), append them in the source by hand or via
 * preserved-directives.
 */
export function generateStyleBlock(props: StyleProperties): string {
  const G = props.global;
  const S = props.sequence;
  const C = props.classdiagram;
  const A = props.activity;
  const Comp = props.component;
  const St = props.state;
  const U = props.usecase;
  const N = props.notes;

  // Indented child block helper.
  const block = (selector: string, body: string[]): string => {
    const inner = body.filter(Boolean).map(l => '    ' + l).join('\n');
    return `  ${selector} {\n${inner}\n  }`;
  };

  const parts: string[] = [];
  parts.push('<style>');

  // Global / root — picked up by everything that doesn't override.
  parts.push(`  root {`);
  parts.push(`    BackgroundColor ${G.backgroundColor}`);
  parts.push(`    FontName ${G.fontName}`);
  parts.push(`    FontSize ${G.fontSize}`);
  parts.push(`    FontColor ${G.fontColor}`);
  parts.push(`    LineColor ${G.defaultBorderColor}`);
  parts.push(`    RoundCorner ${G.roundCorner}`);
  parts.push(`    Padding ${G.padding}`);
  parts.push(`    Shadowing ${G.shadowing ? '2.0' : '0.0'}`);
  parts.push(`  }`);

  parts.push(block('title', [
    `FontColor ${G.titleFontColor}`,
    `FontSize ${G.titleFontSize}`,
    `FontStyle bold`,
  ]));

  parts.push(block('arrow', [
    `LineColor ${G.arrowColor}`,
    `LineThickness ${G.arrowThickness}`,
    `FontColor ${G.arrowFontColor}`,
    `FontSize ${G.arrowFontSize}`,
  ]));

  // Sequence
  parts.push('  sequenceDiagram {');
  parts.push(block('participant', [
    `BackgroundColor ${S.participantBg}`,
    `LineColor ${S.participantBorder}`,
    `FontColor ${S.participantFontColor}`,
  ]));
  parts.push(block('actor', [
    `BackgroundColor ${S.actorBg}`,
    `LineColor ${S.actorBorder}`,
    `FontColor ${S.actorFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${S.arrowColor}`,
    `FontColor ${S.arrowFontColor}`,
    `FontSize ${S.arrowFontSize}`,
  ]));
  parts.push(block('lifeLine', [
    `LineColor ${S.lifelineBorder}`,
    `BackgroundColor ${S.lifelineBackground}`,
  ]));
  parts.push(block('group', [
    `BackgroundColor ${S.groupBg}`,
    `LineColor ${S.groupBorder}`,
    `FontColor ${S.groupHeaderFontColor}`,
  ]));
  parts.push(block('divider', [
    `BackgroundColor ${S.dividerBg}`,
    `LineColor ${S.dividerBorder}`,
  ]));
  parts.push(block('box', [
    `BackgroundColor ${S.boxBg}`,
    `LineColor ${S.boxBorder}`,
  ]));
  parts.push('  }');

  // Class
  parts.push('  classDiagram {');
  parts.push(block('class', [
    `BackgroundColor ${C.classBg}`,
    `LineColor ${C.classBorder}`,
    `FontColor ${C.classFontColor}`,
    block('header', [`BackgroundColor ${C.classHeaderBg}`]),
    block('attribute', [
      `FontColor ${C.classAttributeFontColor}`,
      `FontSize ${C.classAttributeFontSize}`,
    ]),
  ]));
  parts.push(block('interface', [
    `BackgroundColor ${C.interfaceBg}`,
    `LineColor ${C.interfaceBorder}`,
  ]));
  parts.push(block('abstract', [
    `BackgroundColor ${C.abstractBg}`,
    `LineColor ${C.abstractBorder}`,
  ]));
  parts.push(block('enum', [
    `BackgroundColor ${C.enumBg}`,
    `LineColor ${C.enumBorder}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${C.arrowColor}`,
    `FontColor ${C.arrowFontColor}`,
  ]));
  parts.push(block('package', [
    `BackgroundColor ${C.packageBg}`,
    `LineColor ${C.packageBorder}`,
  ]));
  parts.push('  }');

  // Activity
  parts.push('  activityDiagram {');
  parts.push(block('activity', [
    `BackgroundColor ${A.bg}`,
    `LineColor ${A.border}`,
    `FontColor ${A.fontColor}`,
  ]));
  parts.push(block('diamond', [
    `BackgroundColor ${A.diamondBg}`,
    `LineColor ${A.diamondBorder}`,
    `FontColor ${A.diamondFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${A.arrowColor}`,
    `FontColor ${A.arrowFontColor}`,
  ]));
  parts.push(block('circle', [
    `BackgroundColor ${A.startColor}`,
  ]));
  parts.push('  }');

  // Component
  parts.push('  componentDiagram {');
  parts.push(block('component', [
    `BackgroundColor ${Comp.componentBg}`,
    `LineColor ${Comp.componentBorder}`,
    `FontColor ${Comp.componentFontColor}`,
  ]));
  parts.push(block('interface', [
    `BackgroundColor ${Comp.interfaceBg}`,
    `LineColor ${Comp.interfaceBorder}`,
  ]));
  parts.push(block('database', [
    `BackgroundColor ${Comp.databaseBg}`,
    `LineColor ${Comp.databaseBorder}`,
  ]));
  parts.push(block('cloud', [
    `BackgroundColor ${Comp.cloudBg}`,
    `LineColor ${Comp.cloudBorder}`,
  ]));
  parts.push(block('node', [
    `BackgroundColor ${Comp.nodeBg}`,
    `LineColor ${Comp.nodeBorder}`,
  ]));
  parts.push('  }');

  // State
  parts.push('  stateDiagram {');
  parts.push(block('state', [
    `BackgroundColor ${St.stateBg}`,
    `LineColor ${St.stateBorder}`,
    `FontColor ${St.stateFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${St.arrowColor}`,
  ]));
  parts.push('  }');

  // Use case
  parts.push('  useCaseDiagram {');
  parts.push(block('actor', [
    `BackgroundColor ${U.actorBg}`,
    `LineColor ${U.actorBorder}`,
  ]));
  parts.push(block('usecase', [
    `BackgroundColor ${U.usecaseBg}`,
    `LineColor ${U.usecaseBorder}`,
    `FontColor ${U.usecaseFontColor}`,
  ]));
  parts.push(block('arrow', [
    `LineColor ${U.arrowColor}`,
  ]));
  parts.push('  }');

  // Notes (applies wherever notes appear)
  parts.push(block('note', [
    `BackgroundColor ${N.bg}`,
    `LineColor ${N.border}`,
    `FontColor ${N.fontColor}`,
    `FontSize ${N.fontSize}`,
  ]));

  // Gantt — supported via PlantUML's CSS-style block at the diagram level.
  parts.push('  ganttDiagram {');
  parts.push(`    BackgroundColor ${G.backgroundColor}`);
  parts.push(`    FontColor ${G.fontColor}`);
  parts.push(`    task {`);
  parts.push(`      BackgroundColor ${C.classBg}`);
  parts.push(`      LineColor ${C.classBorder}`);
  parts.push(`      FontColor ${G.fontColor}`);
  parts.push(`    }`);
  parts.push(`    milestone {`);
  parts.push(`      BackgroundColor ${G.arrowColor}`);
  parts.push(`      LineColor ${G.arrowColor}`);
  parts.push(`    }`);
  parts.push(`    arrow {`);
  parts.push(`      LineColor ${G.arrowColor}`);
  parts.push(`    }`);
  parts.push(`    separator {`);
  parts.push(`      LineColor ${G.defaultBorderColor}`);
  parts.push(`      BackgroundColor ${G.backgroundColor}`);
  parts.push(`    }`);
  parts.push(`    note {`);
  parts.push(`      BackgroundColor ${N.bg}`);
  parts.push(`      LineColor ${N.border}`);
  parts.push(`      FontColor ${N.fontColor}`);
  parts.push(`    }`);
  parts.push('  }');

  parts.push('</style>');
  return parts.join('\n');
}

/**
 * Convert a legacy skinparam-based style block into the modern CSS `<style>`
 * form. Non-skinparam lines (comments, `!include`, `!option`, etc.) are
 * preserved verbatim around the new block.
 *
 * Wiring: called from every style-import path (raw paste, JSON import, share
 * link) so users can drop a skinparam snippet and have it stored in the
 * modern form, and from export so legacy DB entries roundtrip as CSS.
 *
 * If the source has no `skinparam` lines, returns it unchanged.
 */
export function migrateStyleSource(source: string): string {
  const hasSkin = /\bskinparam\b/i.test(source);
  if (!hasSkin) return source;

  // Parse skinparams into structured props, fill missing fields from defaults
  // so generateStyleBlock can emit a full CSS block.
  const partial = parseSkinparams(source);
  const merged: StyleProperties = mergeProps(DEFAULT_PROPERTIES, partial);
  const cssBlock = generateStyleBlock(merged);

  // Strip skinparam lines, leave everything else. Find the index of the first
  // skinparam line so we can splice the CSS block in at the same spot
  // (preserves the user's intended ordering of comments / !includes).
  const lines = source.split('\n');
  let firstSkinparamIdx = -1;
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*skinparam\b/i.test(line)) {
      if (firstSkinparamIdx === -1) firstSkinparamIdx = kept.length;
      continue;
    }
    kept.push(line);
  }
  if (firstSkinparamIdx < 0) firstSkinparamIdx = 0;
  kept.splice(firstSkinparamIdx, 0, cssBlock);
  return kept.join('\n');
}

/** Recursive merge — Partial<StyleProperties> overlays on full defaults. */
function mergeProps(base: StyleProperties, patch: Partial<StyleProperties>): StyleProperties {
  const out: StyleProperties = JSON.parse(JSON.stringify(base));
  for (const key of Object.keys(patch)) {
    const k = key as keyof StyleProperties;
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const target = out[k] as unknown as Record<string, unknown>;
      Object.assign(target, v as Record<string, unknown>);
    } else if (v !== undefined) {
      (out as unknown as Record<string, unknown>)[key] = v;
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// StyleModel — single source of truth for the StyleCreator.
//
// Both Visual and Code modes read/write the same model. `props` is the
// structured form the visual form binds to. Everything we can't map (custom
// CSS rules, comments, top-level skinparams the user pasted) is preserved
// verbatim so a Code→Visual→Code roundtrip doesn't silently drop the user's
// work.
//
//   - preStyle / postStyle: text outside the <style>…</style> block
//   - unknownInside:        property lines we recognised as belonging to a
//                           selector but don't have a typed slot for
//                           (re-emitted into the same selector on switch back)
// ─────────────────────────────────────────────────────────────────────────────

export interface UnknownLine {
  /** Selector path joined by '>', e.g. 'sequenceDiagram>arrow'. Empty string
   *  for lines at the root of the style block. */
  path: string;
  /** Raw line as the user typed it, including any inline comment. */
  line: string;
}

export interface StyleModel {
  props: StyleProperties;
  preStyle: string;
  postStyle: string;
  unknownInside: UnknownLine[];
  /** True if the source had a <style> block at all. If false, the user pasted
   *  bare skinparams / comments and we treat the whole input as preStyle. */
  hadStyleBlock: boolean;
}

/** Path → setter on a StyleProperties draft. Returning false means the value
 *  failed to parse for its expected type — treat as unknown. */
type Setter = (props: StyleProperties, value: string) => boolean;

function setStr(section: keyof StyleProperties, key: string): Setter {
  return (p, v) => {
    const target = p[section] as unknown as Record<string, unknown>;
    target[key] = v;
    return true;
  };
}

function setNum(section: keyof StyleProperties, key: string): Setter {
  return (p, v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return false;
    const target = p[section] as unknown as Record<string, unknown>;
    target[key] = n;
    return true;
  };
}

function setShadowing(): Setter {
  return (p, v) => {
    const n = Number(v);
    p.global.shadowing = Number.isFinite(n) ? n > 0 : false;
    return true;
  };
}

/** All known (path → setter) mappings. The path encodes selector ancestors
 *  joined with '>', followed by '.' and the property name. Keep this in sync
 *  with generateStyleBlock — if you add a field to either, add it here. */
const PROP_MAP: Record<string, Setter> = {
  'root.BackgroundColor': setStr('global', 'backgroundColor'),
  'root.FontName':        setStr('global', 'fontName'),
  'root.FontSize':        setNum('global', 'fontSize'),
  'root.FontColor':       setStr('global', 'fontColor'),
  'root.LineColor':       setStr('global', 'defaultBorderColor'),
  'root.RoundCorner':     setNum('global', 'roundCorner'),
  'root.Padding':         setNum('global', 'padding'),
  'root.Shadowing':       setShadowing(),

  'title.FontColor': setStr('global', 'titleFontColor'),
  'title.FontSize': setNum('global', 'titleFontSize'),
  // Emitter always writes `FontStyle bold` for title. Accept and discard so
  // round-trip doesn't duplicate the line via unknownInside.
  'title.FontStyle': () => true,

  'arrow.LineColor':     setStr('global', 'arrowColor'),
  'arrow.LineThickness': setNum('global', 'arrowThickness'),
  'arrow.FontColor':     setStr('global', 'arrowFontColor'),
  'arrow.FontSize':      setNum('global', 'arrowFontSize'),

  'sequenceDiagram>participant.BackgroundColor': setStr('sequence', 'participantBg'),
  'sequenceDiagram>participant.LineColor':       setStr('sequence', 'participantBorder'),
  'sequenceDiagram>participant.FontColor':       setStr('sequence', 'participantFontColor'),
  'sequenceDiagram>actor.BackgroundColor':       setStr('sequence', 'actorBg'),
  'sequenceDiagram>actor.LineColor':             setStr('sequence', 'actorBorder'),
  'sequenceDiagram>actor.FontColor':             setStr('sequence', 'actorFontColor'),
  'sequenceDiagram>arrow.LineColor':             setStr('sequence', 'arrowColor'),
  'sequenceDiagram>arrow.FontColor':             setStr('sequence', 'arrowFontColor'),
  'sequenceDiagram>arrow.FontSize':              setNum('sequence', 'arrowFontSize'),
  'sequenceDiagram>lifeLine.LineColor':          setStr('sequence', 'lifelineBorder'),
  'sequenceDiagram>lifeLine.BackgroundColor':    setStr('sequence', 'lifelineBackground'),
  'sequenceDiagram>group.BackgroundColor':       setStr('sequence', 'groupBg'),
  'sequenceDiagram>group.LineColor':             setStr('sequence', 'groupBorder'),
  'sequenceDiagram>group.FontColor':             setStr('sequence', 'groupHeaderFontColor'),
  'sequenceDiagram>divider.BackgroundColor':     setStr('sequence', 'dividerBg'),
  'sequenceDiagram>divider.LineColor':           setStr('sequence', 'dividerBorder'),
  'sequenceDiagram>box.BackgroundColor':         setStr('sequence', 'boxBg'),
  'sequenceDiagram>box.LineColor':               setStr('sequence', 'boxBorder'),

  'classDiagram>class.BackgroundColor':                    setStr('classdiagram', 'classBg'),
  'classDiagram>class.LineColor':                          setStr('classdiagram', 'classBorder'),
  'classDiagram>class.FontColor':                          setStr('classdiagram', 'classFontColor'),
  'classDiagram>class>header.BackgroundColor':             setStr('classdiagram', 'classHeaderBg'),
  'classDiagram>class>attribute.FontColor':                setStr('classdiagram', 'classAttributeFontColor'),
  'classDiagram>class>attribute.FontSize':                 setNum('classdiagram', 'classAttributeFontSize'),
  'classDiagram>interface.BackgroundColor':                setStr('classdiagram', 'interfaceBg'),
  'classDiagram>interface.LineColor':                      setStr('classdiagram', 'interfaceBorder'),
  'classDiagram>abstract.BackgroundColor':                 setStr('classdiagram', 'abstractBg'),
  'classDiagram>abstract.LineColor':                       setStr('classdiagram', 'abstractBorder'),
  'classDiagram>enum.BackgroundColor':                     setStr('classdiagram', 'enumBg'),
  'classDiagram>enum.LineColor':                           setStr('classdiagram', 'enumBorder'),
  'classDiagram>arrow.LineColor':                          setStr('classdiagram', 'arrowColor'),
  'classDiagram>arrow.FontColor':                          setStr('classdiagram', 'arrowFontColor'),
  'classDiagram>package.BackgroundColor':                  setStr('classdiagram', 'packageBg'),
  'classDiagram>package.LineColor':                        setStr('classdiagram', 'packageBorder'),

  'activityDiagram>activity.BackgroundColor': setStr('activity', 'bg'),
  'activityDiagram>activity.LineColor':       setStr('activity', 'border'),
  'activityDiagram>activity.FontColor':       setStr('activity', 'fontColor'),
  'activityDiagram>diamond.BackgroundColor':  setStr('activity', 'diamondBg'),
  'activityDiagram>diamond.LineColor':        setStr('activity', 'diamondBorder'),
  'activityDiagram>diamond.FontColor':        setStr('activity', 'diamondFontColor'),
  'activityDiagram>arrow.LineColor':          setStr('activity', 'arrowColor'),
  'activityDiagram>arrow.FontColor':          setStr('activity', 'arrowFontColor'),
  'activityDiagram>circle.BackgroundColor':   setStr('activity', 'startColor'),

  'componentDiagram>component.BackgroundColor': setStr('component', 'componentBg'),
  'componentDiagram>component.LineColor':       setStr('component', 'componentBorder'),
  'componentDiagram>component.FontColor':       setStr('component', 'componentFontColor'),
  'componentDiagram>interface.BackgroundColor': setStr('component', 'interfaceBg'),
  'componentDiagram>interface.LineColor':       setStr('component', 'interfaceBorder'),
  'componentDiagram>database.BackgroundColor':  setStr('component', 'databaseBg'),
  'componentDiagram>database.LineColor':        setStr('component', 'databaseBorder'),
  'componentDiagram>cloud.BackgroundColor':     setStr('component', 'cloudBg'),
  'componentDiagram>cloud.LineColor':           setStr('component', 'cloudBorder'),
  'componentDiagram>node.BackgroundColor':      setStr('component', 'nodeBg'),
  'componentDiagram>node.LineColor':            setStr('component', 'nodeBorder'),

  'stateDiagram>state.BackgroundColor': setStr('state', 'stateBg'),
  'stateDiagram>state.LineColor':       setStr('state', 'stateBorder'),
  'stateDiagram>state.FontColor':       setStr('state', 'stateFontColor'),
  'stateDiagram>arrow.LineColor':       setStr('state', 'arrowColor'),

  'useCaseDiagram>actor.BackgroundColor':   setStr('usecase', 'actorBg'),
  'useCaseDiagram>actor.LineColor':         setStr('usecase', 'actorBorder'),
  'useCaseDiagram>usecase.BackgroundColor': setStr('usecase', 'usecaseBg'),
  'useCaseDiagram>usecase.LineColor':       setStr('usecase', 'usecaseBorder'),
  'useCaseDiagram>usecase.FontColor':       setStr('usecase', 'usecaseFontColor'),
  'useCaseDiagram>arrow.LineColor':         setStr('usecase', 'arrowColor'),

  'note.BackgroundColor': setStr('notes', 'bg'),
  'note.LineColor':       setStr('notes', 'border'),
  'note.FontColor':       setStr('notes', 'fontColor'),
  'note.FontSize':        setNum('notes', 'fontSize'),
};

/** Selectors whose contents are entirely derived from other fields by the
 *  emitter. We accept anything inside without flagging — they would re-emit
 *  identically from props anyway. */
const DERIVED_SELECTORS = new Set(['ganttDiagram']);

function deepCloneProps(p: StyleProperties): StyleProperties {
  return JSON.parse(JSON.stringify(p));
}

/** Parse a PlantUML source (which may contain a <style> block, skinparams,
 *  bare comments, anything) into a StyleModel. Never throws — anything not
 *  understood is preserved as preStyle/postStyle/unknownInside so the user's
 *  raw text survives a round-trip. */
export function parseStyleSource(source: string): StyleModel {
  const lines = source.split('\n');
  const props = deepCloneProps(DEFAULT_PROPERTIES);
  const unknownInside: UnknownLine[] = [];

  // Locate <style> / </style>. Use the first <style> and the first </style>
  // after it; anything outside is preserved verbatim.
  let openIdx = -1;
  let closeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (openIdx < 0 && /<\s*style\s*>/i.test(lines[i])) openIdx = i;
    else if (openIdx >= 0 && /<\s*\/\s*style\s*>/i.test(lines[i])) { closeIdx = i; break; }
  }

  if (openIdx < 0 || closeIdx < 0) {
    return {
      props,
      preStyle: source,
      postStyle: '',
      unknownInside: [],
      hadStyleBlock: false,
    };
  }

  const preStyle = lines.slice(0, openIdx).join('\n');
  const postStyle = lines.slice(closeIdx + 1).join('\n');
  const body = lines.slice(openIdx + 1, closeIdx);

  // Recursive-descent over the body. The grammar (best-effort, line-oriented):
  //   block      ::= selectorLine '{' INDENT (block | propLine | comment)* '}'
  //   selectorLine ::= ident                              (followed by '{')
  //   propLine     ::= ident value-text
  //   comment      ::= "'" anything
  // We don't care about indentation — only brace depth.
  const stack: string[] = [];   // current selector ancestors
  for (const raw of body) {
    const line = raw.trim();
    if (!line) continue;

    // Comment — preserve as unknown under current path.
    if (line.startsWith("'")) {
      unknownInside.push({ path: stack.join('>'), line });
      continue;
    }

    // Pure '}' — pop the stack.
    if (line === '}') {
      if (stack.length > 0) stack.pop();
      continue;
    }

    // 'selector {' — push a new scope.
    const openMatch = line.match(/^([A-Za-z][\w-]*)\s*\{\s*$/);
    if (openMatch) {
      stack.push(openMatch[1]);
      continue;
    }

    // 'selector { Prop Val }' on a single line — treat as a one-shot block.
    const oneLineMatch = line.match(/^([A-Za-z][\w-]*)\s*\{\s*(.+?)\s*\}\s*$/);
    if (oneLineMatch) {
      stack.push(oneLineMatch[1]);
      handlePropOrUnknown(oneLineMatch[2], stack, props, unknownInside);
      stack.pop();
      continue;
    }

    // 'Property Value' — handle in the current scope.
    handlePropOrUnknown(line, stack, props, unknownInside);
  }

  return { props, preStyle, postStyle, unknownInside, hadStyleBlock: true };
}

function handlePropOrUnknown(
  line: string,
  stack: string[],
  props: StyleProperties,
  unknownInside: UnknownLine[],
): void {
  const path = stack.join('>');
  // Skip the entire ganttDiagram subtree silently — it's derived on emit.
  if (stack.includes('ganttDiagram') && DERIVED_SELECTORS.has('ganttDiagram')) return;

  const propMatch = line.match(/^([A-Za-z][\w-]*)\s+(.+?)\s*$/);
  if (!propMatch) {
    unknownInside.push({ path, line });
    return;
  }
  const [, prop, value] = propMatch;
  const key = `${path}.${prop}`;
  const setter = PROP_MAP[key];
  if (setter && setter(props, value)) return;
  unknownInside.push({ path, line });
}

/** Emit a StyleModel back to a PlantUML source string. Preserves preStyle /
 *  postStyle / unknownInside verbatim where possible. */
export function emitStyleSource(model: StyleModel): string {
  const styleBlock = generateStyleBlock(model.props);
  const withUnknowns = model.unknownInside.length === 0
    ? styleBlock
    : injectUnknownLines(styleBlock, model.unknownInside);

  if (!model.hadStyleBlock && !model.preStyle && !model.postStyle) {
    return withUnknowns;
  }
  const parts: string[] = [];
  if (model.preStyle) parts.push(model.preStyle);
  parts.push(withUnknowns);
  if (model.postStyle) parts.push(model.postStyle);
  return parts.join('\n');
}

/** Append each unknown line into the same selector block it came from. Lines
 *  with an empty path land just before </style>. Lines whose original
 *  selector no longer exists in the emitted block (unlikely — emitter is
 *  static) also land at the root. */
function injectUnknownLines(styleBlock: string, unknowns: UnknownLine[]): string {
  const lines = styleBlock.split('\n');
  // Group unknowns by path.
  const byPath = new Map<string, string[]>();
  for (const u of unknowns) {
    const arr = byPath.get(u.path) ?? [];
    arr.push(u.line);
    byPath.set(u.path, arr);
  }

  // Walk the emitted block tracking selector stack. For each closing '}'
  // at the end of a scope that matches a path we have unknowns for, splice
  // those lines in just before the '}'.
  const stack: string[] = [];
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw;
    const trimmed = line.trim();
    if (trimmed === '}') {
      const path = stack.join('>');
      const pending = byPath.get(path);
      if (pending) {
        const indent = '  '.repeat(stack.length + 1);
        for (const p of pending) out.push(indent + p);
        byPath.delete(path);
      }
      if (stack.length > 0) stack.pop();
      out.push(line);
      continue;
    }
    const openMatch = trimmed.match(/^([A-Za-z][\w-]*)\s*\{\s*$/);
    if (openMatch) {
      stack.push(openMatch[1]);
      out.push(line);
      continue;
    }
    // </style> closer — drop in any leftover top-level unknowns first.
    if (/<\s*\/\s*style\s*>/i.test(trimmed)) {
      const pending = byPath.get('');
      if (pending) {
        for (const p of pending) out.push('  ' + p);
        byPath.delete('');
      }
      out.push(line);
      continue;
    }
    out.push(line);
  }

  // Any unknown lines whose path wasn't emitted at all — append before close.
  const leftover: string[] = [];
  for (const [path, arr] of byPath) {
    for (const l of arr) leftover.push(`  ' [${path || 'root'}] ${l}`);
  }
  if (leftover.length === 0) return out.join('\n');
  const closeIdx = out.findIndex(l => /<\s*\/\s*style\s*>/i.test(l));
  if (closeIdx < 0) return out.concat(leftover).join('\n');
  out.splice(closeIdx, 0, ...leftover);
  return out.join('\n');
}

/** Make a fresh StyleModel from raw text. Equivalent to
 *  `parseStyleSource(source)` but exported as the canonical constructor. */
export function styleModelFromSource(source: string): StyleModel {
  return parseStyleSource(source);
}

/** Default model — empty preStyle / postStyle, no unknowns, default props. */
export function defaultStyleModel(): StyleModel {
  return {
    props: deepCloneProps(DEFAULT_PROPERTIES),
    preStyle: '',
    postStyle: '',
    unknownInside: [],
    hadStyleBlock: true,
  };
}

export function parseSkinparams(source: string): Partial<StyleProperties> {
  const result: Partial<StyleProperties> = {};
  const get = (key: string): string | undefined => {
    const m = source.match(new RegExp(`skinparam\\s+${key}\\s+([^\\n]+)`, 'i'));
    return m?.[1]?.trim().replace(/^"(.*)"$/, '$1');
  };
  const bg = get('backgroundColor');
  if (bg) result.global = { ...DEFAULT_PROPERTIES.global, backgroundColor: bg };
  return result;
}

export const PREVIEW_TEMPLATES: Record<string, { label: string; source: string }> = {
  sequence: {
    label: 'Sequence',
    source: `@startuml
participant Client
participant "API Server" as api
participant Database

Client -> api: POST /login
activate api
api -> Database: SELECT user WHERE email=?
Database --> api: user row
api --> Client: 200 OK { token }
deactivate api

Client -> api: GET /data
activate api
api --> Client: 200 OK { items }
deactivate api
@enduml`,
  },
  classdiagram: {
    label: 'Class',
    source: `@startuml
abstract class Animal {
  +name: String
  +age: int
  +{abstract} speak(): void
}

class Dog extends Animal {
  +breed: String
  +fetch(): void
  +speak(): void
}

interface Serializable {
  +serialize(): String
}

class Cat extends Animal implements Serializable {
  -indoor: boolean
  +purr(): void
  +speak(): void
  +serialize(): String
}

Animal <|-- Dog
Animal <|-- Cat
Cat ..|> Serializable
@enduml`,
  },
  component: {
    label: 'Component',
    source: `@startuml
package "Frontend" {
  [React App] as ui
  [API Client] as apiclient
}

package "Backend" {
  [FastAPI] as api
  database "SQLite" as db
  [Renderer] as renderer
}

cloud "PlantUML" as plantuml

[Browser] --> ui
ui --> apiclient
apiclient --> api : HTTP
api --> db
api --> renderer
renderer --> plantuml
@enduml`,
  },
  activity: {
    label: 'Activity',
    source: `@startuml
start
:User submits diagram;

if (Source valid?) then (yes)
  :Send to renderer;
  if (Render OK?) then (yes)
    :Return SVG;
    :Display in preview;
  else (error)
    :Show error with line number;
  endif
else (no)
  :Show validation error;
endif

stop
@enduml`,
  },
  state: {
    label: 'State',
    source: `@startuml
[*] --> Idle
Idle --> Loading : fetch()
Loading --> Ready : success
Loading --> Error : failure
Ready --> Idle : reset()
Error --> Idle : retry()
Ready --> [*]
@enduml`,
  },
  usecase: {
    label: 'Use Case',
    source: `@startuml
left to right direction
actor User
actor Admin

rectangle PlantPad {
  User --> (Create diagram)
  User --> (Edit diagram)
  User --> (Export diagram)
  User --> (Apply style)
  Admin --> (Invite user)
  Admin --> (Manage styles)
  (Apply style) .> (Load from server) : extends
}
@enduml`,
  },
};
