import { describe, expect, it } from 'vitest';
import { STYLE_PRESETS } from '../editor/styleBlocks';
import { DEFAULT_PROPERTIES, generateStyleSheet } from './styleProperties';

const APPENDIX_A = `' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
skinparam defaultFontColor #1F2937
skinparam ArrowThickness 1
skinparam roundCorner 8
skinparam padding 4
skinparam Nodesep 40
skinparam Ranksep 40
skinparam ClassStereotypeFontColor automatic
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
arrow { FontSize 11 }
document { title { FontColor #0F172A } }
document { title { FontSize 18 } }
participant { BackGroundColor #E8F4FF }
participant { LineColor #5B9BD5 }
participant { FontColor #0F172A }
actor { BackGroundColor #FFF3E0 }
actor { LineColor #D97706 }
actor { FontColor #0F172A }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
arrow { FontSize 11 }
lifeline { LineColor #9CA3AF }
activationBox { BackGroundColor #F3F4F6 }
groupHeader { BackGroundColor #F3F4F6 }
group { LineColor #9CA3AF }
groupHeader { LineColor #9CA3AF }
groupHeader { FontColor #0F172A }
separator { BackGroundColor #E5E7EB }
separator { LineColor #9CA3AF }
box { BackGroundColor #FFFFFF }
box { LineColor #D1D5DB }
element { class { BackGroundColor #FFFFF0 } }
element { class { LineColor #94A3B8 } }
element { class { header { FontColor #0F172A } } }
element { class { header { BackGroundColor #E8E8FF } } }
element { class { FontSize 12 } }
element { class { FontColor #374151 } }
interface { BackGroundColor #F0FFF0 }
interface { LineColor #10B981 }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
spotAbstractClass { BackGroundColor #FFE0B2 }
spotClass { BackGroundColor #FFFFE0 }
spotEnum { BackGroundColor #FFE4E1 }
spotInterface { BackGroundColor #E0F7FA }
group { BackGroundColor #FAFAFA }
group { LineColor #94A3B8 }
activity { BackGroundColor #E8F4FF }
activity { LineColor #5B9BD5 }
activity { FontColor #0F172A }
diamond { BackGroundColor #FFF3E0 }
diamond { LineColor #D97706 }
diamond { FontColor #0F172A }
circle { start { BackGroundColor #22C55E } }
circle { end { LineColor #EF4444 } }
activityBar { BackGroundColor #374151 }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
component { BackGroundColor #FFFFFF }
component { LineColor #5B9BD5 }
component { FontColor #0F172A }
database { BackGroundColor #FEF3C7 }
database { LineColor #D97706 }
cloud { BackGroundColor #F3F4F6 }
cloud { LineColor #9CA3AF }
node { BackGroundColor #E0E7FF }
node { LineColor #6366F1 }
state { BackGroundColor #F0F9FF }
state { LineColor #0EA5E9 }
state { FontColor #0F172A }
arrow { LineColor #374151 }
usecase { BackGroundColor #E8F4FF }
usecase { LineColor #5B9BD5 }
usecase { FontColor #0F172A }
arrow { LineColor #374151 }
note { BackGroundColor #FFFFE0 }
note { LineColor #CA8A04 }
note { FontColor #374151 }
note { FontSize 11 }
</style>
' PlantPad generated style: END`;

const DROPPED_KEYS = [
  'DefaultBorderColor',
  'UsecaseActorBackgroundColor',
  'UsecaseActorBorderColor',
  'ComponentInterfaceBackgroundColor',
  'ComponentInterfaceBorderColor',
  'StateStartColor',
  'StateEndColor',
  'AbstractClassBackgroundColor',
  'AbstractClassBorderColor',
  'EnumBackgroundColor',
  'EnumBorderColor',
];

