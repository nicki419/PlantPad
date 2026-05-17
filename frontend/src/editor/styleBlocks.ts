// Built-in style library. Every preset is expressed as a Palette and rendered
// to a PlantUML `<style>...</style>` block via cssBlock(). No `skinparam` —
// skinparam is deprecated upstream (PlantUML now stamps a yellow warning on
// the export for the worst offender, `skinparam padding`).
//
// Adding a preset: copy an existing one, give it an id + name + category, and
// override only the palette fields you care about. Everything else falls back
// to sensible defaults derived from `bg / text / arrow / border`.

export type StyleCategory = 'serious' | 'stylish' | 'fun' | 'dark' | 'paper' | 'advanced';
export type StylePresetId = string;

export interface StylePreset {
  id: StylePresetId;
  name: string;
  description: string;
  category?: StyleCategory;
  /** The actual PlantUML `<style>` block. For built-in presets this is
   *  generated from `palette` at module load; for user-authored / imported
   *  styles it's just raw text. */
  block: string;
  /** Optional structured palette — present only on built-in presets that
   *  were defined with cssBlock(). User-created presets supply raw `block`. */
  palette?: Palette;
}

export const STYLE_BLOCK_START = "' PlantPad Style: START";
export const STYLE_BLOCK_END = "' PlantPad Style: END";

export const CATEGORY_LABELS: Record<StyleCategory, string> = {
  serious: 'Serious',
  stylish: 'Stylish',
  fun: 'Fun',
  dark: 'Dark',
  paper: 'Paper',
  advanced: 'Advanced',
};

// ──────────────────────────────────────────────────────────────────────────
// Palette + cssBlock
// ──────────────────────────────────────────────────────────────────────────

/** Compact, mostly-optional palette. Only the four core colors are required;
 *  per-element overrides fill in where the defaults aren't right. */
export interface Palette {
  // Core
  bg: string;
  text: string;
  arrow: string;
  border: string;
  // Typography
  font?: string;
  fontSize?: number;
  roundCorner?: number;
  shadowing?: boolean;
  arrowThickness?: number;
  arrowFontColor?: string;
  titleFontColor?: string;
  // Class diagram
  classBg?: string;
  classBorder?: string;
  classHeaderBg?: string;
  classFontColor?: string;
  classAttributeFontColor?: string;
  interfaceBg?: string;
  interfaceBorder?: string;
  abstractBg?: string;
  abstractBorder?: string;
  enumBg?: string;
  enumBorder?: string;
  classArrow?: string;
  classArrowFontColor?: string;
  packageBg?: string;
  packageBorder?: string;
  // Component
  componentBg?: string;
  componentBorder?: string;
  componentFontColor?: string;
  componentInterfaceBg?: string;
  componentInterfaceBorder?: string;
  databaseBg?: string;
  databaseBorder?: string;
  cloudBg?: string;
  cloudBorder?: string;
  nodeBg?: string;
  nodeBorder?: string;
  queueBg?: string;
  queueBorder?: string;
  // Sequence
  sequenceParticipantBg?: string;
  sequenceParticipantBorder?: string;
  sequenceParticipantFontColor?: string;
  sequenceActorBg?: string;
  sequenceActorBorder?: string;
  sequenceActorFontColor?: string;
  sequenceArrow?: string;
  sequenceArrowFontColor?: string;
  sequenceLifelineBorder?: string;
  sequenceLifelineBg?: string;
  sequenceGroupBg?: string;
  sequenceGroupBorder?: string;
  sequenceGroupHeaderFontColor?: string;
  sequenceDividerBg?: string;
  sequenceDividerBorder?: string;
  sequenceBoxBg?: string;
  sequenceBoxBorder?: string;
  // Activity
  activityBg?: string;
  activityBorder?: string;
  activityFontColor?: string;
  activityDiamondBg?: string;
  activityDiamondBorder?: string;
  activityDiamondFontColor?: string;
  activityArrow?: string;
  activityArrowFontColor?: string;
  activityStart?: string;
  activityEnd?: string;
  activityBar?: string;
  // State
  stateBg?: string;
  stateBorder?: string;
  stateFontColor?: string;
  stateArrow?: string;
  // Use case
  usecaseActorBg?: string;
  usecaseActorBorder?: string;
  usecaseBg?: string;
  usecaseBorder?: string;
  usecaseFontColor?: string;
  usecaseArrow?: string;
  // Note
  noteBg?: string;
  noteBorder?: string;
  noteFontColor?: string;
  noteFontSize?: number;
  // Gantt
  ganttTaskBg?: string;
  ganttTaskBorder?: string;
  ganttTaskFontColor?: string;
  ganttMilestoneBg?: string;
  ganttMilestoneBorder?: string;
  ganttArrow?: string;
  ganttSeparatorBg?: string;
  ganttSeparatorBorder?: string;
}

