// Shared snap-to-grid + smart-alignment-guide helpers for the visual editor.
// Used by GraphCanvas, ClassCanvas, ComponentCanvas — keep one canonical GRID.

export const GRID = 20;

/** Snap an absolute coordinate to the grid (or pass through when off). */
export function snap(n: number, on: boolean): number {
  return on ? Math.round(n / GRID) * GRID : n;
}

/** Snap a delta to grid increments. Use when moving multiple nodes together
 *  so their relative spacing is preserved (each node stays at the same
 *  sub-grid offset it started with). */
export function snapDelta(d: number, on: boolean): number {
  return on ? Math.round(d / GRID) * GRID : d;
}

export interface AlignBox { x: number; y: number; w: number; h: number; }

export interface Guide {
  /** 'v' = vertical guide at x = pos; 'h' = horizontal guide at y = pos. */
  kind: 'v' | 'h';
  pos: number;
  /** Span of the guide line in the perpendicular axis. */
  start: number;
  end: number;
}

/** Find smart-alignment guides between the dragged box and the other boxes.
 *  Returns adjustment (dx, dy) that snaps the dragged box to the nearest
 *  alignment within threshold, and the guide lines that should be drawn.
 *
 *  Alignment edges considered: left, horizontal-center, right (vs. same on
 *  others) and top, vertical-center, bottom. */
export function alignmentGuides(
  dragged: AlignBox,
  others: AlignBox[],
  threshold = 6,
): { dx: number; dy: number; guides: Guide[] } {
  const dxCandidates = [dragged.x, dragged.x + dragged.w / 2, dragged.x + dragged.w];
  const dyCandidates = [dragged.y, dragged.y + dragged.h / 2, dragged.y + dragged.h];

  let bestDx = 0, bestDxDist = Infinity;
  let bestDy = 0, bestDyDist = Infinity;

  for (const o of others) {
    const oxs = [o.x, o.x + o.w / 2, o.x + o.w];
    const oys = [o.y, o.y + o.h / 2, o.y + o.h];
    for (const dx of dxCandidates) {
      for (const ox of oxs) {
        const dist = Math.abs(dx - ox);
        if (dist < threshold && dist < bestDxDist) {
          bestDxDist = dist;
          bestDx = ox - dx;
        }
      }
    }
    for (const dy of dyCandidates) {
      for (const oy of oys) {
        const dist = Math.abs(dy - oy);
        if (dist < threshold && dist < bestDyDist) {
          bestDyDist = dist;
          bestDy = oy - dy;
        }
      }
    }
  }

  // Collect guide lines that match after the snap.
  const adj: AlignBox = { ...dragged, x: dragged.x + bestDx, y: dragged.y + bestDy };
  const adjX = [adj.x, adj.x + adj.w / 2, adj.x + adj.w];
  const adjY = [adj.y, adj.y + adj.h / 2, adj.y + adj.h];
  const guides: Guide[] = [];
  const seen = new Set<string>();
  for (const o of others) {
    const oxs = [o.x, o.x + o.w / 2, o.x + o.w];
    const oys = [o.y, o.y + o.h / 2, o.y + o.h];
    for (const ax of adjX) {
      for (const ox of oxs) {
        if (Math.abs(ax - ox) < 0.5) {
          const key = `v:${ox}`;
          if (!seen.has(key)) {
            seen.add(key);
            guides.push({
              kind: 'v', pos: ox,
              start: Math.min(adj.y, o.y) - 8,
              end: Math.max(adj.y + adj.h, o.y + o.h) + 8,
            });
          }
        }
      }
    }
    for (const ay of adjY) {
      for (const oy of oys) {
        if (Math.abs(ay - oy) < 0.5) {
          const key = `h:${oy}`;
          if (!seen.has(key)) {
            seen.add(key);
            guides.push({
              kind: 'h', pos: oy,
              start: Math.min(adj.x, o.x) - 8,
              end: Math.max(adj.x + adj.w, o.x + o.w) + 8,
            });
          }
        }
      }
    }
  }
  return { dx: bestDx, dy: bestDy, guides };
}