const APPENDIX_B = [
  ['default', 74, ['defaultFontName "Arial"', 'defaultFontSize 13', 'defaultFontColor #1F2937', 'ArrowThickness 1', 'roundCorner 8', 'padding 4', 'Nodesep 40', 'Ranksep 40', 'ClassStereotypeFontColor automatic']],
  ['minimalLight', 10, ['defaultFontName "IBM Plex Sans"', 'defaultFontSize 13', 'defaultFontColor #1F2937', 'roundcorner 6']],
  ['blueprint', 14, ['defaultFontName "IBM Plex Sans"', 'defaultFontColor #0F2A43']],
  ['corporate', 10, ['defaultFontName "Helvetica"', 'defaultFontSize 12', 'defaultFontColor #111111']],
  ['modernSaas', 14, ['roundcorner 12', 'defaultFontName "Inter"', 'defaultFontColor #1E293B']],
  ['sunsetGradient', 10, ['roundcorner 14', 'defaultFontName "Inter"', 'defaultFontColor #7C2D12']],
  ['oceanMist', 10, ['roundcorner 10', 'defaultFontName "Inter"', 'defaultFontColor #134E4A']],
  ['candy', 14, ['roundcorner 16', 'defaultFontName "Comic Sans MS"', 'defaultFontSize 13', 'defaultFontColor #6B21A8']],
  ['sticky', 12, ['roundcorner 4', 'defaultFontName "Comic Sans MS"', 'defaultFontColor #422006']],
  ['darkTechnical', 61, ['defaultFontName "IBM Plex Sans"', 'defaultFontColor #E5EDF7']],
  ['midnightNeon', 22, ['defaultFontName "JetBrains Mono"', 'defaultFontColor #F5F3FF']],
  ['matrixGreen', 15, ['defaultFontName "Courier New"', 'defaultFontColor #22FF55']],
  ['paperDocs', 12, ['defaultFontName "Georgia"', 'defaultFontColor #2B2720']],
  ['parchment', 12, ['defaultFontName "Garamond"', 'roundcorner 4', 'defaultFontColor #3B2A18']],
  ['homelabInfra', 17, ['defaultFontName "IBM Plex Sans"', 'defaultFontColor #E2E8F0']],
  ['graphite', 12, ['roundcorner 6', 'defaultFontName "IBM Plex Sans"', 'defaultFontColor #18181B', 'ArrowThickness 1.5']],
  ['forest', 12, ['defaultFontName "Inter"', 'defaultFontColor #1F2937']],
] as const;

describe('generated style sheet', () => {
  it('matches Appendix A byte-for-byte', () => {
    expect(generateStyleSheet(DEFAULT_PROPERTIES)).toBe(APPENDIX_A);
  });

  it('omits all dropped skinparams', () => {
    const source = generateStyleSheet(DEFAULT_PROPERTIES).toLowerCase();
    for (const key of DROPPED_KEYS) expect(source).not.toContain(key.toLowerCase());
  });

  it('emits optional skinparams before the rules and translates non-default values', () => {
    const source = generateStyleSheet({
      ...DEFAULT_PROPERTIES,
      global: { ...DEFAULT_PROPERTIES.global, shadowing: true, fontName: 'IBM Plex Sans', lineType: 'ortho' },
      component: { ...DEFAULT_PROPERTIES.component, packageStyle: 'folder' },
    });
    expect(source).toContain('skinparam linetype ortho\nskinparam ClassStereotypeFontColor automatic\nskinparam PackageStyle folder\n<style>\nroot { Shadowing 3 }');
    expect(source).toContain('skinparam defaultFontName "IBM Plex Sans"\nskinparam defaultFontSize 13\n');
  });
});

describe('Appendix B', () => {
  it('lists every built-in preset plus the studio default', () => {
    expect(STYLE_PRESETS.map(({ id }) => id).sort()).toEqual(APPENDIX_B.slice(1).map(([id]) => id).sort());
  });

  it.each(APPENDIX_B)('%s has the expected rules and kept skinparams', (id, count, kept) => {
    const block = id === 'default'
      ? generateStyleSheet(DEFAULT_PROPERTIES)
      : STYLE_PRESETS.find(preset => preset.id === id)!.block;
    const lines = block.split('\n');
    const open = lines.indexOf('<style>');
    const close = lines.indexOf('</style>');
    expect(open).toBeGreaterThanOrEqual(0);
    expect(close).toBeGreaterThan(open);
    expect(lines.slice(open + 1, close)).toHaveLength(count);
    expect(lines.filter(line => line.startsWith('skinparam '))).toEqual(kept.map(key => `skinparam ${key}`));
    expect(lines.slice(0, open).filter(line => !line.startsWith("'"))).toEqual(kept.map(key => `skinparam ${key}`));
  });
});
