import { sharePlan } from '../../shared/share-place';

// Same rule as the top-bar buttons: Deezer renders with React, so we only ADD an element to its lyrics view,
// never replace or remove one of its nodes.

const SHARE_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>';

// Deezer's lyrics header is a window-drag area (it can be grabbed to move the window): without no-drag,
// clicks on the button would move the window instead. The colour token is only a first guess: on a light
// cover Deezer darkens its own icons another way, so the colour is then copied from its button (mirrorColor).
const BUTTON_STYLE = [
  'display:inline-flex', 'align-items:center', 'justify-content:center', 'flex-shrink:0',
  'inline-size:40px', 'block-size:40px', 'padding:0', 'border:0', 'border-radius:50%',
  'background:transparent', 'cursor:pointer', '-webkit-app-region:no-drag',
  'color:var(--tempo-colors-icon-neutral-primary-default, currentColor)',
].join(';');
const FALLBACK_STYLE = 'position:absolute;inset-block-start:44px;inset-inline-end:88px;z-index:3';

/**
 * The group holding Deezer's own header buttons (the "report a problem" one), right of the close button. `quick`
 * only looks where the header is today: the full search reads the style of every element in the view.
 */
function headerButtonGroup(view: Element, quick: boolean): Element | null {
  const usual = view.querySelector(':scope > [data-theme] > *');
  for (const el of quick ? (usual ? [usual] : []) : view.querySelectorAll('*')) {
    if (getComputedStyle(el).gridArea.split(' / ')[0] !== 'header') continue;
    const row = el.firstElementChild;
    return row && row.childElementCount >= 2 ? row.lastElementChild : null;
  }
  return null;
}

/**
 * Our items take the colour Deezer gives its own header button right now: black on a yellow cover, white on a
 * dark one. Checked on every pass, since the cover (and so the colour) changes with the track.
 */
function mirrorColor(group: Element) {
  const ours = [...group.children].filter((el): el is HTMLElement =>
    el.classList.contains('breezr-lyrics-share') || el.classList.contains('breezr-lyrics-viewers'));
  const deezer = [...group.children].find((el) => !ours.includes(el as HTMLElement));
  if (!deezer) return;
  const color = getComputedStyle(deezer.querySelector('svg') ?? deezer).color;
  for (const el of ours) if (el.style.color !== color) el.style.color = color;
}

const TOAST_STYLE = [
  'position:fixed', 'inset-block-start:84px', 'inset-inline-end:24px', 'z-index:2147483646', 'max-inline-size:320px',
  'padding:10px 14px', 'border-radius:10px', 'font:600 13px/1.4 Inter, system-ui, sans-serif',
  'background:var(--tempo-colors-background-neutral-tertiary-default, #29282d)',
  'color:var(--tempo-colors-text-neutral-primary-default, #fdfcfe)', 'box-shadow:0 8px 24px rgb(0 0 0 / 0.35)',
].join(';');

function toast(text: string) {
  document.querySelector('.breezr-share-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'breezr-share-toast';
  el.setAttribute('role', 'status');
  el.style.cssText = TOAST_STYLE;
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 3000);
}

/**
 * A share button in Deezer's full-screen lyrics view, next to its own buttons. Optional: if Deezer changes
 * that view the button simply does not appear, and the link stays available in the settings.
 */
// Same height and colour as Deezer's header icons, so the gaps between items look the same.
const BADGE_STYLE = [
  'align-items:center', 'justify-content:center', 'gap:6px', 'flex-shrink:0', 'block-size:40px', 'padding:0 4px',
  'font:600 14px/1 Inter, system-ui, sans-serif', 'font-variant-numeric:tabular-nums',
  'color:var(--tempo-colors-icon-neutral-primary-default, currentColor)', '-webkit-app-region:no-drag',
].join(';');
// A music note, struck through: the page's viewers get no music for this track.
const NO_MUSIC_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/><path d="M3 3l18 18"/></svg>';

/** What the lyrics header shows about the live link, read every 2 s while the view is open. */
export interface ViewersSource {
  read(): Promise<{ count: number | null; video: 'none' | 'limit' | null; resetAt: number | null }>;
  describe(count: number): string;
  describeNoMusic(video: 'none' | 'limit', resetAt: number | null): string;
}

const EYE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