/** Convert a Palette into a PlantUML `<style>` block. Defaults derived from
 *  the core 4 colors so palettes can stay tiny. */
export function cssBlock(p: Palette): string {
  const out: string[] = [];
  const get = <K extends keyof Palette>(k: K, fallback: Palette[K]): NonNullable<Palette[K]> =>
    ((p[k] ?? fallback) as NonNullable<Palette[K]>);

  out.push('<style>');

  // root — global defaults
  out.push('  root {');
  out.push(`    BackgroundColor ${p.bg}`);
  if (p.font) out.push(`    FontName ${p.font}`);
  if (p.fontSize !== undefined) out.push(`    FontSize ${p.fontSize}`);
  out.push(`    FontColor ${p.text}`);
  out.push(`    LineColor ${p.border}`);
  out.push(`    LineThickness ${p.arrowThickness ?? 1.2}`);
  if (p.roundCorner !== undefined) out.push(`    RoundCorner ${p.roundCorner}`);
  out.push(`    Padding 4`);
  out.push(`    Shadowing ${p.shadowing ? '2.0' : '0.0'}`);
  out.push('  }');

  // title
  if (p.titleFontColor) {
    out.push('  title {');
    out.push(`    FontColor ${p.titleFontColor}`);
    out.push('    FontStyle bold');
    out.push('  }');
  }

  // global arrow
  out.push('  arrow {');
  out.push(`    LineColor ${p.arrow}`);
  out.push(`    FontColor ${get('arrowFontColor', p.text)}`);
  out.push('  }');

  // ── sequenceDiagram
  out.push('  sequenceDiagram {');
  out.push('    participant {');
  out.push(`      BackgroundColor ${get('sequenceParticipantBg', p.bg)}`);
  out.push(`      LineColor ${get('sequenceParticipantBorder', p.border)}`);
  out.push(`      FontColor ${get('sequenceParticipantFontColor', p.text)}`);
  out.push('    }');
  out.push('    actor {');
  out.push(`      BackgroundColor ${get('sequenceActorBg', get('sequenceParticipantBg', p.bg))}`);
  out.push(`      LineColor ${get('sequenceActorBorder', get('sequenceParticipantBorder', p.border))}`);
  out.push(`      FontColor ${get('sequenceActorFontColor', p.text)}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('sequenceArrow', p.arrow)}`);
  out.push(`      FontColor ${get('sequenceArrowFontColor', p.text)}`);
  out.push('    }');
  out.push('    lifeLine {');
  out.push(`      LineColor ${get('sequenceLifelineBorder', p.border)}`);
  if (p.sequenceLifelineBg) out.push(`      BackgroundColor ${p.sequenceLifelineBg}`);
  out.push('    }');
  out.push('    group {');
  out.push(`      BackgroundColor ${get('sequenceGroupBg', p.bg)}`);
  out.push(`      LineColor ${get('sequenceGroupBorder', p.border)}`);
  out.push(`      FontColor ${get('sequenceGroupHeaderFontColor', p.text)}`);
  out.push('    }');
  out.push('    divider {');
  out.push(`      BackgroundColor ${get('sequenceDividerBg', p.bg)}`);
  out.push(`      LineColor ${get('sequenceDividerBorder', p.border)}`);
  out.push('    }');
  out.push('    box {');
  out.push(`      BackgroundColor ${get('sequenceBoxBg', p.bg)}`);
  out.push(`      LineColor ${get('sequenceBoxBorder', p.border)}`);
  out.push('    }');
  out.push('  }');

  // ── classDiagram
  out.push('  classDiagram {');
  out.push('    class {');
  out.push(`      BackgroundColor ${get('classBg', p.bg)}`);
  out.push(`      LineColor ${get('classBorder', p.border)}`);
  out.push(`      FontColor ${get('classFontColor', p.text)}`);
  out.push('      header {');
  out.push(`        BackgroundColor ${get('classHeaderBg', p.bg)}`);
  out.push('      }');
  out.push('      attribute {');
  out.push(`        FontColor ${get('classAttributeFontColor', p.text)}`);
  out.push('      }');
  out.push('    }');
  out.push('    interface {');
  out.push(`      BackgroundColor ${get('interfaceBg', get('classBg', p.bg))}`);
  out.push(`      LineColor ${get('interfaceBorder', get('classBorder', p.border))}`);
  out.push('    }');
  out.push('    abstract {');
  out.push(`      BackgroundColor ${get('abstractBg', get('classBg', p.bg))}`);
  out.push(`      LineColor ${get('abstractBorder', get('classBorder', p.border))}`);
  out.push('    }');
  out.push('    enum {');
  out.push(`      BackgroundColor ${get('enumBg', get('classBg', p.bg))}`);
  out.push(`      LineColor ${get('enumBorder', get('classBorder', p.border))}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('classArrow', p.arrow)}`);
  out.push(`      FontColor ${get('classArrowFontColor', p.text)}`);
  out.push('    }');
  out.push('    package {');
  out.push(`      BackgroundColor ${get('packageBg', p.bg)}`);
  out.push(`      LineColor ${get('packageBorder', p.border)}`);
  out.push('    }');
  out.push('  }');

  // ── activityDiagram
  out.push('  activityDiagram {');
  out.push('    activity {');
  out.push(`      BackgroundColor ${get('activityBg', p.bg)}`);
  out.push(`      LineColor ${get('activityBorder', p.border)}`);
  out.push(`      FontColor ${get('activityFontColor', p.text)}`);
  out.push('    }');
  out.push('    diamond {');
  out.push(`      BackgroundColor ${get('activityDiamondBg', p.bg)}`);
  out.push(`      LineColor ${get('activityDiamondBorder', p.border)}`);
  out.push(`      FontColor ${get('activityDiamondFontColor', p.text)}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('activityArrow', p.arrow)}`);
  out.push(`      FontColor ${get('activityArrowFontColor', p.text)}`);
  out.push('    }');
  out.push('    circle {');
  out.push(`      BackgroundColor ${get('activityStart', p.text)}`);
  out.push('    }');
  out.push('  }');

  // ── componentDiagram
  out.push('  componentDiagram {');
  out.push('    component {');
  out.push(`      BackgroundColor ${get('componentBg', p.bg)}`);
  out.push(`      LineColor ${get('componentBorder', p.border)}`);
  out.push(`      FontColor ${get('componentFontColor', p.text)}`);
  out.push('    }');
  out.push('    interface {');
  out.push(`      BackgroundColor ${get('componentInterfaceBg', get('componentBg', p.bg))}`);
  out.push(`      LineColor ${get('componentInterfaceBorder', get('componentBorder', p.border))}`);
  out.push('    }');
  out.push('    database {');
  out.push(`      BackgroundColor ${get('databaseBg', p.bg)}`);
  out.push(`      LineColor ${get('databaseBorder', p.border)}`);
  out.push('    }');
  out.push('    cloud {');
  out.push(`      BackgroundColor ${get('cloudBg', p.bg)}`);
  out.push(`      LineColor ${get('cloudBorder', p.border)}`);
  out.push('    }');
  out.push('    node {');
  out.push(`      BackgroundColor ${get('nodeBg', p.bg)}`);
  out.push(`      LineColor ${get('nodeBorder', p.border)}`);
  out.push('    }');
  out.push('    queue {');
  out.push(`      BackgroundColor ${get('queueBg', p.bg)}`);
  out.push(`      LineColor ${get('queueBorder', p.border)}`);
  out.push('    }');
  out.push('  }');

  // ── stateDiagram
  out.push('  stateDiagram {');
  out.push('    state {');
  out.push(`      BackgroundColor ${get('stateBg', p.bg)}`);
  out.push(`      LineColor ${get('stateBorder', p.border)}`);
  out.push(`      FontColor ${get('stateFontColor', p.text)}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('stateArrow', p.arrow)}`);
  out.push('    }');
  out.push('  }');

  // ── useCaseDiagram
  out.push('  useCaseDiagram {');
  out.push('    actor {');
  out.push(`      BackgroundColor ${get('usecaseActorBg', p.bg)}`);
  out.push(`      LineColor ${get('usecaseActorBorder', p.border)}`);
  out.push('    }');
  out.push('    usecase {');
  out.push(`      BackgroundColor ${get('usecaseBg', p.bg)}`);
  out.push(`      LineColor ${get('usecaseBorder', p.border)}`);
  out.push(`      FontColor ${get('usecaseFontColor', p.text)}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('usecaseArrow', p.arrow)}`);
  out.push('    }');
  out.push('  }');

  // ── note (applies in any diagram type)
  out.push('  note {');
  out.push(`    BackgroundColor ${get('noteBg', p.bg)}`);
  out.push(`    LineColor ${get('noteBorder', p.border)}`);
  out.push(`    FontColor ${get('noteFontColor', p.text)}`);
  if (p.noteFontSize !== undefined) out.push(`    FontSize ${p.noteFontSize}`);
  out.push('  }');

  // ── ganttDiagram — task bars, milestones, arrows, separators, notes.
  // Defaults derive from the global palette so gantts pick up the theme too.
  out.push('  ganttDiagram {');
  out.push(`    BackgroundColor ${p.bg}`);
  out.push(`    FontColor ${p.text}`);
  out.push('    task {');
  out.push(`      BackgroundColor ${get('ganttTaskBg', get('classBg', p.bg))}`);
  out.push(`      LineColor ${get('ganttTaskBorder', get('classBorder', p.border))}`);
  out.push(`      FontColor ${get('ganttTaskFontColor', p.text)}`);
  out.push('    }');
  out.push('    milestone {');
  out.push(`      BackgroundColor ${get('ganttMilestoneBg', p.arrow)}`);
  out.push(`      LineColor ${get('ganttMilestoneBorder', p.arrow)}`);
  out.push('    }');
  out.push('    arrow {');
  out.push(`      LineColor ${get('ganttArrow', p.arrow)}`);
  out.push('    }');
  out.push('    separator {');
  out.push(`      BackgroundColor ${get('ganttSeparatorBg', p.bg)}`);
  out.push(`      LineColor ${get('ganttSeparatorBorder', p.border)}`);
  out.push('    }');
  out.push('    note {');
  out.push(`      BackgroundColor ${get('noteBg', p.bg)}`);
  out.push(`      LineColor ${get('noteBorder', p.border)}`);
  out.push(`      FontColor ${get('noteFontColor', p.text)}`);
  out.push('    }');
  out.push('  }');

  out.push('</style>');
  return out.join('\n');
}

