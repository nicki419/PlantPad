import { describe, expect, it } from 'vitest';
import { isDownloadableSource } from './download';

describe('isDownloadableSource', () => {
  it('accepts both PlantUML extensions case-insensitively', () => {
    for (const name of ['diagram.puml', 'diagram.plantuml', 'diagram.PUML', 'diagram.PlantUML']) {
      expect(isDownloadableSource(name), name).toBe(true);
    }
  });

  it('rejects other extensions, missing extensions, and hidden files', () => {
    for (const name of ['include.iuml', 'readme.md', 'notes.txt', 'diagram', 'diagram.puml.txt', '.puml', '.hidden.plantuml']) {
      expect(isDownloadableSource(name), name).toBe(false);
    }
  });
});
