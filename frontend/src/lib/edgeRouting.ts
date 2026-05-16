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

/**
 * Build the SVG path "d" attribute for an edge between two boxes.
 * If a waypoint is requested, draws two segments meeting at right angles.
 */
export function edgePath(from: Rect, to: Rect, options?: { orthogonal?: boolean }): { d: string; endPoint: Point; startPoint: Point; midPoint: Point } {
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
  const start = clipToBoxBorder(from, toCenter);
  const end = clipToBoxBorder(to, fromCenter);
  return {
    d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
    startPoint: start,
    endPoint: end,
    midPoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
  };
}
