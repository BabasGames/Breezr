// The old cover is shoved off the screen in one go; the new one follows close behind and settles.
const PUSH = { duration: 600, easing: 'cubic-bezier(0.45, 0, 0.35, 1)', fill: 'forwards' } as const;
const ARRIVE = { duration: 750, delay: 150, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'backwards' } as const;
// Past the edge, shadow included.
const OFF_SCREEN_PX = 80;

type Box = Pick<DOMRect, 'left' | 'right' | 'width'>;

/** How far from its place the new cover starts: at the edge of the lyrics, and far enough for the move to show. */
export function slideFrom(art: Box, lyrics: Box, rtl: boolean): number {
  const gap = rtl ? art.left - lyrics.right : lyrics.left - art.right;
  return (rtl ? -1 : 1) * Math.max(gap, art.width * 0.7);
}

/** How far the old cover goes: fully out of the screen, on the side away from the lyrics. */
export function pushOut(art: Box, screenWidth: number, rtl: boolean): number {
  return rtl ? screenWidth - art.left + OFF_SCREEN_PX : -(art.right + OFF_SCREEN_PX);
}

/** Breezr publishes small covers; Deezer serves any size. */
export const largeCover = (src: string) => src.replace(/\/\d+x\d+-/, '/1000x1000-');

/**
 * The big cover. On a track change the old one slides away while the new one slides in from the lyrics. The video
 * box sits on the cover (see style.css) and fades in on it: the cover hides the video's loading.
 */
export function createCover(cover: HTMLImageElement, video: HTMLElement, lyrics: HTMLElement) {
  // Bumped on every change: an image that loads too late is dropped.
  let change = 0;
  let leaving: HTMLImageElement | null = null;
  let entering: Animation | undefined;

  const still = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** A copy of what is on screen goes: the video player itself is already loading the next one. */
  function slideAway(from: Element): number {
    const rect = from.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const ghost = new Image();
    ghost.src = cover.src;
    ghost.alt = '';
    ghost.className = 'cover-leaving';
    Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    // First in the page: the new cover comes in over it.
    document.body.prepend(ghost);
    leaving?.remove();
    leaving = ghost;
    ghost.animate([{ transform: 'none' }, { transform: `translateX(${pushOut(rect, innerWidth, rtl)}px)` }], PUSH).onfinish = () => ghost.remove();
    return slideFrom(cover.getBoundingClientRect(), lyrics.getBoundingClientRect(), rtl);
  }

  return {
    async show(src: string, alt: string) {
      const mine = ++change;
      const large = largeCover(src);
      const visible = video.classList.contains('shown') ? video : cover;
      const distance = mine > 1 && !still() && visible.getClientRects().length > 0 ? slideAway(visible) : 0;
      entering?.cancel();
      // Until the new image is there, the element would go on showing the old one.
      cover.style.visibility = 'hidden';
      const next = new Image();
      next.src = large;
      await next.decode().catch(() => undefined);
      if (mine !== change) return;
      cover.src = large;
      cover.alt = alt;
      cover.style.visibility = '';
      if (distance !== 0) {
        entering = cover.animate([{ opacity: 0, transform: `translateX(${distance}px)` }, { opacity: 1, offset: 0.5 }, { opacity: 1, transform: 'none' }], ARRIVE);
      }
    },
  };
}
