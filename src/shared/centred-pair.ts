/**
 * Two buttons centred together in a column, the first one being centred alone by the page: how far to shift it, and
 * where the second one goes. A folded button (no width) leaves the other one in the middle.
 */
export function centredPair({ column, first, second, gap }: { column: number; first: number; second: number; gap: number }): { shift: number; left: number } {
  const space = first > 0 && second > 0 ? gap : 0;
  const total = first + space + second;
  return { shift: second > 0 ? -(space + second) / 2 : 0, left: (column + total) / 2 - second };
}
