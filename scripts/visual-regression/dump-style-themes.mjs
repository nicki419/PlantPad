#!/usr/bin/env node
// Dump the style blocks the style studio generates for every built-in theme.
//
// The visual regression suite (backend/tests/test_style_visual_regression.py)
// uses this to get the *current* style block for each theme. Baseline
// regeneration runs it against a pre-migration checkout of frontend/src, so it
// must work on both code shapes: it calls `generateStyleSheet` when it exists
// and falls back to the old `generateSkinparams`.
//
// Usage:
//   node scripts/visual-regression/dump-style-themes.mjs [--src <frontend/src dir>]
//
// Output (stdout, JSON):
//   { "generator": "...", "themes": [ { "id", "label", "block" }, ... ] }

import { pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const srcIndex = args.indexOf('--src');
const srcDir = srcIndex >= 0 && args[srcIndex + 1]
  ? resolve(args[srcIndex + 1])
  : resolve(here, '..', '..', 'frontend', 'src');

const importSrc = async (relative) =>
  import(pathToFileURL(resolve(srcDir, relative)).href);

const properties = await importSrc('lib/styleProperties.ts');
const blocks = await importSrc('editor/styleBlocks.ts');

const generate = properties.generateStyleSheet ?? properties.generateSkinparams;
if (typeof generate !== 'function') {
  throw new Error(
    'no style generator found (expected generateStyleSheet or generateSkinparams)',
  );
}
const generatorName = properties.generateStyleSheet
  ? 'generateStyleSheet'
  : 'generateSkinparams';

// A palette that gives every colour property a distinct, clearly visible value.
const distinctColour = (index) => {
  const hue = (index * 47) % 360;
  const saturation = 0.72;
  const lightness = 0.55;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hueSection = hue / 60;
  const x = chroma * (1 - Math.abs((hueSection % 2) - 1));
  const [r1, g1, b1] =
    hueSection < 1 ? [chroma, x, 0]
    : hueSection < 2 ? [x, chroma, 0]
    : hueSection < 3 ? [0, chroma, x]
    : hueSection < 4 ? [0, x, chroma]
    : hueSection < 5 ? [x, 0, chroma]
    : [chroma, 0, x];
  const m = lightness - chroma / 2;
  const channel = (value) =>
    Math.round((value + m) * 255).toString(16).padStart(2, '0');
  return `#${channel(r1)}${channel(g1)}${channel(b1)}`.toUpperCase();
};

// Walk the StyleProperties tree and give every leaf a distinct value so a rule
// wired to the wrong widget (or a property that silently got dropped) cannot
// hide behind a coincidentally-equal default.
const distinctProperties = (defaults) => {
  let colourIndex = 0;
  let numberIndex = 0;
  const walk = (value, path) => {
    if (Array.isArray(value)) return value.map((v, i) => walk(v, `${path}[${i}]`));
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          walk(v, path ? `${path}.${k}` : k),
        ]),
      );
    }
    if (typeof value === 'string') {
      if (/^#[0-9A-Fa-f]{6}$/.test(value)) {
        colourIndex += 1;
        return distinctColour(colourIndex);
      }
      if (path.endsWith('fontName')) return 'Verdana';
      if (path.endsWith('lineType')) return 'ortho';
      if (path.endsWith('packageStyle')) return 'folder';
      return value;
    }
    if (typeof value === 'number') {
      numberIndex += 1;
      return 8 + numberIndex;
    }
    if (typeof value === 'boolean') return !value;
    return value;
  };
  return walk(defaults, '');
};

// Keys whose CSS equivalent needs more than one widget rule (the "class (b)"
// items in docs/skinparam-to-css-mapping.md §7). The regression test uses this
// to enforce that a fixture renders every widget such a key targets. The old
// skinparam generator has no rule table, so the list is empty there.
const multiRuleKeys = properties.SKINPARAM_TO_CSS
  ? Object.entries(properties.SKINPARAM_TO_CSS)
      .filter(([, mapping]) => mapping.action !== 'drop' && mapping.rules.length > 1)
      .map(([key, mapping]) => ({ key, action: mapping.action, rules: mapping.rules }))
  : [];

const themes = [
  {
    id: 'studio-default',
    label: 'Studio default',
    block: generate(properties.DEFAULT_PROPERTIES),
  },
  {
    id: 'distinct-values',
    label: 'Distinct value per property',
    block: generate(distinctProperties(properties.DEFAULT_PROPERTIES)),
  },
  ...blocks.STYLE_PRESETS.map((preset) => ({
    id: `preset-${preset.id}`,
    label: `Preset: ${preset.name}`,
    block: preset.block,
  })),
];

process.stdout.write(
  JSON.stringify({ generator: generatorName, themes, multiRuleKeys }),
);
