/**
 * Two buttons centred together in a column, the first one being centred alone by the page: how far to shift it, and
 * where the second one goes. When only one shows, it takes the middle and the hidden one keeps its place, so it comes
 * back there; with both hidden nothing moves. `first` is 0 when there is no such button.
 */
export function centredPair(o: { column: number; first: number; second: number; gap: number; firstShown: boolean; secondShown: boolean }): { shift: number; left: number } {
  const alone = (o.column - o.second) / 2;
  if (o.first === 0) return { shift: 0, left: alone };
  const total = o.first + o.gap + o.second;
  return {
    shift: o.firstShown && !o.secondShown ? 0 : -(o.gap + o.second) / 2,
    left: o.secondShown && !o.firstShown ? alone : (o.column + total) / 2 - o.second,
  };
}
