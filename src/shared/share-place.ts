/** Where the share button is: in Deezer's lyrics header, loose in the view (our fallback), or nowhere. */
export type SharePlace = 'header' | 'loose' | 'none';

/**
 * What to do with the share button. Deezer shows the queue and the lyrics in the same view, and swaps one for the
 * other without redrawing it: a button put there for one is still there for the other, so its place is checked,
 * not only its presence.
 */
export function sharePlan(state: { now: SharePlace; queue: boolean; header: boolean }): 'keep' | 'remove' | 'header' | 'loose' {
  if (state.now === 'header') return 'keep';
  if (state.queue) return state.now === 'none' ? 'keep' : 'remove';
  if (state.header) return 'header';
  return state.now === 'none' ? 'loose' : 'keep';
}
