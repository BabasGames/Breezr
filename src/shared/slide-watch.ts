export type SlideDirection = 'up' | 'down';

/** How far down the view is, from its inline transform; null when it is not a slide. */
function offsetOf(transform: string): number | null {
  if (transform === '' || transform === 'none') return 0;
  const m = /translateY\((-?[\d.]+)(?:%|px)\)/.exec(transform);
  return m ? Number(m[1]) : null;
}

/**
 * Deezer's lyrics view slides up when it opens and down when it closes, and leaves the page only once it is all
 * the way down. Reading its position tells which way it goes from the first step.
 */
export function createSlideWatch(onTurn: (direction: SlideDirection) => void): { moved(transform: string): void } {
  let last: number | null = null;
  let direction: SlideDirection | null = null;
  return {
    moved(transform) {
      const offset = offsetOf(transform);
      if (offset === null) return;
      const before = last;
      last = offset;
      if (before === null || offset === before) return;
      const next = offset > before ? 'down' : 'up';
      if (next === direction) return;
      direction = next;
      onTurn(next);
    },
  };
}
