const OUT_MS = 550;
const IN_MS = 650;
const EASING = 'cubic-bezier(0.22, 0.8, 0.3, 1)';

type Box = Pick<DOMRect, 'left' | 'right' | 'width'>;

/** How far from its place the new cover starts: at the edge of the lyrics, or beside its place when they are below. */
export function slideFrom(art: Box, lyrics: Box, rtl: boolean): number {
  const gap = rtl ? lyrics.right - art.left : lyrics.left - art.right;
  const beside = rtl ? gap < 0 : gap > 0;
  return beside ? gap : (rtl ? -1 : 1) * art.width / 2;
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
    const distance = slideFrom(rect, lyrics.getBoundingClientRect(), document.documentElement.dir === 'rtl');
    const ghost = new Image();
    ghost.src = cover.src;
    ghost.alt = '';
    ghost.className = 'cover-leaving';
    Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    document.body.append(ghost);
    leaving?.remove();
    leaving = ghost;
    // Clear of the place the new one takes, even when the lyrics are close.
    const away = -Math.sign(distance) * Math.max(Math.abs(distance), rect.width * 0.6);
    ghost.animate([{ opacity: 1 }, { opacity: 0, transform: `translateX(${away}px)` }], { duration: OUT_MS, easing: EASING, fill: 'forwards' })
      .onfinish = () => ghost.remove();
    return distance;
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
        entering = cover.animate([{ opacity: 0, transform: `translateX(${distance}px)` }, { opacity: 1, transform: 'none' }], { duration: IN_MS, easing: EASING });
      }
    },
  };
}
