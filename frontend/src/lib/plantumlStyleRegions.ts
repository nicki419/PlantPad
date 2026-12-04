import { STYLE_BLOCK_END, STYLE_BLOCK_START } from '../editor/styleBlocks';

const MARKERS = new Map([
  [STYLE_BLOCK_START, STYLE_BLOCK_END],
  ["' PlantPad generated style: START", "' PlantPad generated style: END"],
  ["' PlantPad classes: START", "' PlantPad classes: END"],
]);

/** Find complete style regions, including the surrounding PlantPad markers and prelude when present. */
export function styleRegions(lines: readonly string[]): Map<number, number> {
  const regions = new Map<number, number>();
  const marked: { start: number; endMarker: string; hasSheet: boolean }[] = [];
  let sheetStart: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (sheetStart === undefined) {
      const endMarker = MARKERS.get(line);
      if (endMarker) marked.push({ start: i, endMarker, hasSheet: false });
      const block = marked[marked.length - 1];
      if (block?.endMarker === line) {
        marked.pop();
        if (block.hasSheet) regions.set(block.start, i);
      }
      if (/^<style>/i.test(line)) sheetStart = i;
    }
    if (sheetStart !== undefined && /<\/style>\s*$/i.test(line)) {
      regions.set(sheetStart, i);
      for (const block of marked) block.hasSheet = true;
      sheetStart = undefined;
    }
  }
  return regions;
}
