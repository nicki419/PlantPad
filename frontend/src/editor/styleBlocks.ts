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
    block: `skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontSize 13
skinparam defaultFontColor #1F2937
skinparam roundcorner 6
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
arrow { LineColor #64748B }
element { class { BackGroundColor #FFFFFF } }
element { class { LineColor #CBD5E1 } }
component { BackGroundColor #FFFFFF }
component { LineColor #CBD5E1 }
participant { BackGroundColor #FFFFFF }
participant { LineColor #CBD5E1 }
arrow { LineColor #64748B }
</style>`,
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    description: 'Engineering blueprint look for architecture diagrams and system maps.',
    category: 'serious',
    block: `skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontColor #0F2A43
<style>
root { Shadowing 0 }
document { BackGroundColor #F4F9FF }
arrow { LineColor #2563EB }
element { class { BackGroundColor #EAF4FF } }
element { class { LineColor #2B6CB0 } }
component { BackGroundColor #EAF4FF }
component { LineColor #2B6CB0 }
node { BackGroundColor #DBEAFE }
node { LineColor #1D4ED8 }
group { BackGroundColor #EFF6FF }
group { LineColor #60A5FA }
arrow { LineColor #2563EB }
participant { BackGroundColor #EAF4FF }
participant { LineColor #2B6CB0 }
</style>`,
  },
  {
    id: 'corporate',
    name: 'Corporate',
    description: 'Conservative grayscale for handoffs, audits, and compliance docs.',
    category: 'serious',
    block: `skinparam defaultFontName "Helvetica"
skinparam defaultFontSize 12
skinparam defaultFontColor #111111
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
arrow { LineColor #555555 }
element { class { BackGroundColor #F5F5F5 } }
element { class { LineColor #444444 } }
component { BackGroundColor #F5F5F5 }
component { LineColor #444444 }
arrow { LineColor #555555 }
participant { BackGroundColor #ECECEC }
participant { LineColor #444444 }
</style>`,
  },

  // ---------------- Stylish ----------------
  {
    id: 'modernSaas',
    name: 'Modern SaaS',
    description: 'Polished product palette with soft surfaces and violet accents.',
    category: 'stylish',
    block: `skinparam roundcorner 12
skinparam defaultFontName "Inter"
skinparam defaultFontColor #1E293B
<style>
root { Shadowing 0 }
document { BackGroundColor #F8FAFC }
arrow { LineColor #7C3AED }
element { class { BackGroundColor #FFFFFF } }
element { class { LineColor #DDD6FE } }
component { BackGroundColor #FFFFFF }
component { LineColor #A78BFA }
node { BackGroundColor #F1F5F9 }
node { LineColor #818CF8 }
group { BackGroundColor #FFFFFF }
group { LineColor #CBD5E1 }
arrow { LineColor #7C3AED }
participant { BackGroundColor #F5F3FF }
participant { LineColor #A78BFA }
</style>`,
  },
  {
    id: 'sunsetGradient',
    name: 'Sunset',
    description: 'Warm coral and amber palette with a soft glow.',
    category: 'stylish',
    block: `skinparam roundcorner 14
skinparam defaultFontName "Inter"
skinparam defaultFontColor #7C2D12
<style>
root { Shadowing 3 }
document { BackGroundColor #FFF7ED }
arrow { LineColor #EA580C }
element { class { BackGroundColor #FFEDD5 } }
element { class { LineColor #F97316 } }
component { BackGroundColor #FFEDD5 }
component { LineColor #F97316 }
arrow { LineColor #EA580C }
participant { BackGroundColor #FFEDD5 }
participant { LineColor #F97316 }
</style>`,
  },
  {
    id: 'oceanMist',
    name: 'Ocean Mist',
    description: 'Cool teal palette for calm, breathable diagrams.',
    category: 'stylish',
    block: `skinparam roundcorner 10
skinparam defaultFontName "Inter"
skinparam defaultFontColor #134E4A
<style>
root { Shadowing 0 }
document { BackGroundColor #ECFEFF }
arrow { LineColor #0D9488 }
element { class { BackGroundColor #FFFFFF } }
element { class { LineColor #14B8A6 } }
component { BackGroundColor #F0FDFA }
component { LineColor #14B8A6 }
arrow { LineColor #0D9488 }
participant { BackGroundColor #CCFBF1 }
participant { LineColor #14B8A6 }
</style>`,
  },

  // ---------------- Fun ----------------
  {
    id: 'candy',
    name: 'Candy Pop',
    description: 'Playful pastel set perfect for workshops and casual presentations.',
    category: 'fun',
    block: `skinparam roundcorner 16
skinparam defaultFontName "Comic Sans MS"
skinparam defaultFontSize 13
skinparam defaultFontColor #6B21A8
<style>
root { Shadowing 3 }
document { BackGroundColor #FDF4FF }
arrow { LineColor #D946EF }
element { class { BackGroundColor #FAE8FF } }
element { class { LineColor #C026D3 } }
component { BackGroundColor #FAE8FF }
component { LineColor #D946EF }
note { BackGroundColor #FEF3C7 }
note { LineColor #F59E0B }
arrow { LineColor #D946EF }
participant { BackGroundColor #FAE8FF }
participant { LineColor #C026D3 }
activity { BackGroundColor #FCE7F3 }
activity { LineColor #DB2777 }
</style>`,
  },
  {
    id: 'sticky',
    name: 'Sticky Notes',
    description: 'Yellow legal-pad feel with bouncy borders.',
    category: 'fun',
    block: `skinparam roundcorner 4
skinparam defaultFontName "Comic Sans MS"
skinparam defaultFontColor #422006
<style>
root { Shadowing 3 }
document { BackGroundColor #FFFBEB }
arrow { LineColor #92400E }
element { class { BackGroundColor #FEF3C7 } }
element { class { LineColor #D97706 } }
component { BackGroundColor #FEF3C7 }
component { LineColor #D97706 }
note { BackGroundColor #FDE68A }
note { LineColor #B45309 }
arrow { LineColor #92400E }
participant { BackGroundColor #FEF3C7 }
participant { LineColor #D97706 }
</style>`,
  },

  // ---------------- Dark ----------------
  {
    id: 'darkTechnical',
    name: 'Dark Technical',
    description: 'Dark canvas with cyan technical accents for infra and flow diagrams.',
    category: 'dark',
    block: `skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontColor #E5EDF7
<style>
root { Shadowing 0 }
document { BackGroundColor #0B1120 }
arrow { LineColor #38BDF8 }
arrow { FontColor #E5EDF7 }
document { title { FontColor #E5EDF7 } }
element { class { BackGroundColor #111827 } }
element { class { LineColor #38BDF8 } }
element { class { header { BackGroundColor #1E293B } } }
element { class { header { FontColor #E5EDF7 } } }
element { class { FontColor #CBD5E1 } }
component { BackGroundColor #111827 }
component { LineColor #38BDF8 }
component { FontColor #E5EDF7 }
node { BackGroundColor #111827 }
node { LineColor #60A5FA }
database { BackGroundColor #182235 }
database { LineColor #A78BFA }
cloud { BackGroundColor #1E293B }
cloud { LineColor #38BDF8 }
group { BackGroundColor #0F172A }
group { LineColor #475569 }
interface { BackGroundColor #064E3B }
interface { LineColor #34D399 }
note { BackGroundColor #1E293B }
note { LineColor #FBBF24 }
note { FontColor #FEF3C7 }
arrow { LineColor #38BDF8 }
arrow { FontColor #E5EDF7 }
participant { BackGroundColor #111827 }
participant { LineColor #38BDF8 }
participant { FontColor #E5EDF7 }
actor { BackGroundColor #1E293B }
actor { LineColor #38BDF8 }
actor { FontColor #E5EDF7 }
lifeline { LineColor #475569 }
groupHeader { BackGroundColor #1E293B }
group { LineColor #475569 }
groupHeader { LineColor #475569 }
groupHeader { FontColor #E5EDF7 }
separator { BackGroundColor #1E293B }
separator { LineColor #475569 }
box { BackGroundColor #0F172A }
box { LineColor #475569 }
activity { BackGroundColor #1E293B }
activity { LineColor #38BDF8 }
activity { FontColor #E5EDF7 }
diamond { BackGroundColor #1E293B }
diamond { LineColor #FBBF24 }
diamond { FontColor #E5EDF7 }
arrow { LineColor #38BDF8 }
circle { start { BackGroundColor #22C55E } }
circle { end { LineColor #EF4444 } }
activityBar { BackGroundColor #475569 }
state { BackGroundColor #1E293B }
state { LineColor #38BDF8 }
state { FontColor #E5EDF7 }
arrow { LineColor #38BDF8 }
usecase { BackGroundColor #1E293B }
usecase { LineColor #38BDF8 }
usecase { FontColor #E5EDF7 }
arrow { LineColor #38BDF8 }
</style>`,
  },
  {
    id: 'midnightNeon',
    name: 'Midnight Neon',
    description: 'Deep navy with hot-pink and electric-cyan highlights.',
    category: 'dark',
    block: `skinparam defaultFontName "JetBrains Mono"
skinparam defaultFontColor #F5F3FF
<style>
root { Shadowing 0 }
document { BackGroundColor #050816 }
arrow { LineColor #F472B6 }
arrow { FontColor #F5F3FF }
element { class { BackGroundColor #0F172A } }
element { class { LineColor #F472B6 } }
element { class { header { BackGroundColor #1E1B4B } } }
component { BackGroundColor #0F172A }
component { LineColor #22D3EE }
node { BackGroundColor #0F172A }
node { LineColor #C084FC }
group { BackGroundColor #0B0F2A }
group { LineColor #4338CA }
arrow { LineColor #F472B6 }
arrow { FontColor #F5F3FF }
participant { BackGroundColor #0F172A }
participant { LineColor #22D3EE }
participant { FontColor #F5F3FF }
lifeline { LineColor #4338CA }
note { BackGroundColor #1E1B4B }
note { LineColor #C084FC }
note { FontColor #F5F3FF }
</style>`,
  },
  {
    id: 'matrixGreen',
    name: 'Matrix Green',
    description: 'Black background, monochrome phosphor green. Mono-font hacker vibe.',
    category: 'dark',
    block: `skinparam defaultFontName "Courier New"
skinparam defaultFontColor #22FF55
<style>
root { Shadowing 0 }
document { BackGroundColor #000000 }
arrow { LineColor #22FF55 }
element { class { BackGroundColor #001500 } }
element { class { LineColor #22FF55 } }
element { class { header { BackGroundColor #002A00 } } }
component { BackGroundColor #001500 }
component { LineColor #22FF55 }
arrow { LineColor #22FF55 }
participant { BackGroundColor #001500 }
participant { LineColor #22FF55 }
participant { FontColor #22FF55 }
lifeline { LineColor #1A8033 }
element { class { header { FontColor #22FF55 } } }
component { FontColor #22FF55 }
</style>`,
  },

  // ---------------- Paper ----------------
  {
    id: 'paperDocs',
    name: 'Paper Docs',
    description: 'Warm cream paper feel for README/PDF/handoff docs.',
    category: 'paper',
    block: `skinparam defaultFontName "Georgia"
skinparam defaultFontColor #2B2720
<style>
root { Shadowing 0 }
document { BackGroundColor #FFF8E7 }
arrow { LineColor #776845 }
element { class { BackGroundColor #FFFDF4 } }
element { class { LineColor #B89E52 } }
component { BackGroundColor #FFFDF4 }
component { LineColor #B89E52 }
note { BackGroundColor #FFF3C4 }
note { LineColor #D6A700 }
arrow { LineColor #776845 }
participant { BackGroundColor #FFFDF4 }
participant { LineColor #B89E52 }
</style>`,
  },
  {
    id: 'parchment',
    name: 'Parchment',
    description: 'Antique paper with deep brown ink — great for narrative diagrams.',
    category: 'paper',
    block: `skinparam defaultFontName "Garamond"
skinparam roundcorner 4
skinparam defaultFontColor #3B2A18
<style>
root { Shadowing 3 }
document { BackGroundColor #F1E4C9 }
arrow { LineColor #6B4A2B }
element { class { BackGroundColor #FBEFD2 } }
element { class { LineColor #8A6437 } }
component { BackGroundColor #FBEFD2 }
component { LineColor #8A6437 }
note { BackGroundColor #F6DEA7 }
note { LineColor #8A6437 }
arrow { LineColor #6B4A2B }
participant { BackGroundColor #FBEFD2 }
participant { LineColor #8A6437 }
</style>`,
  },

  // ---------------- Advanced ----------------
  {
    id: 'homelabInfra',
    name: 'Homelab Infra',
    description: 'Tokushiro homelab palette: Cloudflare, Docker, storage, agent services.',
    category: 'advanced',
    block: `skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontColor #E2E8F0
<style>
root { Shadowing 0 }
document { BackGroundColor #0F172A }
arrow { LineColor #22D3EE }
cloud { BackGroundColor #1E3A8A }
cloud { LineColor #60A5FA }
node { BackGroundColor #172554 }
node { LineColor #38BDF8 }
component { BackGroundColor #1E293B }
component { LineColor #2DD4BF }
database { BackGroundColor #312E81 }
database { LineColor #A78BFA }
queue { BackGroundColor #064E3B }
queue { LineColor #34D399 }
arrow { LineColor #22D3EE }
participant { BackGroundColor #1E293B }
participant { LineColor #2DD4BF }
participant { FontColor #E2E8F0 }
</style>`,
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'High-contrast neutral grays — diagrams that look at home in any deck.',
    category: 'advanced',
    block: `skinparam roundcorner 6
skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontColor #18181B
skinparam ArrowThickness 1.5
<style>
root { Shadowing 0 }
document { BackGroundColor #F7F7F8 }
arrow { LineColor #27272A }
element { class { BackGroundColor #FFFFFF } }
element { class { LineColor #52525B } }
element { class { header { BackGroundColor #E4E4E7 } } }
component { BackGroundColor #FFFFFF }
component { LineColor #52525B }
arrow { LineColor #27272A }
participant { BackGroundColor #FAFAFA }
participant { LineColor #52525B }
lifeline { LineColor #A1A1AA }
</style>`,
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Earthy greens and deep browns for nature/sustainability themes.',
    category: 'advanced',
    block: `skinparam defaultFontName "Inter"
skinparam defaultFontColor #1F2937
<style>
root { Shadowing 0 }
document { BackGroundColor #F5F3EE }
arrow { LineColor #166534 }
element { class { BackGroundColor #ECFCCB } }
element { class { LineColor #15803D } }
component { BackGroundColor #DCFCE7 }
component { LineColor #15803D }
node { BackGroundColor #BBF7D0 }
node { LineColor #16A34A }
arrow { LineColor #166534 }
participant { BackGroundColor #DCFCE7 }
participant { LineColor #15803D }
</style>`,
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
