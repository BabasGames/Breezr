import { LYRICS_OPEN_CLASS } from '../../shared/theme-css';

// Cover mode changes the whole page's colours on every track. Animating the colour variables (or a CSS transition
// on everything) made Chromium recalculate all of Deezer's styles on every frame. So the variables change at once,
// and only what is on screen fades: the visible backgrounds and texts, about 80 elements, each on its own.
// Measured on the home page: as many frames as with no fade, and the page stays usable during it.

const FADE_MS = 600;
// The old colours are held while the style sheet is replaced. Should that never end, they let go by themselves.
const HOLD_MS = 1500;
const CLEAR = 'rgba(0, 0, 0, 0)';

/** The colours an element shows itself; null for one it does not paint. */
export interface Look { background: string | null; text: string | null }

/** The animation from one look to the other: only the colours that change, null when none does. */
export function fadeFrames(before: Look, after: Look): [Keyframe, Keyframe] | null {
  const from: Keyframe = {};
  const to: Keyframe = {};
  if (before.background && after.background && before.background !== after.background) {
    from.backgroundColor = before.background;
    to.backgroundColor = after.background;
  }
  if (before.text && after.text && before.text !== after.text) {
    from.color = before.text;
    to.color = after.text;
  }
  return Object.keys(from).length ? [from, to] : null;
}

const hasText = (el: Element) => el.tagName === 'svg' || [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());

function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}

function lookOf(el: Element, text: boolean): Look {
  const style = getComputedStyle(el);
  return { background: style.backgroundColor === CLEAR ? null : style.backgroundColor, text: text ? style.color : null };
}

export interface ColourFade {
  /** Keeps the current colours on screen whatever the style sheets do; false when there is nothing to fade. */
  hold(lyricsOnly: boolean): boolean;
  /** Lets the held colours fade to the new ones. */
  play(): void;
}

export function createColourFade(): ColourFade {
  let held: { el: Element; text: boolean; before: Look; animation: Animation }[] = [];
  let running: Animation[] = [];
  return {
    hold(lyricsOnly) {
      if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      // "Lyrics only" with the lyrics view closed: no colour on screen changes.
      if (lyricsOnly && !document.documentElement.classList.contains(LYRICS_OPEN_CLASS)) return false;
      const looks = [...document.querySelectorAll('html, body, body *')].filter(onScreen).map((el) => {
        const text = Boolean(hasText(el));
        return { el, text, before: lookOf(el, text) };
      }).filter(({ before }) => before.background || before.text);
      // A fade still running goes on from the colours it had reached (read just above).
      for (const animation of [...running, ...held.map((h) => h.animation)]) animation.cancel();
      running = [];
      held = looks.map((look) => {
        const frame: Keyframe = {
          ...(look.before.background ? { backgroundColor: look.before.background } : {}),
          ...(look.before.text ? { color: look.before.text } : {}),
        };
        return { ...look, animation: look.el.animate([frame, frame], HOLD_MS) };
      });
      return true;
    },
    play() {
      for (const { animation } of held) animation.cancel();
      // All the reads, then all the animations: mixing them would recalculate the page for each element.
      const fades = held.filter(({ el }) => el.isConnected).map(({ el, text, before }) => ({ el, frames: fadeFrames(before, lookOf(el, text)) }));
      held = [];
      running = fades.flatMap(({ el, frames }) => (frames ? [el.animate(frames, { duration: FADE_MS, easing: 'ease' })] : []));
    },
  };
}