// ──────────────────────────────────────────────────────────────────────────
// Built-in presets
// ──────────────────────────────────────────────────────────────────────────

const PALETTES: (Omit<StylePreset, 'block' | 'palette'> & { palette: Palette })[] = [
  // ── Serious
  {
    id: 'minimalLight',
    name: 'Minimal Light',
    description: 'Clean white diagrams with subtle borders that export well.',
    category: 'serious',
    palette: {
      font: 'IBM Plex Sans', fontSize: 13, roundCorner: 6, shadowing: false,
      bg: '#FFFFFF', text: '#1F2937', arrow: '#64748B', border: '#CBD5E1',
      sequenceArrow: '#64748B',
    },
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    description: 'Engineering blueprint look for architecture diagrams and system maps.',
    category: 'serious',
    palette: {
      font: 'IBM Plex Sans', shadowing: false,
      bg: '#F4F9FF', text: '#0F2A43', arrow: '#2563EB', border: '#2B6CB0',
      classBg: '#EAF4FF', componentBg: '#EAF4FF',
      nodeBg: '#DBEAFE', nodeBorder: '#1D4ED8',
      packageBg: '#EFF6FF', packageBorder: '#60A5FA',
      sequenceParticipantBg: '#EAF4FF',
    },
  },
  {
    id: 'corporate',
    name: 'Corporate',
    description: 'Conservative grayscale for handoffs, audits, and compliance docs.',
    category: 'serious',
    palette: {
      font: 'Helvetica', fontSize: 12, shadowing: false,
      bg: '#FFFFFF', text: '#111111', arrow: '#555555', border: '#888888',
      classBg: '#F5F5F5', classBorder: '#444444',
      componentBg: '#F5F5F5', componentBorder: '#444444',
      sequenceParticipantBg: '#ECECEC', sequenceParticipantBorder: '#444444',
    },
  },

  // ── Stylish
  {
    id: 'modernSaas',
    name: 'Modern SaaS',
    description: 'Polished product palette with soft surfaces and violet accents.',
    category: 'stylish',
    palette: {
      font: 'Inter', roundCorner: 12, shadowing: false,
      bg: '#F8FAFC', text: '#1E293B', arrow: '#7C3AED', border: '#DDD6FE',
      classBg: '#FFFFFF', componentBg: '#FFFFFF', componentBorder: '#A78BFA',
      nodeBg: '#F1F5F9', nodeBorder: '#818CF8',
      packageBg: '#FFFFFF', packageBorder: '#CBD5E1',
      sequenceParticipantBg: '#F5F3FF', sequenceParticipantBorder: '#A78BFA',
    },
  },
  {
    id: 'sunsetGradient',
    name: 'Sunset',
    description: 'Warm coral and amber palette with a soft glow.',
    category: 'stylish',
    palette: {
      font: 'Inter', roundCorner: 14, shadowing: true,
      bg: '#FFF7ED', text: '#7C2D12', arrow: '#EA580C', border: '#FB923C',
      classBg: '#FFEDD5', classBorder: '#F97316',
      componentBg: '#FFEDD5', componentBorder: '#F97316',
      sequenceParticipantBg: '#FFEDD5', sequenceParticipantBorder: '#F97316',
    },
  },
  {
    id: 'oceanMist',
    name: 'Ocean Mist',
    description: 'Cool teal palette for calm, breathable diagrams.',
    category: 'stylish',
    palette: {
      font: 'Inter', roundCorner: 10, shadowing: false,
      bg: '#ECFEFF', text: '#134E4A', arrow: '#0D9488', border: '#5EEAD4',
      classBg: '#FFFFFF', classBorder: '#14B8A6',
      componentBg: '#F0FDFA', componentBorder: '#14B8A6',
      sequenceParticipantBg: '#CCFBF1', sequenceParticipantBorder: '#14B8A6',
    },
  },

  // ── Fun
  {
    id: 'candy',
    name: 'Candy Pop',
    description: 'Playful pastel set perfect for workshops and casual presentations.',
    category: 'fun',
    palette: {
      font: 'Comic Sans MS', fontSize: 13, roundCorner: 16, shadowing: true,
      bg: '#FDF4FF', text: '#6B21A8', arrow: '#D946EF', border: '#F0ABFC',
      classBg: '#FAE8FF', classBorder: '#C026D3',
      componentBg: '#FAE8FF', componentBorder: '#D946EF',
      noteBg: '#FEF3C7', noteBorder: '#F59E0B',
      sequenceParticipantBg: '#FAE8FF', sequenceParticipantBorder: '#C026D3',
      activityBg: '#FCE7F3', activityBorder: '#DB2777',
    },
  },
  {
    id: 'sticky',
    name: 'Sticky Notes',
    description: 'Yellow legal-pad feel with bouncy borders.',
    category: 'fun',
    palette: {
      font: 'Comic Sans MS', roundCorner: 4, shadowing: true,
      bg: '#FFFBEB', text: '#422006', arrow: '#92400E', border: '#D97706',
      classBg: '#FEF3C7', componentBg: '#FEF3C7',
      noteBg: '#FDE68A', noteBorder: '#B45309',
      sequenceParticipantBg: '#FEF3C7',
    },
  },

  // ── Dark
  {
    id: 'darkTechnical',
    name: 'Dark Technical',
    description: 'Dark canvas with cyan technical accents for infra and flow diagrams.',
    category: 'dark',
    palette: {
      font: 'IBM Plex Sans', shadowing: false,
      bg: '#0B1120', text: '#E5EDF7', arrow: '#38BDF8', border: '#334155',
      arrowFontColor: '#E5EDF7', titleFontColor: '#E5EDF7',
      classBg: '#111827', classBorder: '#38BDF8',
      classHeaderBg: '#1E293B', classFontColor: '#E5EDF7',
      classAttributeFontColor: '#CBD5E1',
      componentBg: '#111827', componentBorder: '#38BDF8',
      componentFontColor: '#E5EDF7',
      nodeBg: '#111827', nodeBorder: '#60A5FA',
      databaseBg: '#182235', databaseBorder: '#A78BFA',
      cloudBg: '#1E293B', cloudBorder: '#38BDF8',
      packageBg: '#0F172A', packageBorder: '#475569',
      interfaceBg: '#064E3B', interfaceBorder: '#34D399',
      noteBg: '#1E293B', noteBorder: '#FBBF24', noteFontColor: '#FEF3C7',
      sequenceParticipantBg: '#111827', sequenceParticipantBorder: '#38BDF8',
      sequenceParticipantFontColor: '#E5EDF7',
      sequenceActorBg: '#1E293B', sequenceActorBorder: '#38BDF8',
      sequenceActorFontColor: '#E5EDF7',
      sequenceLifelineBorder: '#475569',
      sequenceGroupBg: '#1E293B', sequenceGroupBorder: '#475569',
      sequenceGroupHeaderFontColor: '#E5EDF7',
      sequenceDividerBg: '#1E293B', sequenceDividerBorder: '#475569',
      sequenceBoxBg: '#0F172A', sequenceBoxBorder: '#475569',
      sequenceArrowFontColor: '#E5EDF7',
      activityBg: '#1E293B', activityBorder: '#38BDF8',
      activityFontColor: '#E5EDF7',
      activityDiamondBg: '#1E293B', activityDiamondBorder: '#FBBF24',
      activityDiamondFontColor: '#E5EDF7',
      activityArrow: '#38BDF8', activityStart: '#22C55E', activityEnd: '#EF4444',
      activityBar: '#475569',
      stateBg: '#1E293B', stateBorder: '#38BDF8', stateFontColor: '#E5EDF7',
      usecaseBg: '#1E293B', usecaseBorder: '#38BDF8',
      usecaseFontColor: '#E5EDF7', usecaseArrow: '#38BDF8',
      usecaseActorBg: '#1E293B', usecaseActorBorder: '#38BDF8',
    },
  },
  {
    id: 'midnightNeon',
    name: 'Midnight Neon',
    description: 'Deep navy with hot-pink and electric-cyan highlights.',
    category: 'dark',
    palette: {
      font: 'JetBrains Mono', shadowing: false,
      bg: '#050816', text: '#F5F3FF', arrow: '#F472B6', border: '#1E1B4B',
      arrowFontColor: '#F5F3FF',
      classBg: '#0F172A', classBorder: '#F472B6', classHeaderBg: '#1E1B4B',
      componentBg: '#0F172A', componentBorder: '#22D3EE',
      nodeBg: '#0F172A', nodeBorder: '#C084FC',
      packageBg: '#0B0F2A', packageBorder: '#4338CA',
      sequenceParticipantBg: '#0F172A', sequenceParticipantBorder: '#22D3EE',
      sequenceParticipantFontColor: '#F5F3FF',
      sequenceLifelineBorder: '#4338CA',
      sequenceArrowFontColor: '#F5F3FF',
      noteBg: '#1E1B4B', noteBorder: '#C084FC', noteFontColor: '#F5F3FF',
    },
  },
  {
    id: 'matrixGreen',
    name: 'Matrix Green',
    description: 'Black background, monochrome phosphor green. Mono-font hacker vibe.',
    category: 'dark',
    palette: {
      font: 'Courier New', shadowing: false,
      bg: '#000000', text: '#22FF55', arrow: '#22FF55', border: '#22FF55',
      classBg: '#001500', classHeaderBg: '#002A00', classFontColor: '#22FF55',
      componentBg: '#001500', componentFontColor: '#22FF55',
      sequenceParticipantBg: '#001500',
      sequenceParticipantFontColor: '#22FF55',
      sequenceLifelineBorder: '#1A8033',
    },
  },

  // ── Paper
  {
    id: 'paperDocs',
    name: 'Paper Docs',
    description: 'Warm cream paper feel for README/PDF/handoff docs.',
    category: 'paper',
    palette: {
      font: 'Georgia', shadowing: false,
      bg: '#FFF8E7', text: '#2B2720', arrow: '#776845', border: '#B89E52',
      classBg: '#FFFDF4', componentBg: '#FFFDF4',
      noteBg: '#FFF3C4', noteBorder: '#D6A700',
      sequenceParticipantBg: '#FFFDF4',
    },
  },
  {
    id: 'parchment',
    name: 'Parchment',
    description: 'Antique paper with deep brown ink — great for narrative diagrams.',
    category: 'paper',
    palette: {
      font: 'Garamond', roundCorner: 4, shadowing: true,
      bg: '#F1E4C9', text: '#3B2A18', arrow: '#6B4A2B', border: '#8A6437',
      classBg: '#FBEFD2', componentBg: '#FBEFD2',
      noteBg: '#F6DEA7', noteBorder: '#8A6437',
      sequenceParticipantBg: '#FBEFD2',
    },
  },

  // ── Advanced
  {
    id: 'homelabInfra',
    name: 'Homelab Infra',
    description: 'Tokushiro homelab palette: Cloudflare, Docker, storage, agent services.',
    category: 'advanced',
    palette: {
      font: 'IBM Plex Sans', shadowing: false,
      bg: '#0F172A', text: '#E2E8F0', arrow: '#22D3EE', border: '#475569',
      cloudBg: '#1E3A8A', cloudBorder: '#60A5FA',
      nodeBg: '#172554', nodeBorder: '#38BDF8',
      componentBg: '#1E293B', componentBorder: '#2DD4BF',
      databaseBg: '#312E81', databaseBorder: '#A78BFA',
      queueBg: '#064E3B', queueBorder: '#34D399',
      sequenceParticipantBg: '#1E293B', sequenceParticipantBorder: '#2DD4BF',
      sequenceParticipantFontColor: '#E2E8F0',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'High-contrast neutral grays — diagrams that look at home in any deck.',
    category: 'advanced',
    palette: {
      font: 'IBM Plex Sans', roundCorner: 6, shadowing: false,
      bg: '#F7F7F8', text: '#18181B', arrow: '#27272A', border: '#71717A',
      arrowThickness: 1.5,
      classBg: '#FFFFFF', classBorder: '#52525B', classHeaderBg: '#E4E4E7',
      componentBg: '#FFFFFF', componentBorder: '#52525B',
      sequenceParticipantBg: '#FAFAFA', sequenceParticipantBorder: '#52525B',
      sequenceLifelineBorder: '#A1A1AA',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Earthy greens and deep browns for nature/sustainability themes.',
    category: 'advanced',
    palette: {
      font: 'Inter', shadowing: false,
      bg: '#F5F3EE', text: '#1F2937', arrow: '#166534', border: '#15803D',
      classBg: '#ECFCCB', componentBg: '#DCFCE7',
      nodeBg: '#BBF7D0', nodeBorder: '#16A34A',
      sequenceParticipantBg: '#DCFCE7',
    },
  },
];

export const STYLE_PRESETS: StylePreset[] = PALETTES.map(p => ({
  ...p,
  block: cssBlock(p.palette),
}));

export function applyStylePreset(source: string, preset: { block: string }): string {
  const styleBlock = `${STYLE_BLOCK_START}\n${preset.block.trim()}\n${STYLE_BLOCK_END}`;
  const pattern = new RegExp(`${escapeRegExp(STYLE_BLOCK_START)}[\\s\\S]*?${escapeRegExp(STYLE_BLOCK_END)}`);
  if (pattern.test(source)) return source.replace(pattern, styleBlock);
  const lines = source.split('\n');
  const startIndex = lines.findIndex(line => /^@start\w+/i.test(line.trim()));
  if (startIndex >= 0) {
    lines.splice(startIndex + 1, 0, styleBlock);
    return lines.join('\n');
  }
  return `${styleBlock}\n${source}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
