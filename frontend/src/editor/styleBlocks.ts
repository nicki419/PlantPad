export type StyleCategory = 'serious' | 'stylish' | 'fun' | 'dark' | 'paper' | 'advanced';
export type StylePresetId = string;

export interface StylePreset {
  id: StylePresetId;
  name: string;
  description: string;
  category?: StyleCategory;
  block: string;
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

export const STYLE_PRESETS: StylePreset[] = [
  // ---------------- Serious ----------------
  {
    id: 'minimalLight',
    name: 'Minimal Light',
    description: 'Clean white diagrams with subtle borders that export well.',
    category: 'serious',
    block: `skinparam shadowing false
skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontSize 13
skinparam backgroundColor #FFFFFF
skinparam defaultFontColor #1F2937
skinparam ArrowColor #64748B
skinparam DefaultBorderColor #CBD5E1
skinparam roundcorner 6
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #CBD5E1
skinparam componentBackgroundColor #FFFFFF
skinparam componentBorderColor #CBD5E1
skinparam sequenceParticipantBackgroundColor #FFFFFF
skinparam sequenceParticipantBorderColor #CBD5E1
skinparam SequenceArrowColor #64748B`,
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    description: 'Engineering blueprint look for architecture diagrams and system maps.',
    category: 'serious',
    block: `skinparam shadowing false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #F4F9FF
skinparam defaultFontColor #0F2A43
skinparam ArrowColor #2563EB
skinparam DefaultBorderColor #2B6CB0
skinparam classBackgroundColor #EAF4FF
skinparam classBorderColor #2B6CB0
skinparam componentBackgroundColor #EAF4FF
skinparam componentBorderColor #2B6CB0
skinparam nodeBackgroundColor #DBEAFE
skinparam nodeBorderColor #1D4ED8
skinparam packageBackgroundColor #EFF6FF
skinparam packageBorderColor #60A5FA
skinparam SequenceArrowColor #2563EB
skinparam SequenceParticipantBackgroundColor #EAF4FF
skinparam SequenceParticipantBorderColor #2B6CB0`,
  },
  {
    id: 'corporate',
    name: 'Corporate',
    description: 'Conservative grayscale for handoffs, audits, and compliance docs.',
    category: 'serious',
    block: `skinparam shadowing false
skinparam defaultFontName "Helvetica"
skinparam defaultFontSize 12
skinparam backgroundColor #FFFFFF
skinparam defaultFontColor #111111
skinparam ArrowColor #555555
skinparam DefaultBorderColor #888888
skinparam classBackgroundColor #F5F5F5
skinparam classBorderColor #444444
skinparam componentBackgroundColor #F5F5F5
skinparam componentBorderColor #444444
skinparam SequenceArrowColor #555555
skinparam SequenceParticipantBackgroundColor #ECECEC
skinparam SequenceParticipantBorderColor #444444`,
  },

  // ---------------- Stylish ----------------
  {
    id: 'modernSaas',
    name: 'Modern SaaS',
    description: 'Polished product palette with soft surfaces and violet accents.',
    category: 'stylish',
    block: `skinparam shadowing false
skinparam roundcorner 12
skinparam defaultFontName "Inter"
skinparam backgroundColor #F8FAFC
skinparam defaultFontColor #1E293B
skinparam ArrowColor #7C3AED
skinparam DefaultBorderColor #DDD6FE
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #DDD6FE
skinparam componentBackgroundColor #FFFFFF
skinparam componentBorderColor #A78BFA
skinparam nodeBackgroundColor #F1F5F9
skinparam nodeBorderColor #818CF8
skinparam packageBackgroundColor #FFFFFF
skinparam packageBorderColor #CBD5E1
skinparam SequenceArrowColor #7C3AED
skinparam SequenceParticipantBackgroundColor #F5F3FF
skinparam SequenceParticipantBorderColor #A78BFA`,
  },
  {
    id: 'sunsetGradient',
    name: 'Sunset',
    description: 'Warm coral and amber palette with a soft glow.',
    category: 'stylish',
    block: `skinparam shadowing true
skinparam roundcorner 14
skinparam defaultFontName "Inter"
skinparam backgroundColor #FFF7ED
skinparam defaultFontColor #7C2D12
skinparam ArrowColor #EA580C
skinparam DefaultBorderColor #FB923C
skinparam classBackgroundColor #FFEDD5
skinparam classBorderColor #F97316
skinparam componentBackgroundColor #FFEDD5
skinparam componentBorderColor #F97316
skinparam SequenceArrowColor #EA580C
skinparam SequenceParticipantBackgroundColor #FFEDD5
skinparam SequenceParticipantBorderColor #F97316`,
  },
  {
    id: 'oceanMist',
    name: 'Ocean Mist',
    description: 'Cool teal palette for calm, breathable diagrams.',
    category: 'stylish',
    block: `skinparam shadowing false
skinparam roundcorner 10
skinparam defaultFontName "Inter"
skinparam backgroundColor #ECFEFF
skinparam defaultFontColor #134E4A
skinparam ArrowColor #0D9488
skinparam DefaultBorderColor #5EEAD4
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #14B8A6
skinparam componentBackgroundColor #F0FDFA
skinparam componentBorderColor #14B8A6
skinparam SequenceArrowColor #0D9488
skinparam SequenceParticipantBackgroundColor #CCFBF1
skinparam SequenceParticipantBorderColor #14B8A6`,
  },

  // ---------------- Fun ----------------
  {
    id: 'candy',
    name: 'Candy Pop',
    description: 'Playful pastel set perfect for workshops and casual presentations.',
    category: 'fun',
    block: `skinparam shadowing true
skinparam roundcorner 16
skinparam defaultFontName "Comic Sans MS"
skinparam defaultFontSize 13
skinparam backgroundColor #FDF4FF
skinparam defaultFontColor #6B21A8
skinparam ArrowColor #D946EF
skinparam DefaultBorderColor #F0ABFC
skinparam classBackgroundColor #FAE8FF
skinparam classBorderColor #C026D3
skinparam componentBackgroundColor #FAE8FF
skinparam componentBorderColor #D946EF
skinparam noteBackgroundColor #FEF3C7
skinparam noteBorderColor #F59E0B
skinparam SequenceArrowColor #D946EF
skinparam SequenceParticipantBackgroundColor #FAE8FF
skinparam SequenceParticipantBorderColor #C026D3
skinparam ActivityBackgroundColor #FCE7F3
skinparam ActivityBorderColor #DB2777`,
  },
  {
    id: 'sticky',
    name: 'Sticky Notes',
    description: 'Yellow legal-pad feel with bouncy borders.',
    category: 'fun',
    block: `skinparam shadowing true
skinparam roundcorner 4
skinparam defaultFontName "Comic Sans MS"
skinparam backgroundColor #FFFBEB
skinparam defaultFontColor #422006
skinparam ArrowColor #92400E
skinparam DefaultBorderColor #D97706
skinparam classBackgroundColor #FEF3C7
skinparam classBorderColor #D97706
skinparam componentBackgroundColor #FEF3C7
skinparam componentBorderColor #D97706
skinparam noteBackgroundColor #FDE68A
skinparam noteBorderColor #B45309
skinparam SequenceArrowColor #92400E
skinparam SequenceParticipantBackgroundColor #FEF3C7
skinparam SequenceParticipantBorderColor #D97706`,
  },

  // ---------------- Dark ----------------
  {
    id: 'darkTechnical',
    name: 'Dark Technical',
    description: 'Dark canvas with cyan technical accents for infra and flow diagrams.',
    category: 'dark',
    block: `skinparam shadowing false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #0B1120
skinparam defaultFontColor #E5EDF7
skinparam ArrowColor #38BDF8
skinparam ArrowFontColor #E5EDF7
skinparam TitleFontColor #E5EDF7
skinparam DefaultBorderColor #334155
skinparam DefaultFontColor #E5EDF7
skinparam classBackgroundColor #111827
skinparam classBorderColor #38BDF8
skinparam classHeaderBackgroundColor #1E293B
skinparam ClassFontColor #E5EDF7
skinparam ClassAttributeFontColor #CBD5E1
skinparam componentBackgroundColor #111827
skinparam componentBorderColor #38BDF8
skinparam ComponentFontColor #E5EDF7
skinparam nodeBackgroundColor #111827
skinparam nodeBorderColor #60A5FA
skinparam databaseBackgroundColor #182235
skinparam databaseBorderColor #A78BFA
skinparam cloudBackgroundColor #1E293B
skinparam cloudBorderColor #38BDF8
skinparam packageBackgroundColor #0F172A
skinparam packageBorderColor #475569
skinparam interfaceBackgroundColor #064E3B
skinparam interfaceBorderColor #34D399
skinparam noteBackgroundColor #1E293B
skinparam noteBorderColor #FBBF24
skinparam NoteFontColor #FEF3C7
skinparam SequenceArrowColor #38BDF8
skinparam SequenceArrowFontColor #E5EDF7
skinparam SequenceParticipantBackgroundColor #111827
skinparam SequenceParticipantBorderColor #38BDF8
skinparam SequenceParticipantFontColor #E5EDF7
skinparam SequenceActorBackgroundColor #1E293B
skinparam SequenceActorBorderColor #38BDF8
skinparam SequenceActorFontColor #E5EDF7
skinparam SequenceLifeLineBorderColor #475569
skinparam SequenceGroupBackgroundColor #1E293B
skinparam SequenceGroupBorderColor #475569
skinparam SequenceGroupHeaderFontColor #E5EDF7
skinparam SequenceDividerBackgroundColor #1E293B
skinparam SequenceDividerBorderColor #475569
skinparam SequenceBoxBackgroundColor #0F172A
skinparam SequenceBoxBorderColor #475569
skinparam ActivityBackgroundColor #1E293B
skinparam ActivityBorderColor #38BDF8
skinparam ActivityFontColor #E5EDF7
skinparam ActivityDiamondBackgroundColor #1E293B
skinparam ActivityDiamondBorderColor #FBBF24
skinparam ActivityDiamondFontColor #E5EDF7
skinparam ActivityArrowColor #38BDF8
skinparam ActivityStartColor #22C55E
skinparam ActivityEndColor #EF4444
skinparam ActivityBarColor #475569
skinparam StateBackgroundColor #1E293B
skinparam StateBorderColor #38BDF8
skinparam StateFontColor #E5EDF7
skinparam StateArrowColor #38BDF8
skinparam UsecaseBackgroundColor #1E293B
skinparam UsecaseBorderColor #38BDF8
skinparam UsecaseFontColor #E5EDF7
skinparam UsecaseActorBackgroundColor #1E293B
skinparam UsecaseActorBorderColor #38BDF8
skinparam UsecaseArrowColor #38BDF8`,
  },
  {
    id: 'midnightNeon',
    name: 'Midnight Neon',
    description: 'Deep navy with hot-pink and electric-cyan highlights.',
    category: 'dark',
    block: `skinparam shadowing false
skinparam defaultFontName "JetBrains Mono"
skinparam backgroundColor #050816
skinparam defaultFontColor #F5F3FF
skinparam ArrowColor #F472B6
skinparam ArrowFontColor #F5F3FF
skinparam DefaultBorderColor #1E1B4B
skinparam classBackgroundColor #0F172A
skinparam classBorderColor #F472B6
skinparam classHeaderBackgroundColor #1E1B4B
skinparam componentBackgroundColor #0F172A
skinparam componentBorderColor #22D3EE
skinparam nodeBackgroundColor #0F172A
skinparam nodeBorderColor #C084FC
skinparam packageBackgroundColor #0B0F2A
skinparam packageBorderColor #4338CA
skinparam SequenceArrowColor #F472B6
skinparam SequenceArrowFontColor #F5F3FF
skinparam SequenceParticipantBackgroundColor #0F172A
skinparam SequenceParticipantBorderColor #22D3EE
skinparam SequenceParticipantFontColor #F5F3FF
skinparam SequenceLifeLineBorderColor #4338CA
skinparam NoteBackgroundColor #1E1B4B
skinparam NoteBorderColor #C084FC
skinparam NoteFontColor #F5F3FF`,
  },
  {
    id: 'matrixGreen',
    name: 'Matrix Green',
    description: 'Black background, monochrome phosphor green. Mono-font hacker vibe.',
    category: 'dark',
    block: `skinparam shadowing false
skinparam defaultFontName "Courier New"
skinparam backgroundColor #000000
skinparam defaultFontColor #22FF55
skinparam ArrowColor #22FF55
skinparam DefaultBorderColor #22FF55
skinparam classBackgroundColor #001500
skinparam classBorderColor #22FF55
skinparam classHeaderBackgroundColor #002A00
skinparam componentBackgroundColor #001500
skinparam componentBorderColor #22FF55
skinparam SequenceArrowColor #22FF55
skinparam SequenceParticipantBackgroundColor #001500
skinparam SequenceParticipantBorderColor #22FF55
skinparam SequenceParticipantFontColor #22FF55
skinparam SequenceLifeLineBorderColor #1A8033
skinparam ClassFontColor #22FF55
skinparam ComponentFontColor #22FF55`,
  },

  // ---------------- Paper ----------------
  {
    id: 'paperDocs',
    name: 'Paper Docs',
    description: 'Warm cream paper feel for README/PDF/handoff docs.',
    category: 'paper',
    block: `skinparam shadowing false
skinparam defaultFontName "Georgia"
skinparam backgroundColor #FFF8E7
skinparam defaultFontColor #2B2720
skinparam ArrowColor #776845
skinparam DefaultBorderColor #B89E52
skinparam classBackgroundColor #FFFDF4
skinparam classBorderColor #B89E52
skinparam componentBackgroundColor #FFFDF4
skinparam componentBorderColor #B89E52
skinparam noteBackgroundColor #FFF3C4
skinparam noteBorderColor #D6A700
skinparam SequenceArrowColor #776845
skinparam SequenceParticipantBackgroundColor #FFFDF4
skinparam SequenceParticipantBorderColor #B89E52`,
  },
  {
    id: 'parchment',
    name: 'Parchment',
    description: 'Antique paper with deep brown ink — great for narrative diagrams.',
    category: 'paper',
    block: `skinparam shadowing true
skinparam defaultFontName "Garamond"
skinparam roundcorner 4
skinparam backgroundColor #F1E4C9
skinparam defaultFontColor #3B2A18
skinparam ArrowColor #6B4A2B
skinparam DefaultBorderColor #8A6437
skinparam classBackgroundColor #FBEFD2
skinparam classBorderColor #8A6437
skinparam componentBackgroundColor #FBEFD2
skinparam componentBorderColor #8A6437
skinparam noteBackgroundColor #F6DEA7
skinparam noteBorderColor #8A6437
skinparam SequenceArrowColor #6B4A2B
skinparam SequenceParticipantBackgroundColor #FBEFD2
skinparam SequenceParticipantBorderColor #8A6437`,
  },

  // ---------------- Advanced ----------------
  {
    id: 'homelabInfra',
    name: 'Homelab Infra',
    description: 'Tokushiro homelab palette: Cloudflare, Docker, storage, agent services.',
    category: 'advanced',
    block: `skinparam shadowing false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #0F172A
skinparam defaultFontColor #E2E8F0
skinparam ArrowColor #22D3EE
skinparam DefaultBorderColor #475569
skinparam cloudBackgroundColor #1E3A8A
skinparam cloudBorderColor #60A5FA
skinparam nodeBackgroundColor #172554
skinparam nodeBorderColor #38BDF8
skinparam componentBackgroundColor #1E293B
skinparam componentBorderColor #2DD4BF
skinparam databaseBackgroundColor #312E81
skinparam databaseBorderColor #A78BFA
skinparam queueBackgroundColor #064E3B
skinparam queueBorderColor #34D399
skinparam SequenceArrowColor #22D3EE
skinparam SequenceParticipantBackgroundColor #1E293B
skinparam SequenceParticipantBorderColor #2DD4BF
skinparam SequenceParticipantFontColor #E2E8F0`,
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'High-contrast neutral grays — diagrams that look at home in any deck.',
    category: 'advanced',
    block: `skinparam shadowing false
skinparam roundcorner 6
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #F7F7F8
skinparam defaultFontColor #18181B
skinparam ArrowColor #27272A
skinparam ArrowThickness 1.5
skinparam DefaultBorderColor #71717A
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #52525B
skinparam classHeaderBackgroundColor #E4E4E7
skinparam componentBackgroundColor #FFFFFF
skinparam componentBorderColor #52525B
skinparam SequenceArrowColor #27272A
skinparam SequenceParticipantBackgroundColor #FAFAFA
skinparam SequenceParticipantBorderColor #52525B
skinparam SequenceLifeLineBorderColor #A1A1AA`,
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Earthy greens and deep browns for nature/sustainability themes.',
    category: 'advanced',
    block: `skinparam shadowing false
skinparam defaultFontName "Inter"
skinparam backgroundColor #F5F3EE
skinparam defaultFontColor #1F2937
skinparam ArrowColor #166534
skinparam DefaultBorderColor #15803D
skinparam classBackgroundColor #ECFCCB
skinparam classBorderColor #15803D
skinparam componentBackgroundColor #DCFCE7
skinparam componentBorderColor #15803D
skinparam nodeBackgroundColor #BBF7D0
skinparam nodeBorderColor #16A34A
skinparam SequenceArrowColor #166534
skinparam SequenceParticipantBackgroundColor #DCFCE7
skinparam SequenceParticipantBorderColor #15803D`,
  },
];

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
