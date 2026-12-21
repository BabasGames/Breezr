import { h } from './dom';
import type { AltChoice, AltVersion } from '../../shared/alt-lyrics';
import { centredPair } from '../../shared/centred-pair';

export interface LyricsMenuLabels {
  change: string; searching: string; none: string; failed: string;
  version(number: number): string;
}
export interface LyricsMenuState {
  now: AltChoice;
  /** Whether Deezer has lyrics of its own to go back to. */
  deezer: boolean;
  versions: AltVersion[] | null;
  pick(choice: AltChoice): Promise<void>;
}

export const LYRICS_SOURCE_CLASS = 'breezr-lyrics-source';
/** Set by the calm mode on a button it hides. */
export const CALM_HIDDEN = 'data-breezr-calm-hidden';
const GAP = 12;
// Two sheets of paper trading places: only shown when the label does not fit.
const SWAP_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>';

// Same size and look as Deezer's "with translation" button, which it sits next to.
const CSS = `
.${LYRICS_SOURCE_CLASS} { position: absolute; bottom: 24px; left: 0; z-index: 3; -webkit-app-region: no-drag; font: 600 14px/1.4 Inter, system-ui, sans-serif; }
.${LYRICS_SOURCE_CLASS} button { font: inherit; color: #fff; border: 0; cursor: pointer; }
.${LYRICS_SOURCE_CLASS} button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.breezr-source-open { display: flex; align-items: center; justify-content: center; block-size: 48.5px; padding: 0 24px; border-radius: 16px; background: rgb(0 0 0 / 0.4); white-space: nowrap; }
.breezr-source-open:hover, .breezr-source-open[aria-expanded="true"] { background: rgb(0 0 0 / 0.55); }
.breezr-source-open svg, .breezr-compact .breezr-source-open span { display: none; }
.breezr-compact .breezr-source-open { padding: 0 14px; }
.breezr-compact .breezr-source-open svg { display: block; }
.breezr-source-menu { position: absolute; bottom: calc(100% + 8px); right: 0; inline-size: 340px; max-inline-size: 80vw; max-block-size: 50vh; overflow-y: auto; box-sizing: border-box; padding: 6px; border-radius: 16px; background: rgb(24 24 27 / 0.96); color: #fff; box-shadow: 0 8px 30px rgb(0 0 0 / 0.45); }
.breezr-source-menu p { margin: 0; padding: 10px 12px; font-weight: 400; opacity: 0.8; }
.breezr-source-menu button { display: block; inline-size: 100%; padding: 10px 12px 10px 34px; border-radius: 10px; background: transparent; text-align: start; position: relative; }
.breezr-source-menu button:hover { background: rgb(255 255 255 / 0.1); }
.breezr-source-menu button::before { content: ""; position: absolute; inset-inline-start: 12px; inset-block-start: 14px; inline-size: 8px; block-size: 8px; border-radius: 50%; border: 1.5px solid currentColor; }
.breezr-source-menu button[aria-checked="true"]::before { background: currentColor; }
.breezr-source-menu small { display: block; font-size: 12px; font-weight: 400; opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

const preview = (version: AltVersion) => version.lines.map((l) => l.text).filter(Boolean).slice(0, 2).join(' / ');

/** The column of lyric lines: where Deezer puts its translation button, at the bottom. */
function lyricsColumn(): HTMLElement | null {
  const column = document.querySelector('.player-lyrics-full > [data-theme]')?.children[1]?.firstElementChild?.children[1];
  return column instanceof HTMLElement && column.querySelector('p') ? column : null;
}

/** A "change lyrics" button right of Deezer's translation button (or in its place), with the versions to pick from. */
export function startLyricsMenu(opts: { labels: LyricsMenuLabels; available: () => boolean; open: () => Promise<LyricsMenuState | null> }) {
  const { labels } = opts;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

  const button = h('button', { type: 'button', class: 'breezr-source-open', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': labels.change, title: labels.change }, h('span', {}, labels.change));
  button.insertAdjacentHTML('beforeend', SWAP_ICON); // static SVG constant only
  const root = h('div', { class: LYRICS_SOURCE_CLASS }, button);
  let menu: HTMLElement | null = null;

  const close = (refocus = false) => {
    menu?.remove();
    menu = null;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  };

  const show = async () => {
    const mine = h('div', { class: 'breezr-source-menu', role: 'radiogroup', 'aria-label': labels.change }, h('p', { role: 'status' }, labels.searching));
    menu = mine;
    root.append(mine);
    button.setAttribute('aria-expanded', 'true');
    const state = await opts.open().catch(() => null);
    // Closed, or opened again, while LRCLIB was answering.
    if (menu !== mine) return;
    const option = (choice: AltChoice, name: string, detail?: string) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(state?.now === choice),
      onclick: () => {
        close(true);
        if (state && state.now !== choice) void state.pick(choice).catch(() => undefined);
      },
    }, name, detail ? h('small', { dir: 'auto' }, detail) : null);
    const versions = state?.versions ?? [];
    mine.replaceChildren(
      ...(state?.deezer ? [option('deezer', 'Deezer')] : []),
      ...versions.map((v, i) => option(v.id, labels.version(i + 1), preview(v))),
      ...(versions.length === 0 ? [h('p', { role: 'status' }, state?.versions ? labels.none : labels.failed)] : []),
    );
  };

  button.addEventListener('click', () => (menu ? close() : void show()));
  document.addEventListener('pointerdown', (event) => {
    if (menu && !root.contains(event.target as Node)) close();
  }, true);
  // Escape closes the menu, not Deezer's view.
  window.addEventListener('keydown', (event) => {
    if (!menu || event.key !== 'Escape') return;
    event.stopImmediatePropagation();
    event.preventDefault();
    close(true);
  }, true);

  const translateButton = (column: HTMLElement) => [...column.querySelectorAll('button')].find((b) => !root.contains(b)) ?? null;
  /** Deezer's button, moved aside while ours is next to it. */
  let moved: HTMLElement | null = null;
  const putBack = () => {
    if (moved) moved.style.translate = '';
    moved = null;
  };

  /** `slide`: the other button just went or came back; otherwise the place is taken at once. */
  function moveTo(element: HTMLElement, x: number, slide: boolean) {
    const next = x ? `${x}px` : '';
    if (element.style.translate === next) return;
    const from = getComputedStyle(element).translate;
    element.style.translate = next;
    if (slide && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.animate({ translate: [from === 'none' ? '0px' : from, `${x}px`] }, { duration: 250, easing: 'ease' });
    }
  }

  let labelWidth = 0;
  /** Both buttons centred together, or the only one showing in the middle. */
  function place(column: HTMLElement, slide = false) {
    const translate = translateButton(column);
    if (translate !== moved) putBack();
    moved = translate;
    const shown = (element: HTMLElement | null) => element !== null && !element.hasAttribute(CALM_HIDDEN);
    const first = translate?.offsetWidth ?? 0;
    if (!root.classList.contains('breezr-compact')) labelWidth = button.offsetWidth;
    root.classList.toggle('breezr-compact', first + GAP + labelWidth > column.clientWidth);
    const { shift, left } = centredPair({
      column: column.clientWidth, first, second: root.offsetWidth, gap: GAP, firstShown: shown(translate), secondShown: shown(root),
    });
    moveTo(root, left, slide);
    if (translate) moveTo(translate, shift, slide);
  }

  // Sizes: the column, and the translation button changing its label. Attribute: the calm mode hiding one of the two.
  let observed: (HTMLElement | null)[] = [];
  const resized = new ResizeObserver(() => { if (root.parentElement) place(root.parentElement); });
  const hidden = new MutationObserver(() => { if (root.parentElement) place(root.parentElement, true); });
  function observe(targets: (HTMLElement | null)[]) {
    if (targets.every((t, i) => t === observed[i])) return;
    observed = targets;
    resized.disconnect();
    hidden.disconnect();
    for (const target of targets) {
      if (!target) continue;
      resized.observe(target);
      hidden.observe(target, { attributes: true, attributeFilter: [CALM_HIDDEN] });
    }
  }

  function ensure() {
    const column = opts.available() ? lyricsColumn() : null;
    if (!column) {
      if (root.isConnected) {
        close();
        root.remove();
        putBack();
        observe([null, null, null]);
      }
      return;
    }
    if (root.parentElement !== column) {
      close();
      column.append(root);
    }
    observe([column, translateButton(column), root]);
    place(column);
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (document.querySelector('.player-lyrics-full')) ensure();
    });
  }).observe(document.body, { childList: true, subtree: true });
  // The setting has no event of its own.
  setInterval(ensure, 1000);
}
