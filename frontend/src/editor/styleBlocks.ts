export type StylePresetId = 'minimalLight' | 'darkTechnical' | 'blueprint' | 'paperDocs' | 'homelabInfra' | 'modernSaas' | string;

export interface StylePreset {
  id: StylePresetId;
  name: string;
  description: string;
  block: string;
}

export const STYLE_BLOCK_START = "' PlantPad Style: START";
export const STYLE_BLOCK_END = "' PlantPad Style: END";

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'minimalLight',
    name: 'Minimal Light',
    description: 'Clean white diagrams with subtle borders and typography that exports well.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #FFFFFF
skinparam defaultFontColor #1F2937
skinparam ArrowColor #64748B
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #CBD5E1
skinparam componentBackgroundColor #FFFFFF
skinparam componentBorderColor #CBD5E1
skinparam sequenceParticipantBackgroundColor #FFFFFF
skinparam sequenceParticipantBorderColor #CBD5E1`,
  },
  {
    id: 'darkTechnical',
    name: 'Dark Technical',
    description: 'Dark canvas with cyan technical accents for infrastructure and flow diagrams.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #0B1120
skinparam defaultFontColor #E5EDF7
skinparam ArrowColor #38BDF8
skinparam classBackgroundColor #111827
skinparam classBorderColor #38BDF8
skinparam componentBackgroundColor #111827
skinparam componentBorderColor #38BDF8
skinparam nodeBackgroundColor #111827
skinparam nodeBorderColor #60A5FA
skinparam databaseBackgroundColor #182235
skinparam databaseBorderColor #A78BFA
skinparam sequenceParticipantBackgroundColor #111827
skinparam sequenceParticipantBorderColor #38BDF8`,
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    description: 'Cool engineering blueprint look for architecture diagrams and system maps.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #F4F9FF
skinparam defaultFontColor #0F2A43
skinparam ArrowColor #2563EB
skinparam classBackgroundColor #EAF4FF
skinparam classBorderColor #2B6CB0
skinparam componentBackgroundColor #EAF4FF
skinparam componentBorderColor #2B6CB0
skinparam nodeBackgroundColor #DBEAFE
skinparam nodeBorderColor #1D4ED8
skinparam packageBackgroundColor #EFF6FF
skinparam packageBorderColor #60A5FA`,
  },
  {
    id: 'paperDocs',
    name: 'Paper Docs',
    description: 'Warm document style for README diagrams, reports, PDFs, and handoff docs.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam defaultFontName "Georgia"
skinparam backgroundColor #FFF8E7
skinparam defaultFontColor #2B2720
skinparam ArrowColor #776845
skinparam classBackgroundColor #FFFDF4
skinparam classBorderColor #B89E52
skinparam componentBackgroundColor #FFFDF4
skinparam componentBorderColor #B89E52
skinparam noteBackgroundColor #FFF3C4
skinparam noteBorderColor #D6A700`,
  },
  {
    id: 'homelabInfra',
    name: 'Homelab Infra',
    description: 'Tokushiro homelab palette for Cloudflare, Docker, storage, and agent services.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam defaultFontName "IBM Plex Sans"
skinparam backgroundColor #0F172A
skinparam defaultFontColor #E2E8F0
skinparam ArrowColor #22D3EE
skinparam cloudBackgroundColor #1E3A8A
skinparam cloudBorderColor #60A5FA
skinparam nodeBackgroundColor #172554
skinparam nodeBorderColor #38BDF8
skinparam componentBackgroundColor #1E293B
skinparam componentBorderColor #2DD4BF
skinparam databaseBackgroundColor #312E81
skinparam databaseBorderColor #A78BFA
skinparam queueBackgroundColor #064E3B
skinparam queueBorderColor #34D399`,
  },
  {
    id: 'modernSaas',
    name: 'Modern SaaS',
    description: 'Polished product/architecture palette with soft surfaces and violet accents.',
    block: `skinparam shadowing false
skinparam handwritten false
skinparam roundcorner 12
skinparam defaultFontName "Inter"
skinparam backgroundColor #F8FAFC
skinparam defaultFontColor #1E293B
skinparam ArrowColor #7C3AED
skinparam classBackgroundColor #FFFFFF
skinparam classBorderColor #DDD6FE
skinparam componentBackgroundColor #FFFFFF
skinparam componentBorderColor #A78BFA
skinparam nodeBackgroundColor #F1F5F9
skinparam nodeBorderColor #818CF8
skinparam packageBackgroundColor #FFFFFF
skinparam packageBorderColor #CBD5E1`,
  },
];

export function applyStylePreset(source: string, preset: StylePreset): string {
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
