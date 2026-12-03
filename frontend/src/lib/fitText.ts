export type TextMeasurer = (text: string) => number;

export const ELLIPSIS = '…';

export function fitText(text: string, maxWidth: number, measure: TextMeasurer, ellipsis: string = ELLIPSIS): string {
  if (measure(text) <= maxWidth) return text;
  if (measure(ellipsis) > maxWidth) return '';

  const characters = Array.from(text);
  let best = ellipsis;
  let low = 1;
  let high = characters.length;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = characters.slice(0, middle).join('').trimEnd() + ellipsis;
    if (measure(candidate) <= maxWidth) {
      best = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}

export function editorMeasurer(sizePx: number, weight: number | string = 400): TextMeasurer {
  const cache = new Map<string, number>();
  let context: CanvasRenderingContext2D | null | undefined;

  return text => {
    const cached = cache.get(text);
    if (cached !== undefined) return cached;

    if (context === undefined) {
      context = null;
      if (typeof document !== 'undefined') {
        try {
          context = document.createElement('canvas').getContext('2d');
        } catch {
          // Some test environments expose a canvas without a 2D context.
        }
        if (context) {
          const stack = document.defaultView?.getComputedStyle(document.documentElement)
            .getPropertyValue('--font-sans').trim() || 'sans-serif';
          context.font = `${weight} ${sizePx}px ${stack}`;
        }
      }
    }

    const width = context ? context.measureText(text).width : text.length * sizePx * 0.6;
    cache.set(text, width);
    if (cache.size > 4000) cache.clear();
    return width;
  };
}
