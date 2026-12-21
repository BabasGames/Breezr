import { calmStyle, createCalmTimer, holdsFocus } from '../../shared/calm-timer';
import { createSlideWatch } from '../../shared/slide-watch';
import { LYRICS_OPEN_CLASS } from '../../shared/theme-css';
import type { CalmButton } from '../../shared/config-schema';
import type { ColourFade } from './colour-fade';
import { CALM_HIDDEN, LYRICS_SOURCE_CLASS } from './lyrics-menu';

// Same rule as the other page scripts: Deezer renders with React, so nothing of Deezer's is removed or replaced.
// Its buttons only get an attribute of ours and inline opacity, and come back as they were.

export interface CalmSettings { calm: boolean; hide: Record<CalmButton, boolean> }

const CALM_DELAY_MS = 2500;
// Deezer's own slide: the colours arrive with the view, or leave with it.
const SLIDE_MS = 400;
const ATTR = 'data-breezr-calm';

/**
 * The lyrics view's buttons, by structure (their labels are translated). See tests/fixtures/lyrics-view-*.html:
 * the view's own `[data-theme]` div holds a header row (close button, then a group with Breezr's items and
 * "report a problem"), and the body holds the Translation button when Deezer offers one,
 * and Breezr's own "change lyrics" next to it.
 */
function findButtons(view: Element): { header: Element | null; buttons: [CalmButton, Element][] } {
  const frame = view.querySelector(':scope > [data-theme]');
  const header = frame?.firstElementChild ?? null;
  const row = header?.firstElementChild ?? null;
  const found: [CalmButton, Element][] = [];
  const share = view.querySelector('.breezr-lyrics-share');
  const viewers = view.querySelector('.breezr-lyrics-viewers');
  const noMusic = view.querySelector('.breezr-lyrics-nomusic');
  if (share) found.push(['share', share]);
  if (viewers) found.push(['viewers', viewers]);
  if (noMusic) found.push(['no_music', noMusic]);
  if (row) {
    const close = [...row.children].find((el) => el.tagName === 'BUTTON');
    if (close) found.push(['close', close]);
    const group = row.lastElementChild;
    const report = group && group !== close
      ? [...group.querySelectorAll(':scope > button')].filter((b) => !b.classList.contains('breezr-lyrics-share')).pop()
      : undefined;
    if (report) found.push(['report', report]);
  }
  const body = frame?.children[1];
  const source = view.querySelector(`.${LYRICS_SOURCE_CLASS}`);
  if (source) found.push(['source', source]);
  if (body) for (const button of body.querySelectorAll('button')) if (!source?.contains(button)) found.push(['translate', button]);
  return { header, buttons: found };
}

/** Recolouring in "lyrics only" cover mode fades like a track change (the theme sets this flag). */
function fadeOnToggle(): boolean {
  return getComputedStyle(document.documentElement).getPropertyValue('--breezr-fade-lyrics').trim() === '1';
}

/**
 * Marks <html> while the lyrics view is open (cover colours "lyrics only"), and runs the calm mode: the ticked
 * buttons fade out after a few still seconds and come back on any mouse move.
 */
export function startLyricsPage(settings: () => CalmSettings, fade: ColourFade) {
  let view: Element | null = null;
  let calm = false;
  let scheduled = false;
  const hooked = new WeakSet<Element>();
  const originals = new WeakMap<HTMLElement, ReturnType<typeof calmStyle>>();

  const timer = createCalmTimer({
    delayMs: CALM_DELAY_MS,
    now: () => performance.now(),
    schedule: (fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
    onChange: (next) => {
      calm = next;
      paint();
    },
  });

  /** Hides the ticked buttons while calm; everything else (and everything when the mode is off) stays visible. */
  function paint() {
    if (!view) return;
    const { calm: enabled, hide } = settings();
    for (const [kind, el] of findButtons(view).buttons) {
      const element = el as HTMLElement;
      element.setAttribute(ATTR, kind);
      // An open menu is being read: its button stays, or the menu would go with it.
      const inUse = element.querySelector('[aria-expanded="true"]') !== null;
      const look = !enabled ? 'off' : calm && hide[kind] && !inUse ? 'hidden' : 'shown';
      // What the element had inline before us (Breezr's own items set padding and margins): '' gives it back.
      // Read once, before our first change: later reads would see our own values.
      let original = originals.get(element);
      if (!original) {
        original = calmStyle('off');
        for (const key of Object.keys(original) as (keyof typeof original)[]) original[key] = element.style[key];
        originals.set(element, original);
      }
      // The two buttons under the lyrics fade in place; lyrics-menu moves the one left to the middle.
      const style = calmStyle(look, kind === 'translate' || kind === 'source' ? 'fade' : 'fold');
      element.toggleAttribute(CALM_HIDDEN, look === 'hidden');
      for (const key of Object.keys(style) as (keyof typeof style)[]) element.style[key] = style[key] || original[key];
    }
  }

  function hook(found: Element) {
    if (hooked.has(found)) return;
    hooked.add(found);
    found.addEventListener('mousemove', () => timer.moved());
    found.addEventListener('pointerover', (event) => {
      const header = findButtons(found).header;
      timer.pointerInHeader(Boolean(header?.contains(event.target as Node)));
    });
    found.addEventListener('focusin', (event) => {
      const header = findButtons(found).header;
      const target = event.target as Element;
      const onButtons = Boolean(header?.contains(target) || target.closest?.(`[${ATTR}]`));
      timer.focusInHeader(onButtons && holdsFocus(target));
    });
    found.addEventListener('focusout', () => timer.focusInHeader(false));
  }

  function setOpen(open: boolean) {
    const root = document.documentElement;
    if (root.classList.contains(LYRICS_OPEN_CLASS) === open) return;
    const held = fadeOnToggle() && fade.hold('player');
    root.classList.toggle(LYRICS_OPEN_CLASS, open);
    if (held) fade.play(SLIDE_MS);
  }

  // The view leaves the page only after its closing slide: waiting for that, the colours came back late.
  let onSlide = () => undefined as void;
  const slide = new MutationObserver(() => onSlide());
  function watchSlide(found: HTMLElement) {
    const watch = createSlideWatch((direction) => setOpen(direction === 'up'));
    onSlide = () => watch.moved(found.style.transform);
    onSlide();
    slide.observe(found, { attributes: true, attributeFilter: ['style'] });
  }

  function check() {
    scheduled = false;
    const found = document.querySelector('.player-lyrics-full');
    if (found !== view) {
      view = found;
      setOpen(Boolean(found));
      slide.disconnect();
      if (found) {
        watchSlide(found as HTMLElement);
        hook(found);
        timer.opened();
      } else {
        timer.closed();
      }
    }
    // Deezer redraws parts of the view (new track, translation): new nodes get the current look.
    paint();
  }

  // Leaving the window over the header sends no pointerover elsewhere: without this, the buttons would stay.
  document.documentElement.addEventListener('mouseleave', () => timer.left());

  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(check);
  }).observe(document.body, { childList: true, subtree: true });
  check();

  return { refresh: paint };
}
