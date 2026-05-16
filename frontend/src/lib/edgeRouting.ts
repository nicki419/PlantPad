// Edge geometry helpers used by visual canvases so arrows don't disappear under
// boxes and labels stay readable on top of lines.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Clip a line drawn from the centre of `box` toward `target` at the box border.
 * Returns the point where the line exits the box.
 */
export function clipToBoxBorder(box: Rect, target: Point): Point {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = target.x - cx;
  const dy = target.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };

  const halfW = box.w / 2;
  const halfH = box.h / 2;
  // Parameter at which the ray (cx + t*dx, cy + t*dy) hits the box edge.
  const tx = dx === 0 ? Infinity : halfW / Math.abs(dx);
  const ty = dy === 0 ? Infinity : halfH / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: cx + t * dx, y: cy + t * dy };
}

/**
 * Pick a useful waypoint between two boxes so the line bends around obstructions
 * instead of crossing through them. Heuristic: if the boxes are aligned mostly
 * vertically (x ranges overlap) we route vertically-then-horizontally; if mostly
 * horizontal we route horizontally-then-vertically. Returns null when a straight
 * line is fine (boxes diagonally separated).
 */
export function orthogonalWaypoint(from: Rect, to: Rect): Point | null {
  const xOverlap = !(from.x + from.w < to.x || to.x + to.w < from.x);
  const yOverlap = !(from.y + from.h < to.y || to.y + to.h < from.y);
  if (xOverlap === yOverlap) return null; // both or neither: straight line is fine.
  const fromCx = from.x + from.w / 2;
  const fromCy = from.y + from.h / 2;
  const toCx = to.x + to.w / 2;
  const toCy = to.y + to.h / 2;
  if (xOverlap) {
    // Stacked vertically — bend at midpoint y.
    return { x: fromCx, y: (fromCy + toCy) / 2 };
  }
  // Stacked horizontally — bend at midpoint x.
  return { x: (fromCx + toCx) / 2, y: fromCy };
}

export interface EdgePathOptions {
  /** When true and the boxes are aligned on one axis, bend at right angles. */
  orthogonal?: boolean;
  /** Manual user-set waypoint. Overrides the auto orthogonalWaypoint. */
  waypoint?: Point;
  /** Lateral offset perpendicular to the line. Used to fan out parallel edges. */
  offset?: number;
}

/**
 * Build the SVG path "d" attribute for an edge between two boxes.
 * - If `waypoint` is supplied, routes through it (one bend).
 * - Else if `orthogonal` and boxes overlap on one axis, picks a right-angle bend.
 * - `offset` shifts the line perpendicular to its direction so parallel edges
 *   between the same pair of boxes don't draw on top of each other.
 */
export function edgePath(from: Rect, to: Rect, options?: EdgePathOptions): { d: string; endPoint: Point; startPoint: Point; midPoint: Point } {
  // Manual waypoint wins.
  if (options?.waypoint) {
    const wp = options.waypoint;
    const start = clipToBoxBorder(from, wp);
    const end = clipToBoxBorder(to, wp);
    return {
      d: `M ${start.x} ${start.y} L ${wp.x} ${wp.y} L ${end.x} ${end.y}`,
      startPoint: start,
      endPoint: end,
      midPoint: wp,
    };
  }

  if (options?.orthogonal) {
    const wp = orthogonalWaypoint(from, to);
    if (wp) {
      const start = clipToBoxBorder(from, wp);
      const end = clipToBoxBorder(to, wp);
      return {
        d: `M ${start.x} ${start.y} L ${wp.x} ${wp.y} L ${end.x} ${end.y}`,
        startPoint: start,
        endPoint: end,
        midPoint: wp,
      };
    }
  }

  const fromCenter = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const toCenter = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  let start = clipToBoxBorder(from, toCenter);
  let end = clipToBoxBorder(to, fromCenter);

  // Apply perpendicular offset so parallel edges don't overlap.
  if (options?.offset) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular unit vector (rotate 90°): (-dy, dx) / len.
    const nx = -dy / len;
    const ny = dx / len;
    start = { x: start.x + nx * options.offset, y: start.y + ny * options.offset };
    end = { x: end.x + nx * options.offset, y: end.y + ny * options.offset };
  }

  return {
    d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
    startPoint: start,
    endPoint: end,
    midPoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
  };
}

/**
 * Compute a per-edge lateral offset so that multiple edges between the same
 * pair of nodes fan out evenly (and edges between A→B and B→A stay distinct).
 *
 * Returns a map of edgeId -> offset in pixels. Edges with no siblings get 0.
 */
export function parallelEdgeOffsets<E extends { id: string; from: string; to: string }>(
  edges: E[],
  spacing = 12,
): Map<string, number> {
  // Group by undirected pair, recording direction within the group.
  const groups = new Map<string, Array<{ id: string; reverse: boolean }>>();
  for (const e of edges) {
    const a = e.from < e.to ? e.from : e.to;
    const b = e.from < e.to ? e.to : e.from;
    const key = `${a}::${b}`;
    const reverse = e.from > e.to;
    const arr = groups.get(key) ?? [];
    arr.push({ id: e.id, reverse });
    groups.set(key, arr);
  }
  const out = new Map<string, number>();
  for (const arr of groups.values()) {
    if (arr.length === 1) {
      out.set(arr[0].id, 0);
      continue;
    }
    // Spread offsets symmetrically around 0: e.g. for 3 edges → [-spacing, 0, +spacing].
    const mid = (arr.length - 1) / 2;
    arr.forEach((entry, i) => {
      const base = (i - mid) * spacing;
      // Flip sign when the edge runs opposite to the canonical group direction
      // — keeps the fan symmetric around the centerline regardless of order.
      out.set(entry.id, entry.reverse ? -base : base);
    });
  }
  return out;
}
