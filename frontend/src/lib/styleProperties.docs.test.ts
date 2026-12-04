// @ts-expect-error The frontend tsconfig has no Node typings; Vitest runs this in Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKINPARAM_TO_CSS } from './styleProperties';

describe('skinparam migration reference', () => {
  it('documents every skinparam outcome and CSS replacement', () => {
    const doc: string = readFileSync(new URL('../../../docs/skinparam-migration.md', import.meta.url), 'utf8');

    for (const [key, { action, rules }] of Object.entries(SKINPARAM_TO_CSS)) {
      const token = `\`${key}\``;
      expect.soft(doc.includes(token), `Add the missing skinparam ${token} to the migration reference`).toBe(true);

      if (action !== 'port') continue;
      for (const rule of rules) {
        const [prefix] = rule.split(' {value}', 1);
        expect.soft(doc.includes(prefix), `Document the CSS replacement for ${token}: ${prefix}`).toBe(true);
      }
    }

    const headings = doc.split(/\r?\n/).filter(line => /^#{1,6}\s/.test(line));
    for (const heading of ['Ported keys', 'Keys that stay skinparams', 'Keys with no effect in PlantUML']) {
      expect.soft(headings.some(line => line.includes(heading)), `Add the missing outcome heading: ${heading}`).toBe(true);
    }
  });
});