export function startLyricsShareButton(
  share: () => Promise<{ url: string }>,
  labels: { share: string; copied: string },
  viewers?: ViewersSource,
) {
  /** `drawing`: called as Deezer changes the page, many times a second; otherwise the thorough check. */
  const ensure = (drawing: boolean) => {
    const view = document.querySelector('.player-lyrics-full');
    if (!view) return;
    const existing = view.querySelector('.breezr-lyrics-share');
    const placed = existing?.parentElement;
    if (existing && placed && placed !== view) {
      const group = placed;
      // Deezer redraws this header (coming from the queue page, for one) and can drop our badge while keeping
      // the button: put the badge back, in front of the button as at first.
      if (viewers && !group.querySelector('.breezr-lyrics-viewers')) group.insertBefore(viewerBadge(viewers), existing);
      if (!drawing) mirrorColor(group);
      return;
    }
    // The queue has no header to look for.
    const queue = Boolean(view.querySelector('.player-queuelist'));
    const group = queue ? null : headerButtonGroup(view, drawing);
    const plan = sharePlan({ now: existing ? 'loose' : 'none', queue, header: Boolean(group), drawing });
    if (plan === 'keep') return;
    existing?.remove();
    if (plan === 'remove') return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'breezr-lyrics-share';
    button.title = labels.share;
    button.setAttribute('aria-label', labels.share);
    button.style.cssText = BUTTON_STYLE;
    button.innerHTML = SHARE_ICON; // static SVG constant only
    button.addEventListener('mouseenter', () => {
      button.style.background = 'var(--tempo-colors-background-neutral-tertiary-hovered, rgb(127 127 127 / 0.2))';
    });
    button.addEventListener('mouseleave', () => { button.style.background = 'transparent'; });
    button.addEventListener('click', () => {
      share().then(() => toast(labels.copied)).catch(() => undefined);
    });
    if (group) {
      group.prepend(button);
      if (viewers) group.prepend(viewerBadge(viewers));
      mirrorColor(group);
    } else {
      // Unknown layout: keep it reachable anyway, top right of the view.
      button.style.cssText += `;${FALLBACK_STYLE}`;
      view.append(button);
    }
  };
  ensure(false);
  setInterval(() => ensure(false), 1000);
  // The button is there from the first frame of the opening slide, not up to a second later.
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensure(true);
    });
  }).observe(document.body, { childList: true, subtree: true });
}

/**
 * "👁 3": how many people follow the live link, shown only when someone does; re-read every 2 s while the view is
 * open. A struck-through note follows it when those viewers get no music for the track playing now.
 */
function viewerBadge(viewers: ViewersSource): HTMLElement {
  const badge = document.createElement('span');
  badge.className = 'breezr-lyrics-viewers';
  badge.style.cssText = BADGE_STYLE;
  // Toggled through style.display: the inline style would override the `hidden` attribute.
  badge.style.display = 'none';
  badge.innerHTML = EYE_ICON; // static SVG constant only
  const number = document.createElement('span');
  const noMusic = document.createElement('span');
  noMusic.className = 'breezr-lyrics-nomusic';
  noMusic.setAttribute('role', 'img');
  noMusic.style.cssText = 'display:none;align-items:center;margin-inline-start:6px';
  noMusic.innerHTML = NO_MUSIC_ICON; // static SVG constant only
  badge.append(number, noMusic);
  const refresh = () => {
    if (!badge.isConnected && badge.dataset.started) return clearInterval(timer);
    badge.dataset.started = '1';
    void viewers.read().then(({ count, video, resetAt }) => {
      badge.style.display = count ? 'inline-flex' : 'none';
      if (!count) return;
      number.textContent = String(count);
      // The label goes on the number, so the note's own label is not swallowed by the badge's.
      number.title = viewers.describe(count);
      number.setAttribute('aria-label', viewers.describe(count));
      noMusic.style.display = video ? 'inline-flex' : 'none';
      if (video) {
        noMusic.title = viewers.describeNoMusic(video, resetAt);
        noMusic.setAttribute('aria-label', noMusic.title);
      }
    }).catch(() => undefined);
  };
  // A local read: the main process keeps the count fresh with one request waiting on the server.
  const timer = setInterval(refresh, 2000);
  setTimeout(refresh, 0);
  return badge;
}
